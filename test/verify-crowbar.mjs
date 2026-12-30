// Compara el parser y las animaciones con los SMD generados por Crowbar.
// Uso: node test/verify-crowbar.mjs <carpeta models> <carpeta decompiled>
// Reparte los modelos entre varios hilos. Crowbar vuelca todo en la misma carpeta, así que los
// SMD cuyo nombre comparten varios modelos quedan pisados: se cuentan aparte como ambiguos.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import { loadModel } from './load.mjs';
import { Animator } from '../out/webview/anim.js';

const SHARDS = 4;
const [modelsDir, smdDir] = isMainThread ? process.argv.slice(2) : workerData.args;
if (!modelsDir || !smdDir) {
  console.error('Uso: node test/verify-crowbar.mjs <carpeta models> <carpeta decompiled>');
  process.exit(2);
}
async function main() {
  const results = await Promise.all(Array.from({ length: SHARDS }, (_, shard) => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { shard, args: [modelsDir, smdDir] } });
    w.on('message', resolve);
    w.on('error', reject);
  })));
  const stats = {}, maxErr = {};
  for (const r of results) {
    for (const k in r.stats) stats[k] = (stats[k] ?? 0) + r.stats[k];
    for (const k in r.maxErr) maxErr[k] = Math.max(maxErr[k] ?? 0, r.maxErr[k]);
  }
  const problems = results.flatMap(r => r.problems);
  console.log(stats, 'error máximo:', maxErr);
  console.log(`${problems.length} diferencias`);
  for (const p of problems.slice(0, 40)) console.log(' -', p);
  process.exitCode = problems.length ? 1 : 0;
}

function parseSmd(file) {
  const lines = fs.readFileSync(file, 'latin1').split(/\r?\n/);
  const frames = [];
  const tris = [];
  let section = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line === 'skeleton' || line === 'triangles' || line === 'nodes') { section = line; continue; }
    if (line === 'end') { section = ''; continue; }
    if (section === 'skeleton') {
      if (line.startsWith('time')) frames.push([]);
      else { const v = line.split(/\s+/).map(Number); frames.at(-1)[v[0]] = v.slice(1); }
    } else if (section === 'triangles') {
      tris.push({ texture: line, verts: [1, 2, 3].map(k => lines[i + k].trim().split(/\s+/).map(Number)) });
      i += 3;
    }
  }
  return { frames, tris };
}

function eulerMatrix([px, py, pz, rx, ry, rz]) {
  const [sx, cx, sy, cy, sz, cz] = [Math.sin(rx), Math.cos(rx), Math.sin(ry), Math.cos(ry), Math.sin(rz), Math.cos(rz)];
  return [cy * cz, sx * sy * cz - cx * sz, cx * sy * cz + sx * sz, px,
    cy * sz, sx * sy * sz + cx * cz, cx * sy * sz - sx * cz, py, -sy, sx * cy, cx * cy, pz];
}
const mul = (a, b) => a.map((_, i) => {
  const r = Math.floor(i / 4) * 4, c = i % 4;
  return a[r] * b[c] + a[r + 1] * b[4 + c] + a[r + 2] * b[8 + c] + (c === 3 ? a[r + 3] : 0);
});
const world = (m, frame) => {
  const out = [];
  m.bones.forEach((b, i) => { const l = eulerMatrix(frame[i]); out[i] = b.parent < 0 ? l : mul(out[b.parent], l); });
  return out;
};

function verify(shard) {
const stats = { ambiguous: 0, models: 0, sequences: 0, blends: 0, frames: 0, meshes: 0, vertices: 0 };
const problems = [];
const maxErr = { anim: 0, animRot: 0, vertex: 0, uv: 0 };

const studioUses = new Map();
for (const qc of fs.readdirSync(smdDir).filter(f => /\.qc$/i.test(f))) {
  for (const [, name] of fs.readFileSync(path.join(smdDir, qc), 'latin1').matchAll(/studio "([^"]+)"/g)) {
    const key = name.toLowerCase();
    studioUses.set(key, (studioUses.get(key) ?? 0) + 1);
  }
}
const files = fs.readdirSync(modelsDir, { recursive: true }).filter(f => /\.mdl$/i.test(f)).map(f => path.join(modelsDir, f))
  .filter((_, i) => i % SHARDS === shard);
