/**
 * Parser de GoldSrc StudioModel v10 (IDST). No depende de VS Code ni del DOM.
 * Los offsets corresponden a las estructuras de `studio.h` del SDK de Half-Life.
 */

import { t } from './l10n.js';

export const NF_FLATSHADE = 0x0001;
export const NF_CHROME = 0x0002;
export const NF_FULLBRIGHT = 0x0004;
export const NF_NOMIPS = 0x0008;
export const NF_ADDITIVE = 0x0020;
export const NF_MASKED = 0x0040;

export const SEQ_LOOPING = 0x0001;

/** Límite de MAXSTUDIOBONES del motor. */
export const MAX_BONES = 128;

const HEADER_SIZE = 244;
const BONE_SIZE = 112;
const CONTROLLER_SIZE = 24;
const HITBOX_SIZE = 32;
const SEQUENCE_SIZE = 176;
const EVENT_SIZE = 76;
const SEQGROUP_SIZE = 104;
const TEXTURE_SIZE = 80;
const BODYPART_SIZE = 76;
const SUBMODEL_SIZE = 112;
const MESH_SIZE = 20;
const ATTACHMENT_SIZE = 88;

export type Vec3 = [number, number, number];

export interface Bone {
  name: string;
  parent: number;
  /** Índice en la tabla de controllers para X,Y,Z,XR,YR,ZR (-1 = ninguno). */
  controllers: number[];
  /** Posición (3) y rotación en radianes (3) por defecto. */
  value: number[];
  scale: number[];
}

export interface BoneController {
  bone: number;
  type: number;
  start: number;
  end: number;
  /** 0-3 = canal controlable, 4 = boca. */
  index: number;
}

export interface Box {
  min: Vec3;
  max: Vec3;
}

export interface Hitbox extends Box {
  /** Posición en la tabla del archivo. */
  index: number;
  bone: number;
  group: number;
}

export interface Attachment {
  /** Posición en la tabla del archivo; es el número que usa el motor. */
  index: number;
  name: string;
  bone: number;
  origin: Vec3;
}

export interface SequenceEvent {
  frame: number;
  event: number;
  options: string;
}

export interface Sequence {
  label: string;
  fps: number;
  flags: number;
  activity: number;
  activityWeight: number;
  events: SequenceEvent[];
  numFrames: number;
  motionType: number;
  motionBone: number;
  linearMovement: Vec3;
  numBlends: number;
  animIndex: number;
  blendType: [number, number];
  blendStart: [number, number];
  blendEnd: [number, number];
  seqGroup: number;
}

export interface Texture {
  name: string;
  flags: number;
  width: number;
  height: number;
  /** null si los datos están fuera del archivo. */
  pixels: Uint8Array | null;
  palette: Uint8Array | null;
}

export interface MeshRange {
  skinRef: number;
  firstIndex: number;
  indexCount: number;
}

export interface SubModel {
  name: string;
  vertexCount: number;
  normalCount: number;
  triangleCount: number;
  /** Posiciones y normales en el espacio local de su hueso. */
  positions: Float32Array;
  normals: Float32Array;
  /** Coordenadas de textura en téxeles (se dividen por el tamaño al dibujar). */
  st: Float32Array;
  /** Pares [hueso del vértice, hueso de la normal]. */
  bones: Uint8Array;
  indices: Uint32Array;
  meshes: MeshRange[];
}

export interface BodyPart {
  name: string;
  /** Peso de esta parte dentro del valor `body`. */
  base: number;
  models: SubModel[];
}

export interface StudioModel {
  name: string;
  fileSize: number;
  flags: number;
  eyePosition: Vec3;
  /** $bbox del QC. */
  boundingBox: Box;
  /** $cbox del QC. */
  clippingBox: Box;
  bones: Bone[];
  controllers: BoneController[];
  hitboxes: Hitbox[];
  sequences: Sequence[];
  /** Datos de cada grupo de secuencias: [0] es el propio .mdl, el resto son nombreNN.mdl. */
  groupData: (DataView | null)[];
  textures: Texture[];
  /** skins[familia][skinRef] = índice de textura. */
  skins: number[][];
  bodyParts: BodyPart[];
  attachments: Attachment[];
  warnings: string[];
}

export interface MdlFiles {
  main: ArrayBuffer;
  /** Archivo compañero nombreT.mdl. */
  texture?: ArrayBuffer | null;
  /** groups[i] = datos del grupo i (el índice 0 no se usa). */
  groups?: (ArrayBuffer | null)[];
}

