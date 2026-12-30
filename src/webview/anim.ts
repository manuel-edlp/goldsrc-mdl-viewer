/**
 * Evaluación de poses. Replica StudioCalcRotations / StudioSetupBones del motor:
 * canales RLE, bone controllers, slerp entre frames y mezcla de 2, 4 y 9 animaciones.
 */
import {
  MAX_BONES, type BoneController, type Sequence, type SequenceEvent, type StudioModel
} from './mdl.js';

const TYPE_MASK = 0x7fff;
const TYPE_RLOOP = 0x8000;
const TYPE_ROTATION = 0x0008 | 0x0010 | 0x0020;
const MOTION_X = 0x0001;
const MOTION_Y = 0x0002;
const MOTION_Z = 0x0004;

/** Cantidad de secuencias decodificadas que se conservan en memoria. */
const CACHE_SIZE = 12;

/** Tope de valores por blend; solo un archivo dañado puede superarlo. */
const MAX_SAMPLES = 16_000_000;

export interface PoseInput {
  /** -1 = pose base (valores por defecto de los huesos). */
  sequence: number;
  /** Frame fraccionario en [0, numFrames - 1]. */
  frame: number;
  /** Mezcla normalizada 0..1 en cada eje. */
  blend: [number, number];
  /** Valor en unidades reales (grados o distancia) por controller. */
  controllers: number[];
  /** Secuencia de piernas de CS (gaitsequence), -1 = ninguna. */
  gaitSequence: number;
  gaitFrame: number;
}

interface Pose {
  pos: Float32Array;
  quat: Float32Array;
}

const newPose = (): Pose => ({ pos: new Float32Array(MAX_BONES * 3), quat: new Float32Array(MAX_BONES * 4) });

export class Animator {
  /** Matrices 3x4 por filas (hueso -> mundo), 12 floats por hueso. */
  readonly matrices = new Float32Array(MAX_BONES * 12);
  /** El modelo tiene el esqueleto Bip01 que necesita la mezcla de piernas de CS. */
  readonly supportsGait: boolean;

  /** Por secuencia, un array por blend con [frame][hueso][6 canales] aplanado. */
  private readonly cache = new Map<number, Float32Array[] | null>();
  private readonly adjust: Float32Array;
  private readonly poses = [newPose(), newPose(), newPose(), newPose()];
  private readonly gaitBones: boolean[];

  constructor(private readonly model: StudioModel) {
    this.adjust = new Float32Array(model.controllers.length);
    // Identidad en el hueso 0, para que un modelo sin huesos igual se dibuje.
    this.matrices[0] = this.matrices[5] = this.matrices[10] = 1;
    const names = model.bones.map(b => b.name);
    // Las armas heredan la columna y la pelvis del esqueleto del jugador, pero no las piernas.
    const hasLegs = model.bones.some(b => names[b.parent] === 'Bip01 Pelvis' && /leg|thigh/i.test(b.name));
    this.supportsGait = hasLegs && names.includes('Bip01 Spine') && model.sequences.length > 1;
    let copy = true;
    this.gaitBones = model.bones.map(b => {
      if (b.name === 'Bip01 Spine') copy = false;
      else if (b.parent >= 0 && names[b.parent] === 'Bip01 Pelvis') copy = true;
      return copy;
    });
  }

  /** false si los datos de la secuencia no están disponibles (p. ej. falta el grupo externo). */
  hasAnimation(sequence: number): boolean {
    return this.getAnimation(sequence) !== null;
  }

  evaluate(input: PoseInput): Float32Array {
    this.computeAdjust(input.controllers);
    const [out, b, c, d] = this.poses;
    const seq = this.model.sequences[input.sequence];
    const anim = seq ? this.getAnimation(input.sequence) : null;

    if (!seq || !anim) {
      this.basePose(out);
    } else {
      const [s, t] = input.blend;
      const f = input.frame;
      if (anim.length === 9) {
        // Grilla 3x3 de CS 1.6: 0..0.5 mezcla la primera mitad y 0.5..1 la segunda.
        const col = s < 0.5 ? 0 : 1;
        const row = t < 0.5 ? 0 : 1;
        const cs = s * 2 - col;
        const ct = t * 2 - row;
        const first = row * 3 + col;
        this.samplePose(seq, anim[first], f, out);
        this.samplePose(seq, anim[first + 1], f, b);
        this.samplePose(seq, anim[first + 3], f, c);
        this.samplePose(seq, anim[first + 4], f, d);
        this.blendPose(out, b, cs);
        this.blendPose(c, d, cs);
        this.blendPose(out, c, ct);
      } else {
        this.samplePose(seq, anim[0], f, out);
        if (anim.length > 1) {
          this.samplePose(seq, anim[1], f, b);
          this.blendPose(out, b, s);
        }
        if (anim.length === 4) {
          this.samplePose(seq, anim[2], f, c);
          this.samplePose(seq, anim[3], f, d);
          this.blendPose(c, d, s);
          this.blendPose(out, c, t);
        }
      }
      this.applyGait(input, out, b);
    }
    this.buildMatrices(out);
    return this.matrices;
  }

