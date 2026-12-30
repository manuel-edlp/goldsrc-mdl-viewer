/** Interfaz del visor: recibe los archivos desde la extensión, los parsea y maneja la reproducción. */
import {
  Animator, advanceFrame, channelName, controllerRange, defaultBlend, defaultControllerValue
} from './anim.js';
import {
  $, colorInput, definitionList, dropdown, el, formatNumber, listbox, markSelected, optionRow, slider
} from './dom.js';
import {
  NF_ADDITIVE, NF_CHROME, NF_FLATSHADE, NF_FULLBRIGHT, NF_MASKED, SEQ_LOOPING,
  MdlError, parseMdl, type Box, type SequenceEvent, type StudioModel, type Texture, type Vec3
} from './mdl.js';
import {
  activityName, bodiesFromValue, bodyValue, flagNames, hitgroupName, qcAttachment, qcHitbox
} from './names.js';
import {
  Renderer, cameraAxes, computeBounds, verticalFov,
  type Bounds, type Camera, type Highlight, type ViewOptions
} from './renderer.js';
import { SoundPlayer, eventSound } from './sounds.js';
import { t } from './l10n.js';
import { TextureView, textureCanvas } from './textureView.js';

interface ModelMessage {
  type: 'model';
  fileName: string;
  notes: [string, ...string[]][];
  main: ArrayBuffer;
  texture: ArrayBuffer | null;
  groups: (ArrayBuffer | null)[];
  settings?: unknown;
}
type HostMessage =
  | ModelMessage
  | { type: 'error'; message: string; settings?: unknown }
  | { type: 'settings'; value: unknown }
  | { type: 'copied' }
  | { type: 'sound'; name: string; data: ArrayBuffer | null };

/** Preferencias que se comparten entre modelos. */
interface Settings {
  lightYaw: number;
  lightPitch: number;
  ambient: number;
  shade: number;
  lightColor: string;
  background: string;
}

declare function acquireVsCodeApi(): { postMessage(msg: unknown): void };
const vscode = acquireVsCodeApi();

const canvas = $<HTMLCanvasElement>('canvas');
const frameInput = $<HTMLInputElement>('frame');
const loopInput = $<HTMLInputElement>('loop');
const speedInput = $<HTMLSelectElement>('speed');
const soundInput = $<HTMLInputElement>('sound');

const BASE_POSE = -1;
const DEFAULT_YAW = 0.6;
const DEFAULT_PITCH = 0.2;
const DEFAULT_SETTINGS: Settings = {
  lightYaw: 34, lightPitch: 58, ambient: 32, shade: 192, lightColor: '#ffffff', background: '#2e333d'
};
const ASPECT_RATIOS: [string, number][] = [
  [t('Full view'), 0], ['4:3', 4 / 3], ['5:4', 5 / 4], ['16:9', 16 / 9], ['16:10', 16 / 10]
];

/** Campo de visión propio de cada cámara. */
const fov = { orbit: 65, firstPerson: 90 };
const camera: Camera = {
  yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, distance: 100, target: [0, 0, 0],
  firstPerson: false, orthographic: false, fov: fov.orbit, frameHeight: 1
};
const options: ViewOptions = {
  shade: 'textured', wireOverlay: false, smoothTextures: true, cullBackfaces: true, mirror: false,
  showBones: false, showHitboxes: false, showAttachments: false, showGrid: false, showNormals: false,
  showAxes: false, showEyes: false, showBoundingBox: false, showClippingBox: false, showPlayerBox: false
};

let settings: Settings = { ...DEFAULT_SETTINGS };
let aspectRatio = 0;

let renderer: Renderer | null = null;
let model: StudioModel | null = null;
let animator: Animator | null = null;
let fileName = '';

let sequence = BASE_POSE;
let frame = 0;
let gaitSequence = -1;
let gaitFrame = 0;
let blend: [number, number] = [0, 0];
let controllers: number[] = [];
let bodies: number[] = [];
let skin = 0;
let bounds: Bounds = { min: [-32, -32, -32], max: [32, 32, 32], center: [0, 0, 0], radius: 55 };
let highlight: Highlight | null = null;
let playing = true;
let autoRotate = false;

let pending = 0;
let lastTime = 0;
let settingsTimer = 0;
/** Cambios que todavía no se enviaron a la extensión. */
let unsaved: Partial<Settings> = {};