export class MdlError extends Error {}

export function parseMdl(files: MdlFiles): StudioModel {
  const warnings: string[] = [];
  const view = new DataView(files.main);
  checkHeader(view);

  const bones = readBones(view);
  const sequences = readSequences(view, warnings);
  const numGroups = view.getInt32(172, true);

  const groupData: (DataView | null)[] = [view];
  if (numGroups > 1) {
    checkTable(view, view.getInt32(176, true), numGroups, SEQGROUP_SIZE, t('sequence group'));
  }
  for (let g = 1; g < numGroups; g++) {
    const buf = files.groups?.[g];
    const groupView = buf ? new DataView(buf) : null;
    if (groupView && groupView.byteLength >= 8 && readString(groupView, 0, 4) === 'IDSQ') {
      groupData.push(groupView);
    } else {
      groupData.push(null);
      const affected = sequences.filter(s => s.seqGroup === g).length;
      warnings.push(t('The file for sequence group {0} is missing or invalid ({1} sequences without animation).', pad2(g), affected));
    }
  }

  // Como en el motor: sin texturas propias, texturas y skins salen de nombreT.mdl.
  let texView: DataView | null = view;
  if (view.getInt32(180, true) === 0 && bones.length > 0) {
    texView = files.texture ? new DataView(files.texture) : null;
    if (texView) {
      try {
        checkHeader(texView);
      } catch {
        texView = null;
      }
    }
    if (!texView) warnings.push(t('The model uses external textures and no valid T.mdl file was found in the same folder.'));
  }
  const textures = texView ? readTextures(texView, warnings) : [];
  const skins = texView ? readSkins(texView, textures.length, warnings) : [];

  return {
    name: readString(view, 8, 64),
    fileSize: view.byteLength,
    flags: view.getInt32(136, true),
    eyePosition: readVec3(view, 76),
    boundingBox: { min: readVec3(view, 88), max: readVec3(view, 100) },
    clippingBox: { min: readVec3(view, 112), max: readVec3(view, 124) },
    bones,
    controllers: readControllers(view),
    hitboxes: readHitboxes(view, bones.length),
    sequences,
    groupData,
    textures,
    skins,
    bodyParts: readBodyParts(view, bones.length, warnings),
    attachments: readAttachments(view, bones.length),
    warnings
  };
}

/** Textura de una malla según la familia de skins elegida, o -1. */
export function resolveTexture(model: StudioModel, family: number, skinRef: number): number {
  const row = model.skins[family] ?? model.skins[0];
  const index = row && skinRef >= 0 && skinRef < row.length ? row[skinRef] : skinRef;
  return index >= 0 && index < model.textures.length ? index : -1;
}

/**
 * Convierte la imagen de 8 bits a RGBA. Solo las texturas con flag MASKED tienen
 * transparencia, y únicamente en el índice 255 de la paleta.
 */
export function textureToRgba(tex: Texture): Uint8ClampedArray<ArrayBuffer> | null {
  const { pixels, palette, width, height } = tex;
  if (!pixels || !palette) return null;
  const masked = (tex.flags & NF_MASKED) !== 0;
  const lut = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    lut[i] = (0xff000000 | (palette[i * 3 + 2] << 16) | (palette[i * 3 + 1] << 8) | palette[i * 3]) >>> 0;
  }
  if (masked) lut[255] = 0;

  const out = new Uint32Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = lut[pixels[i]];

  if (masked) {
    // Los téxeles transparentes toman el color de un vecino opaco (alfa 0) para
    // que el filtrado bilineal no dibuje un borde oscuro.
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (pixels[i] !== 255) continue;
        const near =
          x > 0 && pixels[i - 1] !== 255 ? pixels[i - 1] :
          x + 1 < width && pixels[i + 1] !== 255 ? pixels[i + 1] :
          y > 0 && pixels[i - width] !== 255 ? pixels[i - width] :
          y + 1 < height && pixels[i + width] !== 255 ? pixels[i + width] : -1;
        if (near >= 0) out[i] = lut[near] & 0x00ffffff;
      }
    }
  }
  return new Uint8ClampedArray(out.buffer);
}

