// Tests con un modelo sintético mínimo: no necesitan archivos del juego.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { MdlError, parseMdl, resolveTexture, textureToRgba } from '../out/webview/mdl.js';
import { Animator, advanceFrame, defaultBlend } from '../out/webview/anim.js';
import { activityName, bodiesFromValue, bodyValue, flagNames, qcAttachment, qcHitbox } from '../out/webview/names.js';
import { SoundPlayer, eventSound } from '../out/webview/sounds.js';
import { encodeBmp, exportName, uvMap } from '../out/webview/texture.js';

const { collectFiles, soundCandidates } = createRequire(import.meta.url)('../out/files.js');

class Builder {
  buf = Buffer.alloc(16384);
  end = 244;
  constructor(magic = 'IDST', version = 10) { this.buf.write(magic, 0, 'latin1'); this.i32(4, version); }
  alloc(n) { const o = this.end; this.end += (n + 3) & ~3; return o; }
  i32(o, ...v) { v.forEach((x, k) => this.buf.writeInt32LE(x, o + k * 4)); }
  i16(o, ...v) { v.forEach((x, k) => this.buf.writeInt16LE(x, o + k * 2)); }
  f32(o, ...v) { v.forEach((x, k) => this.buf.writeFloatLE(x, o + k * 4)); }
  str(o, s) { this.buf.write(s, o, 'latin1'); }
  done() { return this.buf.buffer.slice(this.buf.byteOffset, this.buf.byteOffset + this.end); }
}

function addTextures(b, sizes, flags = 0) {
  const table = b.alloc(sizes.length * 80);
  b.i32(180, sizes.length, table);
  sizes.forEach(([w, h], i) => {
    const data = b.alloc(w * h + 768);
    b.str(table + i * 80, `tex${i}.bmp`);
    b.i32(table + i * 80 + 64, flags, w, h, data);
    b.buf[data] = 255;
    b.buf[data + 1] = 1;
    b.buf.set([10, 20, 30], data + w * h + 3);
    b.buf.set([0, 0, 255], data + w * h + 255 * 3);
  });
}

/** Dos huesos (raíz en z=10, hijo a x=5), un triángulo en el hijo y una secuencia de 3 frames. */
function buildModel({ blends = 1, external = false } = {}) {
  const b = new Builder();
  const bones = b.alloc(2 * 112);
  b.i32(140, 2, bones);
  b.str(bones, 'root');
  b.i32(bones + 32, -1, 0, -1, -1, -1, -1, -1, -1);
  b.f32(bones + 64, 0, 0, 10, 0, 0, 0, 1, 1, 1, 1, 1, 1);
  b.str(bones + 112, 'child');
  b.i32(bones + 112 + 32, 0, 0, -1, -1, -1, -1, -1, 0);
  b.f32(bones + 112 + 64, 5, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, Math.PI / 200);
  const ctl = b.alloc(24);
  b.i32(148, 1, ctl);
  b.i32(ctl, 1, 0x20);
  b.f32(ctl + 8, -90, 90);

  const seq = b.alloc(176);
  b.i32(164, 1, seq);
  b.str(seq, 'spin');
  b.f32(seq + 32, 10);
  b.i32(seq + 56, 3);
  b.i32(seq + 120, blends);
  const anim = b.alloc(blends * 24);
  b.i32(seq + 124, anim);
  for (let k = 0; k < blends; k++) {
    // Canal ZR del hijo: {valid 2, total 3} -> k*10, 100 + k*10 y se repite el último.
    const data = b.alloc(6);
    b.buf[data] = 2;
    b.buf[data + 1] = 3;
    b.i16(data + 2, k * 10, 100 + k * 10);
    b.buf.writeUInt16LE(data - (anim + k * 24 + 12), anim + k * 24 + 12 + 10);
  }

  if (!external) {
    addTextures(b, [[4, 2], [8, 4]]);
    const skins = b.alloc(8);
    b.i32(192, 2, 2, skins);
    b.i16(skins, 0, 1, 1, 0);
  }

  const body = b.alloc(76);
  b.i32(204, 1, body);
  b.str(body, 'body');
  const sub = b.alloc(112);
  b.i32(body + 64, 1, 1, sub);
  const verts = b.alloc(4 * 12), norms = b.alloc(12), vinfo = b.alloc(4), ninfo = b.alloc(4);
  b.f32(verts, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0);
  b.f32(norms, 0, 0, 1);
  b.buf.fill(1, vinfo, vinfo + 4);
  const mesh = b.alloc(20), cmds = b.alloc(2 + 4 * 8 + 2 + 4 * 8 + 2);
  b.i16(cmds, 4, 0, 0, 0, 0, 1, 0, 4, 0, 2, 0, 0, 2, 3, 0, 4, 2);
  b.i16(cmds + 34, -4, 0, 0, 0, 0, 1, 0, 4, 0, 3, 0, 4, 2, 2, 0, 0, 2, 0);
  b.i32(mesh, 4, cmds, 0, 1, 0);
  b.i32(sub + 72, 1, mesh, 4, vinfo, verts, 1, ninfo, norms);
  return b.done();
}