const sounds = new SoundPlayer(name => vscode.postMessage({ type: 'sound', name }), renderEvents);
const textureView = new TextureView(
  () => (model ? { model, bodies, skin } : null),
  (name, files) => vscode.postMessage({ type: 'save', name, files })
);

// ---------------------------------------------------------------- dibujo

/** Pide un cuadro. En pausa y sin interacción no se dibuja nada. */
function invalidate(): void {
  if (!pending) pending = requestAnimationFrame(tick);
}

function lastFrameOf(index: number): number {
  const seq = model?.sequences[index];
  return seq ? seq.numFrames - 1 : 0;
}

function tick(now: number): void {
  pending = 0;
  const dt = Math.min(0.1, lastTime ? (now - lastTime) / 1000 : 0);
  lastTime = 0;
  if (!renderer || !model || !animator) return;

  if (playing) {
    const seconds = dt * Number(speedInput.value);
    const seq = model.sequences[sequence];
    if (seq) {
      const next = advanceFrame(seq, frame, seconds, loopInput.checked);
      frame = next.frame;
      next.events.forEach(playEvent);
    }
    const gait = model.sequences[gaitSequence];
    if (gait) gaitFrame = advanceFrame(gait, gaitFrame, seconds, true).frame;
    if (!loopInput.checked && frame >= lastFrameOf(sequence) && gaitSequence < 0) setPlaying(false);
  }
  if (autoRotate) camera.yaw += dt * 0.6;

  renderer.render({
    camera, options, bodies, skin, bounds, highlight,
    lighting: {
      yaw: settings.lightYaw, pitch: settings.lightPitch, color: hexToRgb(settings.lightColor),
      ambient: settings.ambient, shade: settings.shade
    },
    background: hexToRgb(settings.background)
  }, evaluate());
  showFrame();

  const animating = playing && (lastFrameOf(sequence) > 0 || lastFrameOf(gaitSequence) > 0);
  if (animating || autoRotate) {
    lastTime = now;
    invalidate();
  }
}

function evaluate(): Float32Array {
  return animator!.evaluate({ sequence, frame, blend, controllers, gaitSequence, gaitFrame });
}

function showFrame(): void {
  frameInput.value = String(frame);
  $('frameLabel').textContent = `${Math.floor(frame)} / ${lastFrameOf(sequence)}`;
}

function frameModel(): void {
  if (!model || !animator) return;
  bounds = computeBounds(model, bodies, evaluate());
  camera.yaw = DEFAULT_YAW;
  camera.pitch = DEFAULT_PITCH;
  camera.target = bounds.center;
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  camera.distance = (bounds.radius * 1.05) / Math.sin(verticalFov(fov.orbit) / 2) / Math.min(1, aspect);
  invalidate();
}

/** Ubica el recuadro que representa la pantalla del juego dentro de la vista. */
function updateScreen(): void {
  const { clientWidth: width, clientHeight: height } = $('viewport');
  const w = aspectRatio ? Math.min(width, height * aspectRatio) : width;
  const h = aspectRatio ? w / aspectRatio : height;
  camera.frameHeight = height > 0 ? h / height : 1;

  const crosshair = $<HTMLInputElement>('guideCrosshair').checked;
  const lines = $<HTMLInputElement>('guideLines').checked;
  const outside = $<HTMLInputElement>('guideOutside');
  outside.disabled = !aspectRatio;
  outside.parentElement!.title = aspectRatio ? '' : t('Choose an aspect ratio to use this option');
  const screen = $('screen');
  screen.hidden = !aspectRatio && !crosshair && !lines;
  screen.style.left = `${(width - w) / 2}px`;
  screen.style.top = `${(height - h) / 2}px`;
  screen.style.width = `${w}px`;
  screen.style.height = `${h}px`;
  screen.classList.toggle('dim', !!aspectRatio && !outside.checked);
  screen.querySelector<HTMLElement>('.crosshair')!.hidden = !crosshair;
  screen.querySelectorAll<HTMLElement>('.guide').forEach(g => { g.hidden = !lines; });
  invalidate();
}

// ---------------------------------------------------------------- estado

function setPlaying(value: boolean): void {
  playing = value;
  $('play').textContent = playing ? t('Pause') : t('Play');
  invalidate();
}

function selectSequence(index: number): void {
  if (!model || !animator) return;
  sequence = index;
  frame = 0;
  const seq = model.sequences[index];
  blend = seq ? defaultBlend(seq) : [0, 0];
  frameInput.max = String(lastFrameOf(index));
  frameInput.disabled = lastFrameOf(index) === 0;
  markSelected($('sequences'), index);
  renderSequenceInfo();
  renderEvents();
  renderBlends();
  setPlaying(true);
}