  private applyGait(input: PoseInput, out: Pose, tmp: Pose): void {
    const gait = this.model.sequences[input.gaitSequence];
    if (!gait || !this.supportsGait) return;
    const anim = this.getAnimation(input.gaitSequence);
    if (!anim) return;
    this.samplePose(gait, anim[0], input.gaitFrame, tmp);
    for (let i = 0; i < this.gaitBones.length; i++) {
      if (!this.gaitBones[i]) continue;
      for (let k = 0; k < 3; k++) out.pos[i * 3 + k] = tmp.pos[i * 3 + k];
      for (let k = 0; k < 4; k++) out.quat[i * 4 + k] = tmp.quat[i * 4 + k];
    }
  }

  private getAnimation(index: number): Float32Array[] | null {
    const cached = this.cache.get(index);
    if (cached !== undefined) {
      this.cache.delete(index);
      this.cache.set(index, cached);
      return cached;
    }
    const seq = this.model.sequences[index];
    const anim = seq ? decodeSequence(this.model, seq) : null;
    this.cache.set(index, anim);
    if (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
    return anim;
  }

  private computeAdjust(values: number[]): void {
    this.model.controllers.forEach((c, i) => {
      const v = values[i] ?? defaultControllerValue(c);
      this.adjust[i] = c.type & TYPE_ROTATION ? (v * Math.PI) / 180 : v;
    });
  }

  private basePose(out: Pose): void {
    const { bones } = this.model;
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i];
      for (let k = 0; k < 3; k++) out.pos[i * 3 + k] = b.value[k] + this.adj(b.controllers[k]);
      eulerToQuat(
        b.value[3] + this.adj(b.controllers[3]),
        b.value[4] + this.adj(b.controllers[4]),
        b.value[5] + this.adj(b.controllers[5]),
        out.quat, i * 4
      );
    }
  }

  private adj(controller: number): number {
    return controller >= 0 && controller < this.adjust.length ? this.adjust[controller] : 0;
  }

  private samplePose(seq: Sequence, data: Float32Array, frame: number, out: Pose): void {
    const { bones } = this.model;
    const last = seq.numFrames - 1;
    const f0 = Math.min(last, Math.max(0, Math.floor(frame)));
    const f1 = Math.min(last, f0 + 1);
    const s = Math.min(1, Math.max(0, frame - f0));
    const stride = bones.length * 6;
    for (let i = 0; i < bones.length; i++) {
      const ctl = bones[i].controllers;
      const a = f0 * stride + i * 6;
      const b = f1 * stride + i * 6;
      for (let k = 0; k < 3; k++) {
        out.pos[i * 3 + k] = data[a + k] + (data[b + k] - data[a + k]) * s + this.adj(ctl[k]);
      }
      const ax = this.adj(ctl[3]);
      const ay = this.adj(ctl[4]);
      const az = this.adj(ctl[5]);
      eulerToQuat(data[a + 3] + ax, data[a + 4] + ay, data[a + 5] + az, out.quat, i * 4);
      if (s > 0 && (data[a + 3] !== data[b + 3] || data[a + 4] !== data[b + 4] || data[a + 5] !== data[b + 5])) {
        eulerToQuat(data[b + 3] + ax, data[b + 4] + ay, data[b + 5] + az, tmpQuat, 0);
        slerp(out.quat, i * 4, tmpQuat, 0, s);
      }
    }
    // El motor mueve la entidad con este desplazamiento, por eso se quita del hueso.
    if (seq.motionBone >= 0 && seq.motionBone < bones.length) {
      if (seq.motionType & MOTION_X) out.pos[seq.motionBone * 3] = 0;
      if (seq.motionType & MOTION_Y) out.pos[seq.motionBone * 3 + 1] = 0;
      if (seq.motionType & MOTION_Z) out.pos[seq.motionBone * 3 + 2] = 0;
    }
  }

  private blendPose(out: Pose, other: Pose, s: number): void {
    if (s <= 0) return;
    const n = this.model.bones.length;
    for (let i = 0; i < n * 3; i++) out.pos[i] += (other.pos[i] - out.pos[i]) * s;
    for (let i = 0; i < n; i++) slerp(out.quat, i * 4, other.quat, i * 4, s);
  }

  private buildMatrices(pose: Pose): void {
    const { bones } = this.model;
    const m = this.matrices;
    const { pos, quat } = pose;
    for (let i = 0; i < bones.length; i++) {
      const x = quat[i * 4], y = quat[i * 4 + 1], z = quat[i * 4 + 2], w = quat[i * 4 + 3];
      const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
      const l00 = 1 - 2 * (y * y + z * z), l01 = 2 * (x * y - w * z), l02 = 2 * (x * z + w * y);
      const l10 = 2 * (x * y + w * z), l11 = 1 - 2 * (x * x + z * z), l12 = 2 * (y * z - w * x);
      const l20 = 2 * (x * z - w * y), l21 = 2 * (y * z + w * x), l22 = 1 - 2 * (x * x + y * y);
      const o = i * 12;
      const parent = bones[i].parent;
      if (parent < 0) {
        m[o] = l00; m[o + 1] = l01; m[o + 2] = l02; m[o + 3] = px;
        m[o + 4] = l10; m[o + 5] = l11; m[o + 6] = l12; m[o + 7] = py;
        m[o + 8] = l20; m[o + 9] = l21; m[o + 10] = l22; m[o + 11] = pz;
        continue;
      }
      for (let r = 0; r < 3; r++) {
        const p = parent * 12 + r * 4;
        const a = m[p], b = m[p + 1], c = m[p + 2];
        m[o + r * 4] = a * l00 + b * l10 + c * l20;
        m[o + r * 4 + 1] = a * l01 + b * l11 + c * l21;
        m[o + r * 4 + 2] = a * l02 + b * l12 + c * l22;
        m[o + r * 4 + 3] = a * px + b * py + c * pz + m[p + 3];
      }
    }
  }
}