function buildTextureFile() {
  const b = new Builder();
  addTextures(b, [[4, 2]]);
  const skins = b.alloc(4);
  b.i32(192, 1, 1, skins);
  return b.done();
}

const pose = extra => ({ sequence: 0, frame: 0, blend: [0, 0], controllers: [0], gaitSequence: -1, gaitFrame: 0, ...extra });
const angleOfChild = m => (Math.atan2(m[12 + 4], m[12]) * 180) / Math.PI;
const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('lee huesos en sus offsets y encadena las matrices', () => {
  const model = parseMdl({ main: buildModel() });
  assert.deepEqual(model.warnings, []);
  assert.deepEqual(model.bones[1].value.slice(0, 3), [5, 0, 0]);
  const m = new Animator(model).evaluate(pose({ sequence: -1 }));
  assert.deepEqual([m[12 + 3], m[12 + 7], m[12 + 11]], [5, 0, 10]);
});

test('decodifica strips y fans con la misma orientación', () => {
  const sm = parseMdl({ main: buildModel() }).bodyParts[0].models[0];
  assert.equal(sm.triangleCount, 4);
  const area = t => {
    const [a, b, c] = [0, 1, 2].map(k => sm.indices[t * 3 + k] * 3);
    const p = sm.positions;
    return (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a]);
  };
  for (let t = 0; t < 4; t++) assert.ok(area(t) > 0, `triángulo ${t} invertido`);
});

test('decodifica RLE, repite el último valor e interpola entre frames', () => {
  const a = new Animator(parseMdl({ main: buildModel() }));
  near(angleOfChild(a.evaluate(pose())), 0);
  near(angleOfChild(a.evaluate(pose({ frame: 0.5 }))), 45);
  near(angleOfChild(a.evaluate(pose({ frame: 1 }))), 90);
  near(angleOfChild(a.evaluate(pose({ frame: 2 }))), 90);
});

test('aplica bone controllers', () => {
  const a = new Animator(parseMdl({ main: buildModel() }));
  near(angleOfChild(a.evaluate(pose({ controllers: [30] }))), 30);
});

test('mezcla la grilla 3x3 de CS 1.6', () => {
  const model = parseMdl({ main: buildModel({ blends: 9 }) });
  const a = new Animator(model);
  assert.deepEqual(defaultBlend(model.sequences[0]), [0.5, 0.5]);
  for (const [s, t, index] of [[0, 0, 0], [1, 0, 2], [0.5, 0.5, 4], [0, 1, 6], [1, 1, 8], [0.25, 0, 0.5], [0, 0.75, 4.5]]) {
    near(angleOfChild(a.evaluate(pose({ blend: [s, t] }))), index * 9, 0.01);
  }
});