function step(delta: number): void {
  setPlaying(false);
  const last = lastFrameOf(sequence);
  if (last > 0) frame = (Math.round(frame) + delta + last + 1) % (last + 1);
}

function setHighlight(next: Highlight | null): void {
  highlight = next;
  markSelected($('bones'), next?.kind === 'bone' ? next.index : null);
  markSelected($('hitboxes'), next?.kind === 'hitbox' ? next.index : null);
  markSelected($('attachments'), next?.kind === 'attachment' ? next.index : null);
  renderHighlightInfo();
  invalidate();
}

/** Volver a elegir el mismo elemento quita el resaltado. */
function toggleHighlight(kind: Highlight['kind'], index: number): void {
  setHighlight(highlight?.kind === kind && highlight.index === index ? null : { kind, index });
}

function setBodies(next: number[]): void {
  bodies = next;
  syncBodies();
  updateStats();
  textureView.refresh();
  invalidate();
}

function setFirstPerson(on: boolean): void {
  camera.firstPerson = on;
  camera.fov = on ? fov.firstPerson : fov.orbit;
  $('firstPerson').setAttribute('aria-pressed', String(on));
  renderCamera();
  invalidate();
}

function changeSettings(change: Partial<Settings>): void {
  settings = { ...settings, ...change };
  // Solo se envía lo que cambió, para no pisar lo que se haya ajustado en otra pestaña.
  unsaved = { ...unsaved, ...change };
  clearTimeout(settingsTimer);
  settingsTimer = window.setTimeout(() => {
    vscode.postMessage({ type: 'settings', value: unsaved });
    unsaved = {};
  }, 300);
  invalidate();
}

/** Toma de lo guardado solo los valores con el tipo y el rango esperados. */
function restoreSettings(saved: unknown): void {
  if (!saved || typeof saved !== 'object') return;
  const values = saved as Record<string, unknown>;
  const number = (key: keyof Settings, min: number, max: number) => {
    const v = values[key];
    return typeof v === 'number' && v >= min && v <= max ? v : (DEFAULT_SETTINGS[key] as number);
  };
  const color = (key: keyof Settings) => {
    const v = values[key];
    return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : (DEFAULT_SETTINGS[key] as string);
  };
  settings = {
    lightYaw: number('lightYaw', 0, 360), lightPitch: number('lightPitch', -90, 90),
    ambient: number('ambient', 0, 255), shade: number('shade', 0, 255),
    lightColor: color('lightColor'), background: color('background'),
    ...unsaved
  };
  renderLighting();
  invalidate();
}