function checkHeader(view: DataView): void {
  if (view.byteLength < 8) throw new MdlError(t('The file is empty or truncated.'));
  const magic = readString(view, 0, 4);
  const version = view.getInt32(4, true);
  if (magic === 'IDSQ') {
    throw new MdlError(t('This is a sequence container (IDSQ) with no mesh of its own, and the main .mdl was not found in the same folder.'));
  }
  if (magic !== 'IDST') {
    const hint = magic === 'IDPO' ? ' ' + t('It looks like a Quake model.') : '';
    throw new MdlError(t('Not a GoldSrc StudioModel: the header is "{0}" and "IDST" was expected.', magic) + hint);
  }
  if (version !== 10) {
    const hint = version >= 44 ? ' ' + t('It looks like a Source engine model.') : '';
    throw new MdlError(t('Unsupported StudioModel version: {0}. GoldSrc and CS 1.6 use version 10.', version) + hint);
  }
  if (view.byteLength < HEADER_SIZE) throw new MdlError(t('The header is truncated.'));
}

function checkTable(view: DataView, offset: number, count: number, size: number, what: string): void {
  if (count < 0 || (count > 0 && (offset < 0 || offset + count * size > view.byteLength))) {
    throw new MdlError(t('Corrupt file: the {0} table is outside the file.', what));
  }
}

function readBones(view: DataView): Bone[] {
  const count = view.getInt32(140, true);
  const index = view.getInt32(144, true);
  checkTable(view, index, count, BONE_SIZE, t('bone'));
  if (count > MAX_BONES) throw new MdlError(t('The model has {0} bones; the GoldSrc maximum is {1}.', count, MAX_BONES));
  const bones: Bone[] = [];
  for (let i = 0; i < count; i++) {
    const o = index + i * BONE_SIZE;
    const parent = view.getInt32(o + 32, true);
    bones.push({
      name: readString(view, o, 32),
      // Un padre siempre va antes que sus hijos; cualquier otra cosa es basura.
      parent: parent >= 0 && parent < i ? parent : -1,
      controllers: readInts(view, o + 40, 6),
      value: readFloats(view, o + 64, 6),
      scale: readFloats(view, o + 88, 6)
    });
  }
  return bones;
}

function readControllers(view: DataView): BoneController[] {
  const count = view.getInt32(148, true);
  const index = view.getInt32(152, true);
  checkTable(view, index, count, CONTROLLER_SIZE, t('controller'));
  return Array.from({ length: count }, (_, i) => {
    const o = index + i * CONTROLLER_SIZE;
    return {
      bone: view.getInt32(o, true),
      type: view.getInt32(o + 4, true),
      start: view.getFloat32(o + 8, true),
      end: view.getFloat32(o + 12, true),
      index: view.getInt32(o + 20, true)
    };
  });
}

function readHitboxes(view: DataView, numBones: number): Hitbox[] {
  const count = view.getInt32(156, true);
  const index = view.getInt32(160, true);
  checkTable(view, index, count, HITBOX_SIZE, t('hitbox'));
  return Array.from({ length: count }, (_, i) => {
    const o = index + i * HITBOX_SIZE;
    return {
      index: i,
      bone: view.getInt32(o, true),
      group: view.getInt32(o + 4, true),
      min: readVec3(view, o + 8),
      max: readVec3(view, o + 20)
    };
  }).filter(h => h.bone >= 0 && h.bone < numBones);
}

function readAttachments(view: DataView, numBones: number): Attachment[] {
  const count = view.getInt32(212, true);
  const index = view.getInt32(216, true);
  checkTable(view, index, count, ATTACHMENT_SIZE, t('attachment'));
  return Array.from({ length: count }, (_, i) => {
    const o = index + i * ATTACHMENT_SIZE;
    return {
      index: i,
      name: readString(view, o, 32),
      bone: view.getInt32(o + 36, true),
      origin: readVec3(view, o + 40)
    };
  }).filter(a => a.bone >= 0 && a.bone < numBones);
}