const tmpQuat = new Float32Array(4);

/** Avanza la reproducción y devuelve los eventos que quedaron entre el frame anterior y el nuevo. */
export function advanceFrame(
  seq: Sequence, from: number, seconds: number, loop: boolean
): { frame: number; events: SequenceEvent[] } {
  const last = seq.numFrames - 1;
  if (last <= 0) return { frame: 0, events: [] };
  if (!(seq.fps > 0) || seconds <= 0) return { frame: from, events: [] };
  const raw = from + seconds * seq.fps;
  const crossed = (test: (frame: number) => boolean) =>
    seq.events.filter(e => test(Math.min(last, Math.max(0, e.frame))));

  if (raw < last) return { frame: raw, events: crossed(f => f >= from && f < raw) };
  if (!loop) return { frame: last, events: from < last ? crossed(f => f >= from) : [] };
  // El último frame repite al primero: el ciclo dura numFrames - 1.
  const frame = raw % last;
  return { frame, events: crossed(f => f >= from || f < frame) };
}

/** Rango utilizable por un control de la interfaz. */
export function controllerRange(c: BoneController): [number, number] {
  if (c.type & TYPE_RLOOP) return [c.start, c.start + 360];
  return c.start <= c.end ? [c.start, c.end] : [c.end, c.start];
}

export function defaultControllerValue(c: BoneController): number {
  const [lo, hi] = controllerRange(c);
  return Math.min(hi, Math.max(lo, 0));
}

/** Posición normalizada del valor 0 dentro del rango de mezcla. */
export function defaultBlend(seq: Sequence): [number, number] {
  if (seq.numBlends === 9) return [0.5, 0.5];
  const at = (i: 0 | 1) => {
    const start = seq.blendStart[i], end = seq.blendEnd[i];
    return start === end ? 0 : Math.min(1, Math.max(0, -start / (end - start)));
  };
  return [at(0), at(1)];
}