function hexToRgb(hex: string): Vec3 {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function loadModel(msg: ModelMessage): void {
  const next = parseMdl(msg);
  const reload = msg.fileName === fileName && model !== null;
  const previous = model?.sequences ?? [];
  // Hay modelos con secuencias de igual nombre: se prefiere el mismo índice.
  const keep = (index: number) => {
    const label = previous[index]?.label;
    if (label === undefined) return -1;
    return next.sequences[index]?.label === label ? index : next.sequences.findIndex(s => s.label === label);
  };
  const wasPlaying = playing;
  model = next;
  animator = new Animator(next);
  fileName = msg.fileName;
  if (!reload) restoreSettings(msg.settings);

  bodies = next.bodyParts.map((bp, i) => (reload && (bodies[i] ?? 0) < bp.models.length ? bodies[i] ?? 0 : 0));
  skin = reload && skin < next.skins.length ? skin : 0;
  controllers = next.controllers.map(defaultControllerValue);
  gaitSequence = reload ? keep(gaitSequence) : -1;
  gaitFrame = 0;

  $('fileName').textContent = msg.fileName;
  const notes = [...msg.notes.map(note => t(...note)), ...next.warnings];
  $('notes').hidden = notes.length === 0;
  $('notes').replaceChildren(...notes.slice(0, 10).map(n => el('div', {}, n)));

  renderSequences();
  renderBodies();
  renderControllers();
  renderTextures();
  renderElements();
  renderInfo();
  updateStats();
  setHighlight(null);
  textureView.reload();
  sounds.retryMissing();
  loadSounds();

  const kept = reload ? keep(sequence) : -1;
  const first = next.sequences.length ? 0 : BASE_POSE;
  selectSequence(kept >= 0 ? kept : reload && sequence === BASE_POSE ? BASE_POSE : first);
  if (reload) setPlaying(wasPlaying);

  renderer ??= Renderer.create(canvas);
  if (!renderer) {
    showMessage(t('WebGL2 could not be started. Check that hardware acceleration is enabled in VS Code.'));
    return;
  }
  renderer.setModel(next);
  hideMessage();
  if (reload) bounds = computeBounds(next, bodies, evaluate());
  else frameModel();
  invalidate();
}

function showMessage(text: string): void {
  $('message').textContent = text;
  $('message').hidden = false;
}

function hideMessage(): void {
  $('message').hidden = true;
}

// ---------------------------------------------------------------- secuencias y eventos

function renderSequences(): void {
  if (!model) return;
  const filter = $<HTMLInputElement>('seqFilter').value.trim().toLowerCase();
  $('seqCount').textContent = `(${model.sequences.length})`;
  const rows = !filter || t('Base pose').toLowerCase().includes(filter)
    ? [optionRow(BASE_POSE, t('Base pose'), '', sequence === BASE_POSE)] : [];
  model.sequences.forEach((s, i) => {
    if (!filter || s.label.toLowerCase().includes(filter)) {
      rows.push(optionRow(i, `${i}  ${s.label}`, `${s.numFrames} f · ${formatNumber(s.fps)} fps`, i === sequence));
    }
  });
  $('sequences').replaceChildren(...rows);
}

function renderSequenceInfo(): void {
  const seq = model!.sequences[sequence];
  const box = $('seqInfo');
  if (!seq) {
    box.replaceChildren();
    return;
  }
  const facts = [seq.flags & SEQ_LOOPING ? t('looping') : t('not looping')];
  if (seq.numBlends > 1) facts.push(`${seq.numBlends} blends`);
  if (seq.numFrames > 1 && seq.fps > 0) facts.push(`${formatNumber((seq.numFrames - 1) / seq.fps)} s`);
  const speed = (Math.hypot(...seq.linearMovement) * seq.fps) / Math.max(1, seq.numFrames - 1);
  if (speed > 0.5) facts.push(t('moves {0} u/s', Math.round(speed)));
  if (seq.activity !== 0) facts.push(t('{0}, weight {1}', activityName(seq.activity), seq.activityWeight));
  const lines = [el('div', {}, facts.join(' · '))];
  if (!animator!.hasAnimation(sequence)) lines.push(el('div', {}, t('No animation data: showing the base pose.')));
  box.replaceChildren(...lines);
}

function eventFrame(e: SequenceEvent): number {
  return Math.min(lastFrameOf(sequence), Math.max(0, e.frame));
}

function describeEvent(e: SequenceEvent): string {
  const sound = eventSound(e);
  const missing = sound && sounds.enabled && sounds.state(sound) === 'missing' ? ` (${t('sound not available')})` : '';
  return `${t('Frame {0}: event {1}', e.frame, e.event)}${e.options ? ' ' + e.options : ''}${missing}`;
}

function renderEvents(): void {
  const events = model?.sequences[sequence]?.events ?? [];
  const last = lastFrameOf(sequence);
  const go = (e: SequenceEvent) => () => {
    setPlaying(false);
    frame = eventFrame(e);
    playEvent(e);
  };
  $('events').replaceChildren(...events.map(e => {
    const row = el('button', { type: 'button', title: t('Go to this frame') }, describeEvent(e));
    row.addEventListener('click', go(e));
    return row;
  }));
  $('ticks').replaceChildren(...(last > 0 ? events : []).map(e => {
    const tickMark = el('button', { type: 'button', tabindex: '-1', title: describeEvent(e), 'aria-label': describeEvent(e) });
    tickMark.style.left = `${(eventFrame(e) / last) * 100}%`;
    tickMark.addEventListener('click', go(e));
    return tickMark;
  }));
}

/** Pide los de todo el modelo: si se esperara a elegir la secuencia, los primeros frames sonarían tarde. */
function loadSounds(): void {
  const events = model?.sequences.flatMap(s => s.events) ?? [];
  sounds.load(events.map(eventSound).filter(name => name !== null));
}

function playEvent(e: SequenceEvent): void {
  const sound = eventSound(e);
  if (sound) sounds.play(sound);
}

function renderBlends(): void {
  const seq = model!.sequences[sequence];
  const nodes: HTMLElement[] = [];
  const axes = !seq || seq.numBlends < 2 ? 0 : seq.numBlends === 4 || seq.numBlends === 9 ? 2 : 1;
  for (let i = 0; i < axes; i++) {
    const a = i as 0 | 1;
    let start = seq.blendStart[a];
    let end = seq.blendEnd[a];
    if (start === end || seq.numBlends === 9) { start = -1; end = 1; }
    const channel = channelName(seq.blendType[a]);
    const name = seq.numBlends === 9 ? [t('Blend {0}', 'yaw'), t('Blend {0}', 'pitch')][a] : t('Blend {0}', channel || a + 1);
    const initial = start + blend[a] * (end - start);
    nodes.push(...slider(name, Math.min(start, end), Math.max(start, end), initial, Math.abs(end - start) > 10 ? 0 : 2,
      v => {
        blend[a] = (v - start) / (end - start);
        invalidate();
      }));
  }
  if (animator!.supportsGait) {
    nodes.push(...dropdown(t('Legs'), [t('From the sequence'), ...model!.sequences.map(s => s.label)], gaitSequence + 1, i => {
      gaitSequence = i - 1;
      gaitFrame = 0;
      invalidate();
    }));
  }
  $('blends').replaceChildren(...nodes);
}

// ---------------------------------------------------------------- cuerpo, controllers y texturas

function renderBodies(): void {
  const m = model!;
  const nodes: HTMLElement[] = [];
  m.bodyParts.forEach((bp, i) => {
    if (bp.models.length < 2) return;
    const [label, select] = dropdown(bp.name, bp.models.map((s, k) => `${k}  ${s.name}`), bodies[i],
      v => setBodies(bodies.map((b, k) => (k === i ? v : b))));
    select.dataset.part = String(i);
    nodes.push(label, select);
  });
  if (m.skins.length > 1) {
    nodes.push(...dropdown('Skin', m.skins.map((_, i) => `Skin ${i}`), skin, v => {
      skin = v;
      textureView.refresh();
      invalidate();
    }));
  }
  const max = bodyValue(m, m.bodyParts.map(bp => Math.max(0, bp.models.length - 1)));
  const input = el('input', {
    id: 'bodyValue', type: 'number', min: '0', max: String(max), step: '1', 'aria-label': t('Body value')
  }) as HTMLInputElement;
  input.disabled = max === 0;
  input.addEventListener('change', () => {
    const value = Math.min(max, Math.max(0, Math.floor(Number(input.value) || 0)));
    setBodies(bodiesFromValue(m, value));
  });
  const hint = max === 0
    ? t('This model has a single submodel combination')
    : t('Number assigned to body in a plugin or entity');
  input.title = hint;
  nodes.push(el('label', { title: hint }, t('Body value')), input);
  $('bodies').replaceChildren(...nodes);
  syncBodies();
}

/** Actualiza los controles sin recrearlos, para no quitarles el foco. */
function syncBodies(): void {
  const m = model!;
  $('bodies').querySelectorAll<HTMLSelectElement>('[data-part]').forEach(select => {
    select.value = String(bodies[Number(select.dataset.part)]);
  });
  $<HTMLInputElement>('bodyValue').value = String(bodyValue(m, bodies));
  $('bodyInfo').replaceChildren(...m.bodyParts.flatMap((bp, i) => {
    const s = bp.models[bodies[i]];
    return s ? [el('div', {}, `${s.name || bp.name}: ` + [
      s.meshes.length === 1 ? t('1 mesh') : t('{0} meshes', s.meshes.length),
      t('{0} vertices', s.vertexCount), t('{0} normals', s.normalCount), t('{0} triangles', s.triangleCount)
    ].join(' · '))] : [];
  }));
}

function renderControllers(): void {
  const nodes = model!.controllers.flatMap((c, i) => {
    const [lo, hi] = controllerRange(c);
    const bone = model!.bones[c.bone]?.name ?? '';
    const name = c.index === 4 ? t('Mouth') : `${bone} ${channelName(c.type)}`;
    return slider(name, lo, hi, controllers[i], 0, v => {
      controllers[i] = v;
      invalidate();
    });
  });
  $('controllers').replaceChildren(...nodes);
  $('controllerSection').hidden = nodes.length === 0;
}

function renderTextures(): void {
  const { textures } = model!;
  $('texCount').textContent = `(${textures.length})`;
  $('textures').replaceChildren(...textures.map((texture, i) => {
    const button = el('button', { class: 'texture', type: 'button', title: t('View the texture and its UV map') },
      textureCanvas(texture), el('div', {}, texture.name), el('small', {}, textureDetail(texture)));
    button.addEventListener('click', () => textureView.open(i));
    return button;
  }));
}

function textureDetail(texture: Texture): string {
  const flags = ([
    [NF_CHROME, 'chrome'], [NF_ADDITIVE, t('additive')], [NF_MASKED, t('masked')],
    [NF_FULLBRIGHT, 'fullbright'], [NF_FLATSHADE, 'flat']
  ] as const).filter(([bit]) => texture.flags & bit).map(([, name]) => name);
  return [`${texture.width}×${texture.height}`, ...flags].join(' · ');
}

// ---------------------------------------------------------------- huesos, hitboxes y attachments

function renderElements(): void {
  const m = model!;
  const boneName = (i: number) => m.bones[i]?.name ?? '';
  $('boneCount').textContent = `(${m.bones.length})`;
  $('bones').replaceChildren(...m.bones.map((b, i) =>
    optionRow(i, `${i}  ${b.name}`, b.parent < 0 ? t('root') : t('parent {0}', b.parent), false)));
  $('hitboxCount').textContent = `(${m.hitboxes.length})`;
  $('hitboxes').replaceChildren(...m.hitboxes.map((h, i) =>
    optionRow(i, `${h.index}  ${boneName(h.bone)}`, hitgroupName(h.group), false)));
  $('hitboxSection').hidden = m.hitboxes.length === 0;
  $('attachmentCount').textContent = `(${m.attachments.length})`;
  $('attachments').replaceChildren(...m.attachments.map((a, i) =>
    optionRow(i, `${a.index}  ${a.name || boneName(a.bone)}`, t('bone {0}', a.bone), false)));
  $('attachmentSection').hidden = m.attachments.length === 0;
}

function renderHighlightInfo(): void {
  const m = model!;
  const bone = highlight?.kind === 'bone' ? m.bones[highlight.index] : undefined;
  const hitbox = highlight?.kind === 'hitbox' ? m.hitboxes[highlight.index] : undefined;
  const attachment = highlight?.kind === 'attachment' ? m.attachments[highlight.index] : undefined;

  $('boneInfo').replaceChildren(...(bone ? [data([
    [t('Parent'), bone.parent < 0 ? t('none') : `${m.bones[bone.parent].name} (${bone.parent})`],
    [t('Position'), vector(bone.value.slice(0, 3))],
    [t('Position scale'), vector(bone.scale.slice(0, 3))],
    [t('Rotation (radians)'), vector(bone.value.slice(3))],
    [t('Rotation scale'), vector(bone.scale.slice(3))]
  ])] : []));
  $('hitboxInfo').replaceChildren(...(hitbox ? [data([
    [t('Bone'), `${m.bones[hitbox.bone].name} (${hitbox.bone})`],
    ['Hitgroup', `${hitbox.group} (${hitgroupName(hitbox.group)})`],
    [t('Minimum'), vector(hitbox.min)],
    [t('Maximum'), vector(hitbox.max)]
  ]), qcLine(qcHitbox(m, hitbox))] : []));
  $('attachmentInfo').replaceChildren(...(attachment ? [data([
    [t('Name'), attachment.name || t('(empty)')],
    [t('Bone'), `${m.bones[attachment.bone].name} (${attachment.bone})`],
    [t('Origin'), vector(attachment.origin)]
  ]), qcLine(qcAttachment(m, attachment))] : []));
}

function data(rows: [string, string][]): HTMLElement {
  return el('dl', { class: 'data' }, ...definitionList(rows));
}

function vector(v: number[]): string {
  return v.map(n => String(Math.round(n * 1e6) / 1e6 + 0)).join(', ');
}

function qcLine(text: string): HTMLElement {
  const copy = el('button', { type: 'button', title: t('Copy the line for the QC file') }, t('Copy'));
  copy.addEventListener('click', () => {
    copyButton = copy;
    vscode.postMessage({ type: 'copy', text });
  });
  return el('div', { class: 'qc' }, el('code', {}, text), copy);
}

let copyButton: HTMLElement | null = null;

function confirmCopy(): void {
  const button = copyButton;
  if (!button) return;
  button.textContent = t('Copied');
  setTimeout(() => { button.textContent = t('Copy'); }, 1500);
}

// ---------------------------------------------------------------- cámara, luz e información

function renderCamera(): void {
  const mode = camera.firstPerson ? 'firstPerson' : 'orbit';
  const nodes = slider(t('Field of view'), 10, 130, fov[mode], 0, v => {
    fov[mode] = v;
    camera.fov = v;
    invalidate();
  });
  if (!camera.firstPerson) {
    nodes.push(...dropdown(t('Projection'), [t('Perspective'), t('Orthographic')], camera.orthographic ? 1 : 0, i => {
      camera.orthographic = i === 1;
      invalidate();
    }));
  }
  $('cameraControls').replaceChildren(...nodes);
}

function renderLighting(): void {
  $('lighting').replaceChildren(
    ...slider(t('Yaw'), 0, 360, settings.lightYaw, 0, v => changeSettings({ lightYaw: v })),
    ...slider(t('Pitch'), -90, 90, settings.lightPitch, 0, v => changeSettings({ lightPitch: v })),
    ...slider(t('Ambient'), 0, 255, settings.ambient, 0, v => changeSettings({ ambient: v })),
    ...slider(t('Directional'), 0, 255, settings.shade, 0, v => changeSettings({ shade: v })),
    ...colorInput('Color', settings.lightColor, v => changeSettings({ lightColor: v })),
    ...colorInput(t('Background'), settings.background, v => changeSettings({ background: v }))
  );
}

function renderInfo(): void {
  const m = model!;
  $('info').replaceChildren(...definitionList([
    [t('Internal name'), m.name || t('(empty)')],
    [t('Size'), `${formatNumber(m.fileSize / 1024)} KB`],
    [t('Bones'), m.bones.length],
    ['Controllers', m.controllers.length],
    ['Hitboxes', m.hitboxes.length],
    ['Attachments', m.attachments.length],
    [t('Sequences'), m.sequences.length],
    [t('Sequence groups'), m.groupData.length],
    ['Bodyparts', m.bodyParts.length],
    [t('Textures'), m.textures.length],
    [t('Skin families'), m.skins.length],
    [t('Eye position'), vector(m.eyePosition)],
    ['Bounding box', describeBox(m.boundingBox)],
    ['Clipping box', describeBox(m.clippingBox)],
    ['Flags', flagNames(m.flags).join(', ') || t('none')]
  ]));
  for (const [option, box] of [['showBoundingBox', m.boundingBox], ['showClippingBox', m.clippingBox]] as const) {
    const input = document.querySelector<HTMLInputElement>(`[data-option="${option}"]`)!;
    input.disabled = isEmpty(box);
    input.parentElement!.title = isEmpty(box) ? t('This model does not define this box') : '';
  }
}

function isEmpty(box: Box): boolean {
  return [...box.min, ...box.max].every(n => n === 0);
}

function describeBox(box: Box): string {
  return isEmpty(box) ? t('not defined') : t('{0} to {1}', vector(box.min), vector(box.max));
}

function updateStats(): void {
  let verts = 0, tris = 0;
  model!.bodyParts.forEach((bp, i) => {
    verts += bp.models[bodies[i]]?.vertexCount ?? 0;
    tris += bp.models[bodies[i]]?.triangleCount ?? 0;
  });
  $('stats').textContent = `${t('{0} vertices', verts)} · ${t('{0} triangles', tris)}`;
}

// ---------------------------------------------------------------- eventos de la interfaz

$('autoRotate').setAttribute('aria-pressed', 'false');
$('autoRotate').addEventListener('click', () => {
  autoRotate = !autoRotate;
  $('autoRotate').setAttribute('aria-pressed', String(autoRotate));
  invalidate();
});
$('firstPerson').addEventListener('click', () => setFirstPerson(!camera.firstPerson));
$('reset').addEventListener('click', frameModel);
$('play').addEventListener('click', togglePlay);
$<HTMLSelectElement>('shade').addEventListener('change', e => {
  options.shade = (e.target as HTMLSelectElement).value as ViewOptions['shade'];
  invalidate();
});
document.querySelectorAll<HTMLInputElement>('[data-option]').forEach(input => {
  const key = input.dataset.option as Exclude<keyof ViewOptions, 'shade'>;
  input.checked = options[key];
  input.addEventListener('change', () => {
    options[key] = input.checked;
    invalidate();
  });
});
document.querySelectorAll<HTMLElement>('[data-view]').forEach(button => {
  button.addEventListener('click', () => {
    const [yaw, pitch] = button.dataset.view!.split(',').map(Number);
    if (camera.firstPerson) setFirstPerson(false);
    camera.yaw = (yaw * Math.PI) / 180;
    camera.pitch = (pitch * Math.PI) / 180;
    invalidate();
  });
});
$('lightReset').addEventListener('click', () => {
  changeSettings(DEFAULT_SETTINGS);
  renderLighting();
});
$('guideControls').replaceChildren(...dropdown(t('Aspect ratio'), ASPECT_RATIOS.map(([name]) => name), 0, i => {
  aspectRatio = ASPECT_RATIOS[i][1];
  updateScreen();
}));
for (const id of ['guideCrosshair', 'guideLines', 'guideOutside']) $(id).addEventListener('change', updateScreen);

frameInput.addEventListener('input', () => {
  const value = Number(frameInput.value);
  setPlaying(false);
  frame = value;
});
loopInput.addEventListener('change', invalidate);
soundInput.addEventListener('change', () => {
  sounds.setEnabled(soundInput.checked);
  loadSounds();
  renderEvents();
});
$('seqFilter').addEventListener('input', renderSequences);
listbox($('sequences'), selectSequence);
listbox($('bones'), i => toggleHighlight('bone', i));
listbox($('hitboxes'), i => toggleHighlight('hitbox', i));
listbox($('attachments'), i => toggleHighlight('attachment', i));

function togglePlay(): void {
  if (!playing && !loopInput.checked && frame >= lastFrameOf(sequence)) frame = 0;
  setPlaying(!playing);
}

window.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (textureView.isOpen) textureView.close();
    else if (highlight) setHighlight(null);
    return;
  }
  const target = e.target as HTMLElement;
  if (e.ctrlKey || e.metaKey || e.altKey || target.closest('input, select, button, summary')) return;
  if (textureView.isOpen) {
    // El modelo está tapado: solo se puede encuadrar la textura.
    if (e.key.toLowerCase() !== 'r') return;
    textureView.fit();
  } else if (e.key === ' ') togglePlay();
  else if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'ArrowRight') step(1);
  else if (e.key.toLowerCase() === 'r') frameModel();
  else return;
  e.preventDefault();
});

canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  e.preventDefault();
  (document.activeElement as HTMLElement | null)?.blur();
});
canvas.addEventListener('pointermove', e => {
  if (!canvas.hasPointerCapture(e.pointerId) || camera.firstPerson) return;
  const mirror = options.mirror ? -1 : 1;
  if (e.shiftKey || e.buttons & 6) {
    // Desplaza el objetivo para que el punto bajo el cursor siga al mouse.
    const { right, up } = cameraAxes(camera);
    const perPixel = (2 * camera.distance * Math.tan(verticalFov(camera.fov) / 2)) / canvas.clientHeight;
    camera.target = camera.target.map((v, k) =>
      v + (-e.movementX * mirror * right[k] + e.movementY * up[k]) * perPixel) as Vec3;
  } else {
    camera.yaw -= e.movementX * 0.008 * mirror;
    camera.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, camera.pitch + e.movementY * 0.008));
  }
  invalidate();
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('dblclick', frameModel);
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (camera.firstPerson) return;
  camera.distance = Math.max(1, Math.min(20000, camera.distance * Math.exp(e.deltaY * 0.001)));
  invalidate();
}, { passive: false });

canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  renderer = null;
});
canvas.addEventListener('webglcontextrestored', () => {
  renderer = Renderer.create(canvas);
  if (renderer && model) renderer.setModel(model);
  invalidate();
});
new ResizeObserver(updateScreen).observe(canvas);

window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
  const msg = event.data;
  try {
    if (msg.type === 'model') loadModel(msg);
    else if (msg.type === 'sound') void sounds.receive(msg.name, msg.data);
    else if (msg.type === 'settings') restoreSettings(msg.value);
    else if (msg.type === 'copied') confirmCopy();
    else if (msg.type === 'error') {
      restoreSettings(msg.settings);
      showMessage(msg.message);
    }
  } catch (err) {
    if (msg.type === 'model') $('fileName').textContent = msg.fileName;
    if (err instanceof MdlError) showMessage(err.message);
    else showMessage(t('The model could not be read; it may be corrupt. ({0})', err instanceof Error ? err.message : String(err)));
  }
});
renderCamera();
renderLighting();
showMessage(t('Loading model…'));
vscode.postMessage({ type: 'ready' });