for (const file of files) {
  const base = path.basename(file, path.extname(file));
  const rel = path.dirname(path.relative(modelsDir, file));
  const dir = [path.join(smdDir, rel), smdDir].find(d => fs.existsSync(path.join(d, base + '_anims')));
  if (!dir) continue;
  let model;
  try { model = loadModel(file); } catch (e) { problems.push(`${base}: ${e.message}`); continue; }
  const animator = new Animator(model);
  stats.models++;

  const input = { frame: 0, blend: [0, 0], controllers: model.controllers.map(() => 0), gaitSequence: -1, gaitFrame: 0 };
  model.sequences.forEach((seq, si) => {
    if (model.sequences.filter(q => q.label.toLowerCase() === seq.label.toLowerCase()).length > 1) { stats.ambiguous++; return; }
    let checked = false;
    for (let blend = 0; blend < seq.numBlends; blend++) {
    const suffix = seq.numBlends > 1 ? `_blend${String(blend + 1).padStart(2, '0')}` : '';
    const smd = path.join(dir, base + '_anims', seq.label + suffix + '.smd');
    if (!fs.existsSync(smd)) continue;
    const weights = seq.numBlends === 9 ? [(blend % 3) / 2, Math.floor(blend / 3) / 2] : [blend & 1, blend >> 1];
    const ref = parseSmd(smd);
    if (ref.frames.length !== seq.numFrames || ref.frames[0].length !== model.bones.length) {
      problems.push(`${base}/${seq.label}: SMD con ${ref.frames.length} frames / ${ref.frames[0].length} huesos, MDL ${seq.numFrames} / ${model.bones.length}`);
      continue;
    }
    checked = true;
    stats.blends++;
    let worst = 0, worstRot = 0;
    // Crowbar gira la raíz 90° en Z y reinyecta el desplazamiento lineal: se compara relativo a la raíz.
    for (let f = 0; f < seq.numFrames; f++) {
      const got = animator.evaluate({ ...input, blend: weights, sequence: si, frame: f });
      const want = world(model, ref.frames[f]);
      stats.frames++;
      model.bones.forEach((b, i) => {
        if (b.parent < 0) return;
        let root = i; while (model.bones[root].parent >= 0) root = model.bones[root].parent;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
          let g = 0, w = 0;
          for (let k = 0; k < 3; k++) {
            const gr = got[root * 12 + k * 4 + r], wr = want[root][k * 4 + r];
            g += gr * (got[i * 12 + k * 4 + c] - (c === 3 ? got[root * 12 + k * 4 + 3] : 0));
            w += wr * (want[i][k * 4 + c] - (c === 3 ? want[root][k * 4 + 3] : 0));
          }
          if (c === 3) worst = Math.max(worst, Math.abs(g - w)); else worstRot = Math.max(worstRot, Math.abs(g - w));
        }
      });
    }
    maxErr.anim = Math.max(maxErr.anim, worst);
    maxErr.animRot = Math.max(maxErr.animRot, worstRot);
    if (worst > 0.05 || worstRot > 0.01) problems.push(`${base}/${seq.label}${suffix}: error pos ${worst.toFixed(4)} rot ${worstRot.toFixed(4)}`);
    }
    if (checked) stats.sequences++;
  });

  const bind = Float32Array.from(animator.evaluate({ ...input, sequence: -1 }));
  for (const bp of model.bodyParts) for (const sm of bp.models) {
    const smdFile = path.join(dir, path.basename(sm.name.replace(/\\/g, '/')) + '.smd');
    if (!sm.triangleCount || !fs.existsSync(smdFile)) continue;
    const studioName = path.basename(sm.name.replace(/\\/g, '/')).toLowerCase();
    if ([...studioUses].reduce((n, [k, c]) => n + (path.basename(k.replace(/\\/g, '/')) === studioName ? c : 0), 0) > 1) { stats.ambiguous++; continue; }
    const ref = parseSmd(smdFile);
    if (ref.tris.length !== sm.triangleCount) { problems.push(`${base}/${sm.name}: ${sm.triangleCount} triángulos, SMD ${ref.tris.length}`); continue; }
    let t = 0, bad = 0;
    for (const mesh of sm.meshes) {
      const tex = model.textures[model.skins[0]?.[mesh.skinRef] ?? mesh.skinRef];
      for (let k = 0; k < mesh.indexCount; k += 3, t++) {
        const want = ref.tris[t];
        if (tex && want.texture.toLowerCase() !== tex.name.toLowerCase()) bad++;
        const got = [0, 1, 2].map(j => {
          const v = sm.indices[mesh.firstIndex + k + j], b = sm.bones[v * 2] * 12;
          const p = [0, 1, 2].map(r => bind[b + r * 4] * sm.positions[v * 3] + bind[b + r * 4 + 1] * sm.positions[v * 3 + 1] + bind[b + r * 4 + 2] * sm.positions[v * 3 + 2] + bind[b + r * 4 + 3]);
          return [...p, sm.st[v * 2], sm.st[v * 2 + 1]];
        });
        // Los triángulos deben coincidir como conjunto de vértices (el orden de inicio puede variar).
        let best = Infinity, bestUv = 0;
        for (const perm of [[0, 1, 2], [1, 2, 0], [2, 0, 1], [0, 2, 1], [2, 1, 0], [1, 0, 2]]) {
          let e = 0, uv = 0;
          perm.forEach((g, w) => {
            for (let c = 0; c < 3; c++) e = Math.max(e, Math.abs(got[g][c] - want.verts[w][1 + c]));
            if (tex && !(tex.flags & 2)) {
              uv = Math.max(uv, Math.abs(got[g][3] / (tex.width - 1) - want.verts[w][7]), Math.abs(1 - got[g][4] / (tex.height - 1) - want.verts[w][8]));
            }
          });
          if (e < best) { best = e; bestUv = uv; }
        }
        maxErr.vertex = Math.max(maxErr.vertex, best);
        maxErr.uv = Math.max(maxErr.uv, bestUv);
        if (best > 0.05 || bestUv > 0.02) bad++;
      }
    }
    stats.meshes++;
    stats.vertices += ref.tris.length * 3;
    if (bad) problems.push(`${base}/${sm.name}: ${bad} triángulos difieren`);
  }
}
return { stats, maxErr, problems };
}

if (isMainThread) await main();
else parentPort.postMessage(verify(workerData.shard));