test('usa las texturas y skins del archivo T.mdl', () => {
  const main = buildModel({ external: true });
  assert.equal(parseMdl({ main }).warnings.length, 1);
  const model = parseMdl({ main, texture: buildTextureFile() });
  assert.deepEqual(model.warnings, []);
  assert.equal(model.textures[0].width, 4);
  assert.equal(resolveTexture(model, 0, 0), 0);
});

test('resuelve la textura según la familia de skins', () => {
  const model = parseMdl({ main: buildModel() });
  assert.equal(resolveTexture(model, 0, 0), 0);
  assert.equal(resolveTexture(model, 1, 0), 1);
  assert.equal(resolveTexture(model, 0, 99), -1);
});

test('solo el índice 255 con flag MASKED es transparente', () => {
  const tex = parseMdl({ main: buildModel() }).textures[0];
  assert.deepEqual([...textureToRgba(tex).slice(0, 8)], [0, 0, 255, 255, 10, 20, 30, 255]);
  assert.deepEqual([...textureToRgba({ ...tex, flags: 0x40 }).slice(0, 8)], [10, 20, 30, 0, 10, 20, 30, 255]);
});

test('rechaza formatos ajenos con un mensaje claro', () => {
  assert.throws(() => parseMdl({ main: new ArrayBuffer(0) }), MdlError);
  assert.throws(() => parseMdl({ main: new Builder('IDPO', 6).done() }), /Quake/);
  assert.throws(() => parseMdl({ main: new Builder('IDST', 48).done() }), /Source/);
});

test('los archivos truncados o alterados no cuelgan ni lanzan errores inesperados', () => {
  const original = buildModel({ blends: 9 });
  let seed = 1;
  const random = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 3000; i++) {
    const copy = original.slice(0, i % 3 ? original.byteLength : random(original.byteLength));
    const bytes = new Uint8Array(copy);
    for (let k = 0; k < 4 && bytes.length; k++) bytes[random(bytes.length)] = random(256);
    let model;
    try {
      model = parseMdl({ main: copy });
    } catch (e) {
      assert.ok(e instanceof MdlError || e instanceof RangeError, String(e));
      continue;
    }
    new Animator(model).evaluate(pose({ frame: 1 }));
  }
});

test('encuentra archivos compañeros sin distinguir mayúsculas y abre el modelo dueño', async () => {
  const disk = {
    'Orange.mdl': new Uint8Array(buildModel({ external: true })),
    'oranget.mdl': new Uint8Array(buildTextureFile())
  };
  const read = async name => disk[name];
  const direct = await collectFiles('Orange.mdl', Object.keys(disk), read);
  assert.ok(direct.payload.texture);
  assert.ok(direct.related.has('oranget.mdl'));
  const viaTexture = await collectFiles('oranget.mdl', Object.keys(disk), read);
  assert.equal(viaTexture.payload.fileName, 'Orange.mdl');
  assert.equal(viaTexture.payload.notes.length, 1);
});

test('entrega cada evento una sola vez por vuelta', () => {
  const seq = { numFrames: 11, fps: 10, events: [0, 4, 10, 99].map(frame => ({ frame, event: 1, options: '' })) };
  const play = (loop, seconds, steps) => {
    let frame = 0;
    const seen = [];
    for (let i = 0; i < steps; i++) {
      const next = advanceFrame(seq, frame, seconds, loop);
      frame = next.frame;
      seen.push(...next.events.map(e => e.frame));
    }
    return { frame, seen };
  };
  assert.deepEqual(advanceFrame(seq, 0, 0, true), { frame: 0, events: [] });
  // Sin bucle llega al final y no repite los eventos aunque siga avanzando.
  assert.deepEqual(play(false, 0.07, 40), { frame: 10, seen: [0, 4, 10, 99] });
  // Tres vueltas y un poco más: 31 pasos de un frame.
  const looped = play(true, 0.1, 31).seen;
  assert.equal(looped.filter(f => f === 4).length, 3);
  assert.equal(looped.filter(f => f === 10).length, 3);
  assert.equal(looped.filter(f => f === 0).length, 4);
});