/** Nombre legible del canal que mueve un controller. */
export function channelName(type: number): string {
  switch (type & TYPE_MASK) {
    case 0x01: return 'X';
    case 0x02: return 'Y';
    case 0x04: return 'Z';
    case 0x08: return 'rot X';
    case 0x10: return 'rot Y';
    case 0x20: return 'rot Z';
    default: return '';
  }
}

/** Decodifica todos los blends de una secuencia, o null si faltan datos. */
export function decodeSequence(model: StudioModel, seq: Sequence): Float32Array[] | null {
  const view = model.groupData[seq.seqGroup];
  const numBones = model.bones.length;
  if (!view || numBones === 0) return null;
  const size = numBones * 12;
  if (seq.animIndex <= 0 || seq.animIndex + size * seq.numBlends > view.byteLength) return null;

  const stride = numBones * 6;
  if (seq.numFrames * stride > MAX_SAMPLES) return null;
  const blends: Float32Array[] = [];
  for (let b = 0; b < seq.numBlends; b++) {
    const out = new Float32Array(seq.numFrames * stride);
    for (let i = 0; i < numBones; i++) {
      const bone = model.bones[i];
      const anim = seq.animIndex + b * size + i * 12;
      for (let ch = 0; ch < 6; ch++) {
        const rel = view.getUint16(anim + ch * 2, true);
        decodeChannel(view, rel ? anim + rel : 0, out, i * 6 + ch, stride, seq.numFrames, bone.value[ch], bone.scale[ch]);
      }
    }
    blends.push(out);
  }
  return blends;
}

/** Canal RLE: bloques {valid, total} seguidos de `valid` shorts; el último se repite hasta `total`. */
function decodeChannel(
  view: DataView, offset: number, out: Float32Array, first: number, stride: number,
  numFrames: number, base: number, scale: number
): void {
  let frame = 0;
  let value = base;
  if (offset > 0) {
    let cursor = offset;
    while (frame < numFrames && cursor + 2 <= view.byteLength) {
      const valid = view.getUint8(cursor);
      const total = view.getUint8(cursor + 1);
      cursor += 2;
      if (total === 0 || cursor + valid * 2 > view.byteLength) break;
      for (let k = 0; k < total && frame < numFrames; k++, frame++) {
        if (k < valid) value = base + view.getInt16(cursor + k * 2, true) * scale;
        out[first + frame * stride] = value;
      }
      cursor += valid * 2;
    }
  }
  for (; frame < numFrames; frame++) out[first + frame * stride] = value;
}

function eulerToQuat(rx: number, ry: number, rz: number, out: Float32Array, o: number): void {
  const sx = Math.sin(rx * 0.5), cx = Math.cos(rx * 0.5);
  const sy = Math.sin(ry * 0.5), cy = Math.cos(ry * 0.5);
  const sz = Math.sin(rz * 0.5), cz = Math.cos(rz * 0.5);
  out[o] = sx * cy * cz - cx * sy * sz;
  out[o + 1] = cx * sy * cz + sx * cy * sz;
  out[o + 2] = cx * cy * sz - sx * sy * cz;
  out[o + 3] = cx * cy * cz + sx * sy * sz;
}

/** a = slerp(a, b, t) por el camino más corto. */
function slerp(a: Float32Array, ao: number, b: Float32Array, bo: number, t: number): void {
  let dot = a[ao] * b[bo] + a[ao + 1] * b[bo + 1] + a[ao + 2] * b[bo + 2] + a[ao + 3] * b[bo + 3];
  const sign = dot < 0 ? -1 : 1;
  dot = Math.min(1, dot * sign);
  let wa = 1 - t;
  let wb = t;
  if (dot < 0.9999) {
    const omega = Math.acos(dot);
    const inv = 1 / Math.sin(omega);
    wa = Math.sin(wa * omega) * inv;
    wb = Math.sin(wb * omega) * inv;
  }
  wb *= sign;
  let len = 0;
  for (let k = 0; k < 4; k++) {
    const v = a[ao + k] * wa + b[bo + k] * wb;
    a[ao + k] = v;
    len += v * v;
  }
  len = 1 / Math.sqrt(len);
  for (let k = 0; k < 4; k++) a[ao + k] *= len;
}