function readSequences(view: DataView, warnings: string[]): Sequence[] {
  const count = view.getInt32(164, true);
  const index = view.getInt32(168, true);
  checkTable(view, index, count, SEQUENCE_SIZE, t('sequence'));
  const sequences: Sequence[] = [];
  for (let i = 0; i < count; i++) {
    const o = index + i * SEQUENCE_SIZE;
    const label = readString(view, o, 32) || `seq_${i}`;
    const numEvents = view.getInt32(o + 48, true);
    const eventIndex = view.getInt32(o + 52, true);
    const events: SequenceEvent[] = [];
    if (numEvents > 0) {
      if (eventIndex >= 0 && eventIndex + numEvents * EVENT_SIZE <= view.byteLength) {
        for (let e = 0; e < numEvents; e++) {
          const eo = eventIndex + e * EVENT_SIZE;
          events.push({
            frame: view.getInt32(eo, true),
            event: view.getInt32(eo + 4, true),
            options: readString(view, eo + 12, 64)
          });
        }
      } else {
        warnings.push(t('The events of sequence "{0}" are outside the file.', label));
      }
    }
    sequences.push({
      label,
      fps: view.getFloat32(o + 32, true),
      flags: view.getInt32(o + 36, true),
      activity: view.getInt32(o + 40, true),
      activityWeight: view.getInt32(o + 44, true),
      events,
      numFrames: Math.max(1, view.getInt32(o + 56, true)),
      motionType: view.getInt32(o + 68, true),
      motionBone: view.getInt32(o + 72, true),
      linearMovement: readVec3(view, o + 76),
      numBlends: Math.max(1, view.getInt32(o + 120, true)),
      animIndex: view.getInt32(o + 124, true),
      blendType: [view.getInt32(o + 128, true), view.getInt32(o + 132, true)],
      blendStart: [view.getFloat32(o + 136, true), view.getFloat32(o + 140, true)],
      blendEnd: [view.getFloat32(o + 144, true), view.getFloat32(o + 148, true)],
      seqGroup: view.getInt32(o + 156, true)
    });
  }
  return sequences;
}

function readTextures(view: DataView, warnings: string[]): Texture[] {
  const count = view.getInt32(180, true);
  const index = view.getInt32(184, true);
  checkTable(view, index, count, TEXTURE_SIZE, t('texture'));
  return Array.from({ length: count }, (_, i) => {
    const o = index + i * TEXTURE_SIZE;
    const name = readString(view, o, 64) || `texture_${i}`;
    const width = view.getInt32(o + 68, true);
    const height = view.getInt32(o + 72, true);
    const data = view.getInt32(o + 76, true);
    const size = width * height;
    const ok = width > 0 && height > 0 && data > 0 && data + size + 768 <= view.byteLength;
    if (!ok) warnings.push(t('The data of texture "{0}" is outside the file.', name));
    return {
      name,
      flags: view.getInt32(o + 64, true),
      width: Math.max(1, width),
      height: Math.max(1, height),
      pixels: ok ? new Uint8Array(view.buffer, data, size) : null,
      palette: ok ? new Uint8Array(view.buffer, data + size, 768) : null
    };
  });
}

function readSkins(view: DataView, numTextures: number, warnings: string[]): number[][] {
  const numRef = view.getInt32(192, true);
  const numFamilies = view.getInt32(196, true);
  const index = view.getInt32(200, true);
  if (numRef <= 0 || numFamilies <= 0) return [];
  if (index < 0 || index + numRef * numFamilies * 2 > view.byteLength) {
    warnings.push(t('The skin table is outside the file; textures are assigned directly.'));
    return [Array.from({ length: numTextures }, (_, i) => i)];
  }
  return Array.from({ length: numFamilies }, (_, f) =>
    Array.from({ length: numRef }, (_, r) => view.getInt16(index + (f * numRef + r) * 2, true))
  );
}

function readBodyParts(view: DataView, numBones: number, warnings: string[]): BodyPart[] {
  const count = view.getInt32(204, true);
  const index = view.getInt32(208, true);
  checkTable(view, index, count, BODYPART_SIZE, t('bodypart'));
  return Array.from({ length: count }, (_, i) => {
    const o = index + i * BODYPART_SIZE;
    const name = readString(view, o, 64) || `bodypart_${i}`;
    const numModels = view.getInt32(o + 64, true);
    const modelIndex = view.getInt32(o + 72, true);
    checkTable(view, modelIndex, numModels, SUBMODEL_SIZE, t('submodel (in "{0}")', name));
    return {
      name,
      base: view.getInt32(o + 68, true),
      models: Array.from({ length: numModels }, (_, m) =>
        readSubModel(view, modelIndex + m * SUBMODEL_SIZE, numBones, warnings)
      )
    };
  });
}