test('convierte entre submodelos y valor body', () => {
  const part = (base, n) => ({ base, models: Array(n).fill({}) });
  const model = { bodyParts: [part(1, 2), part(2, 3), part(6, 1), part(6, 4)] };
  for (let value = 0; value < 24; value++) assert.equal(bodyValue(model, bodiesFromValue(model, value)), value);
  assert.deepEqual(bodiesFromValue(model, 1 + 2 * 2 + 6 * 3), [1, 2, 0, 3]);
});

test('nombra flags y activities, incluidos los desconocidos', () => {
  assert.deepEqual(flagNames(0), []);
  assert.deepEqual(flagNames(768), ['No Shade Light', 'Hitbox Collision']);
  assert.deepEqual(flagNames(0x1001), ['Rocket Trail', '0x1000']);
  assert.equal(activityName(1), 'ACT_IDLE');
  assert.equal(activityName(76), 'ACT_FLINCH_RIGHTLEG');
  assert.equal(activityName(1010), 'Activity 1010');
});

test('genera líneas QC con el formato de studiomdl', () => {
  const model = { bones: [{ name: 'flash' }] };
  assert.equal(
    qcHitbox(model, { bone: 0, group: 0, min: [-18.633114, -9.551085, -0], max: [0, 0, 5.138188] }),
    '$hbox 0 "flash" -18.633114 -9.551085 0.000000 0.000000 0.000000 5.138188');
  assert.equal(qcAttachment(model, { index: 1, bone: 0, origin: [0, -1.5, 0] }), '$attachment 1 "flash" 0.000000 -1.500000 0.000000');
});

test('arma el mapa UV sin repetir aristas y según la skin', () => {
  const model = parseMdl({ main: buildModel() });
  // Un cuadrado cubierto dos veces (strip y fan) con diagonales distintas.
  const uv = uvMap(model, 0, [0], 0);
  assert.equal(uv.triangleCount, 4);
  assert.equal(uv.visible, true);
  assert.ok(uv.edges.length / 4 === 5 || uv.edges.length / 4 === 6);
  assert.equal(uvMap(model, 1, [0], 0).triangleCount, 0);
  assert.equal(uvMap(model, 1, [0], 1).triangleCount, 4);
});

test('exporta BMP de 8 bits con filas alineadas a 4 bytes', () => {
  const pixels = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const palette = Uint8Array.from({ length: 768 }, (_, i) => i % 256);
  const bmp = Buffer.from(encodeBmp({ name: 'x', flags: 0, width: 5, height: 2, pixels, palette }));
  assert.equal(bmp.readUInt32LE(2), bmp.length);
  assert.equal(bmp.length, 1078 + 16);
  assert.deepEqual([...bmp.subarray(1078, 1083)], [6, 7, 8, 9, 10]);
  assert.deepEqual([...bmp.subarray(1086, 1091)], [1, 2, 3, 4, 5]);
  assert.deepEqual([...bmp.subarray(54 + 4, 54 + 8)], [5, 4, 3, 0]);
});

test('limpia nombres de textura que traen rutas', () => {
  const name = n => exportName({ name: n });
  assert.equal(name('..\\..\\a:b*.bmp'), 'a_b_');
  assert.equal(name('Backpack1.BMP'), 'Backpack1');
  assert.equal(name('..'), 'texture');
});

