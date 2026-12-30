/** Mapa UV y exportación de texturas. No depende del DOM. */
import { NF_CHROME, resolveTexture, type StudioModel, type SubModel, type Texture } from './mdl.js';

export interface UvMap {
  /** Aristas sin repetir: x1, y1, x2, y2 en téxeles. */
  edges: Float32Array;
  triangleCount: number;
  /** false si la textura solo la usan submodelos que no están elegidos. */
  visible: boolean;
}

/**
 * Aristas de las mallas que usan una textura. Busca primero en los submodelos elegidos y,
 * si ninguno la usa, en el resto.
 */
export function uvMap(model: StudioModel, texture: number, bodies: number[], skin: number): UvMap {
  const chosen: SubModel[] = [];
  const others: SubModel[] = [];
  model.bodyParts.forEach((bp, i) => bp.models.forEach((m, k) => (k === (bodies[i] ?? 0) ? chosen : others).push(m)));
  const first = collectEdges(model, chosen, texture, skin);
  if (first.triangleCount > 0) return { ...first, visible: true };
  return { ...collectEdges(model, others, texture, skin), visible: false };
}

function collectEdges(model: StudioModel, subModels: SubModel[], texture: number, skin: number) {
  const seen = new Set<string>();
  const edges: number[] = [];
  let triangleCount = 0;
  for (const m of subModels) {
    for (const mesh of m.meshes) {
      if (resolveTexture(model, skin, mesh.skinRef) !== texture) continue;
      triangleCount += mesh.indexCount / 3;
      for (let i = mesh.firstIndex; i < mesh.firstIndex + mesh.indexCount; i += 3) {
        for (let k = 0; k < 3; k++) {
          const a = m.indices[i + k] * 2;
          const b = m.indices[i + ((k + 1) % 3)] * 2;
          const pa = `${m.st[a]},${m.st[a + 1]}`;
          const pb = `${m.st[b]},${m.st[b + 1]}`;
          const key = pa < pb ? `${pa};${pb}` : `${pb};${pa}`;
          if (pa === pb || seen.has(key)) continue;
          seen.add(key);
          edges.push(m.st[a], m.st[a + 1], m.st[b], m.st[b + 1]);
        }
      }
    }
  }
  return { edges: new Float32Array(edges), triangleCount };
}

/** Las texturas chrome no tienen un mapa fijo: sus coordenadas dependen de la cámara. */
export function hasFixedUvs(t: Texture): boolean {
  return (t.flags & NF_CHROME) === 0;
}

/** BMP de 8 bits con la paleta original, el formato que usa studiomdl. */
export function encodeBmp(t: Texture): Uint8Array<ArrayBuffer> | null {
  const { width, height, pixels, palette } = t;
  if (!pixels || !palette) return null;
  const headerSize = 14 + 40 + 256 * 4;
  const stride = (width + 3) & ~3;
  const out = new Uint8Array(headerSize + stride * height);
  const view = new DataView(out.buffer);
  out[0] = 0x42;
  out[1] = 0x4d;
  view.setUint32(2, out.length, true);
  view.setUint32(10, headerSize, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 8, true);
  view.setUint32(34, stride * height, true);
  view.setUint32(46, 256, true);
  for (let i = 0; i < 256; i++) {
    out[54 + i * 4] = palette[i * 3 + 2];
    out[55 + i * 4] = palette[i * 3 + 1];
    out[56 + i * 4] = palette[i * 3];
  }
  // Las filas de un BMP van de abajo hacia arriba.
  for (let y = 0; y < height; y++) {
    out.set(pixels.subarray(y * width, (y + 1) * width), headerSize + (height - 1 - y) * stride);
  }
  return out;
}

/** Nombre de archivo seguro a partir del nombre interno, que puede traer rutas. */
export function exportName(t: Texture): string {
  const base = t.name.split(/[\\/]/).pop()!.replace(/\.(bmp|tga|png)$/i, '');
  return base.replace(/[^\w\-. ()#{}~+]/g, '_').replace(/^\.+/, '').trim() || 'texture';
}