function readSubModel(view: DataView, o: number, numBones: number, warnings: string[]): SubModel {
  const name = readString(view, o, 64);
  const numMeshes = view.getInt32(o + 72, true);
  const meshIndex = view.getInt32(o + 76, true);
  const numVerts = view.getInt32(o + 80, true);
  const vertInfo = view.getInt32(o + 84, true);
  const vertIndex = view.getInt32(o + 88, true);
  const numNorms = view.getInt32(o + 92, true);
  const normInfo = view.getInt32(o + 96, true);
  const normIndex = view.getInt32(o + 100, true);
  checkTable(view, meshIndex, numMeshes, MESH_SIZE, t('mesh (in "{0}")', name));
  checkTable(view, vertInfo, numVerts, 1, t('vertex bone (in "{0}")', name));
  checkTable(view, vertIndex, numVerts, 12, t('vertex (in "{0}")', name));
  checkTable(view, normInfo, numNorms, 1, t('normal bone (in "{0}")', name));
  checkTable(view, normIndex, numNorms, 12, t('normal (in "{0}")', name));

  const positions: number[] = [];
  const normals: number[] = [];
  const st: number[] = [];
  const bones: number[] = [];
  const indices: number[] = [];
  const meshes: MeshRange[] = [];
  const boneOf = (table: number, i: number) => Math.min(view.getUint8(table + i), Math.max(0, numBones - 1));

  for (let m = 0; m < numMeshes; m++) {
    const mo = meshIndex + m * MESH_SIZE;
    const firstIndex = indices.length;
    let cursor = view.getInt32(mo + 4, true);
    let damaged = false;

    // Lista de comandos: count > 0 = strip, count < 0 = fan, 0 = fin.
    // `numtris` del archivo cuenta triángulos, no comandos, así que no sirve de límite.
    for (;;) {
      if (cursor < 0 || cursor + 2 > view.byteLength) { damaged = true; break; }
      const cmd = view.getInt16(cursor, true);
      cursor += 2;
      if (cmd === 0) break;
      const n = Math.abs(cmd);
      if (cursor + n * 8 > view.byteLength) { damaged = true; break; }

      const base = positions.length / 3;
      for (let k = 0; k < n; k++, cursor += 8) {
        let v = view.getInt16(cursor, true);
        let nn = view.getInt16(cursor + 2, true);
        if (v < 0 || v >= numVerts || nn < 0 || nn >= numNorms) { damaged = true; v = 0; nn = 0; }
        if (numVerts > 0) {
          const vo = vertIndex + v * 12;
          positions.push(view.getFloat32(vo, true), view.getFloat32(vo + 4, true), view.getFloat32(vo + 8, true));
        } else positions.push(0, 0, 0);
        if (numNorms > 0) {
          const no = normIndex + nn * 12;
          normals.push(view.getFloat32(no, true), view.getFloat32(no + 4, true), view.getFloat32(no + 8, true));
        } else normals.push(0, 0, 1);
        bones.push(numVerts > 0 ? boneOf(vertInfo, v) : 0, numNorms > 0 ? boneOf(normInfo, nn) : 0);
        st.push(view.getInt16(cursor + 4, true), view.getInt16(cursor + 6, true));
      }
      for (let k = 2; k < n; k++) {
        if (cmd < 0) indices.push(base, base + k - 1, base + k);
        else if (k % 2 === 0) indices.push(base + k - 2, base + k - 1, base + k);
        else indices.push(base + k - 1, base + k - 2, base + k);
      }
    }
    if (damaged) warnings.push(t('Mesh {0} of "{1}" has out-of-range data and may look incomplete.', m, name));
    meshes.push({ skinRef: view.getInt32(mo + 8, true), firstIndex, indexCount: indices.length - firstIndex });
  }

  return {
    name,
    vertexCount: numVerts,
    normalCount: numNorms,
    triangleCount: indices.length / 3,
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    st: new Float32Array(st),
    bones: new Uint8Array(bones),
    indices: new Uint32Array(indices),
    meshes
  };
}

function readString(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = offset; i < offset + length; i++) {
    const c = view.getUint8(i);
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out;
}

function readVec3(view: DataView, o: number): Vec3 {
  return [view.getFloat32(o, true), view.getFloat32(o + 4, true), view.getFloat32(o + 8, true)];
}

function readFloats(view: DataView, o: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => view.getFloat32(o + i * 4, true));
}

function readInts(view: DataView, o: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => view.getInt32(o + i * 4, true));
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}