test('reconoce sonidos y solo los busca dentro de sound/', () => {
  const sound = options => eventSound({ frame: 0, event: 5004, options });
  assert.equal(sound('*scientist/hola.wav'), 'scientist/hola.wav');
  assert.equal(sound('weapons\\ak47_clipout.wav'), 'weapons/ak47_clipout.wav');
  assert.equal(sound('21'), null);
  assert.deepEqual(soundCandidates('/c:/cs/cstrike/models/player/urban/urban.mdl', 'weapons/a.wav'),
    ['/c:/cs/cstrike/sound/weapons/a.wav', '/c:/cs/valve/sound/weapons/a.wav']);
  assert.deepEqual(soundCandidates('/hl/valve/models/x.mdl', 'a.wav'), ['/hl/valve/sound/a.wav']);
  for (const bad of ['../../secreto.wav', '/etc/a.wav', 'a/../b.wav', 'c:/x.wav', 'a.txt', '']) {
    assert.deepEqual(soundCandidates('/cs/cstrike/models/x.mdl', bad), [], bad);
  }
  assert.deepEqual(soundCandidates('/otra/x.mdl', 'a.wav'), []);
});

test('vuelve a buscar los sonidos que faltaban, pero no los ya cargados', async () => {
  globalThis.AudioContext = class {
    decodeAudioData = async data => ({ data });
    close = async () => {};
  };
  const asked = [];
  const player = new SoundPlayer(name => asked.push(name), () => {});
  player.load(['a.wav']);
  assert.deepEqual(asked, []);
  player.setEnabled(true);
  player.load(['a.wav', 'b.wav', 'a.wav']);
  assert.deepEqual(asked.splice(0), ['a.wav', 'b.wav']);
  await player.receive('a.wav', new ArrayBuffer(4));
  await player.receive('b.wav', null);
  assert.deepEqual([player.state('a.wav'), player.state('b.wav')], ['ready', 'missing']);
  player.load(['a.wav', 'b.wav']);
  assert.deepEqual(asked, []);
  player.retryMissing();
  player.load(['a.wav', 'b.wav']);
  assert.deepEqual(asked, ['b.wav']);
});

test('ofrece elegir piernas solo si el modelo las tiene y hay secuencias para elegir', () => {
  const supports = (sequences, ...bones) => new Animator({
    bones: bones.map(([name, parent]) => ({ name, parent })), controllers: [], sequences: Array(sequences).fill({})
  }).supportsGait;
  const torso = [['Bip01', -1], ['Bip01 Pelvis', 0], ['Bip01 Spine', 1]];
  assert.equal(supports(5, ...torso, ['Bip01 L Thigh', 1]), true);
  assert.equal(supports(5, ...torso, ['Bip01 L Leg', 1]), true);
  assert.equal(supports(1, ...torso, ['Bip01 L Leg', 1]), false);
  assert.equal(supports(5, ...torso, ['Bip01 R Hand', 2]), false);
  // v_squeak.mdl: las patas del bicho no salen de la pelvis del jugador.
  assert.equal(supports(5, ...torso, ['Bip01 L Leg', 2]), false);
});

test('la traducción al español cubre todos los textos y conserva sus valores', () => {
  const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const es = JSON.parse(read('l10n/bundle.l10n.es.json'));
  const sources = ['src/', 'src/webview/'].flatMap(dir =>
    fs.readdirSync(new URL('../' + dir, import.meta.url)).filter(f => f.endsWith('.ts')).map(f => read(dir + f)));
  const used = new Set([
    ...sources.flatMap(s => [...s.matchAll(/\bt\('([^']+)'/g), ...s.matchAll(/notes\.push\(\['([^']+)'/g)].map(m => m[1])),
    ...[...read('media/viewer.html').matchAll(/\{\{t:(.+?)\}\}/g)].map(m => m[1])
  ]);
  assert.deepEqual(Object.keys(es).sort(), [...used].sort());
  const values = s => (s.match(/\{\d\}/g) ?? []).sort();
  for (const [en, text] of Object.entries(es)) assert.deepEqual(values(text), values(en), en);
  assert.deepEqual(Object.keys(JSON.parse(read('package.nls.es.json'))), Object.keys(JSON.parse(read('package.nls.json'))));
});
