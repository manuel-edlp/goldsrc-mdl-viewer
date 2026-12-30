// Compara cajas, hitboxes, attachments, activities, eventos y texturas exportadas con los QC y BMP de Crowbar.
// Uso: node test/verify-qc.mjs <carpeta models> <carpeta decompiled>
import fs from 'node:fs';
import path from 'node:path';
import { loadModel } from './load.mjs';
import { activityName, flagNames, qcAttachment, qcHitbox } from '../out/webview/names.js';
import { encodeBmp } from '../out/webview/texture.js';

const [modelsDir, qcDir] = process.argv.slice(2);
if (!modelsDir || !qcDir) {
  console.error('Uso: node test/verify-qc.mjs <carpeta models> <carpeta decompiled>');
  process.exit(2);
}
const stats = { models: 0, hitboxes: 0, attachments: 0, boxes: 0, activities: 0, events: 0, textures: 0, ambiguous: 0 };
const problems = [];

/** Igual texto, con tolerancia en los números. */
function sameLine(a, b) {
  const split = s => s.match(/"[^"]*"|\S+/g);
  const x = split(a), y = split(b);
  return x.length === y.length && x.every((t, i) => t === y[i] || Math.abs(Number(t) - Number(y[i])) < 1e-4);
}
function compare(what, got, want) {
  if (got.length !== want.length) problems.push(`${what}: ${got.length} contra ${want.length}`);
  else got.forEach((g, i) => { if (!sameLine(g, want[i])) problems.push(`${what}: ${g} != ${want[i]}`); });
  return want.length;
}
function readBmp(file) {
  const b = fs.readFileSync(file);
  const data = b.readUInt32LE(10), width = b.readInt32LE(18), height = b.readInt32LE(22);
  const stride = (width * b.readUInt16LE(28) / 8 + 3) & ~3;
  const colors = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = b[data + (height - 1 - y) * stride + x];
    colors.push(b.readUInt32LE(14 + b.readUInt32LE(14) + i * 4) & 0xffffff);
  }
  return { width, height, bits: b.readUInt16LE(28), colors };
}

const loaded = [];
for (const rel of fs.readdirSync(modelsDir, { recursive: true }).filter(f => /\.mdl$/i.test(f))) {
  const base = path.basename(rel, path.extname(rel));
  const dir = path.join(qcDir, path.dirname(rel));
  const qcFile = path.join(dir, base + '.qc');
  if (!fs.existsSync(qcFile)) continue;
  loaded.push({ base, dir, model: loadModel(path.join(modelsDir, rel)), qc: fs.readFileSync(qcFile, 'latin1') });
}
const texUses = new Map();
for (const { dir, model } of loaded) for (const t of model.textures) {
  const key = path.join(dir, t.name).toLowerCase();
  texUses.set(key, (texUses.get(key) ?? 0) + 1);
}
for (const { base, dir, model, qc } of loaded) {
  stats.models++;
  const lines = qc.split(/\r?\n/).map(l => l.trim());
  const only = word => lines.filter(l => l.startsWith(word + ' '));
  stats.hitboxes += compare(`${base} $hbox`, model.hitboxes.map(h => qcHitbox(model, h)), only('$hbox'));
  stats.attachments += compare(`${base} $attachment`, model.attachments.map(a => qcAttachment(model, a)), only('$attachment'));
  const box = b => [...b.min, ...b.max].join(' ');
  stats.boxes += compare(`${base} $bbox`, ['$bbox ' + box(model.boundingBox)], only('$bbox'));
  stats.boxes += compare(`${base} $cbox`, ['$cbox ' + box(model.clippingBox)], only('$cbox'));
  if (Number(only('$flags')[0]?.split(' ')[1]) !== model.flags || (model.flags === 0) !== (flagNames(model.flags).length === 0)) {
    problems.push(`${base}: flags`);
  }
  for (const [, label, body] of qc.matchAll(/\$sequence "([^"]+)" \{([^]*?)\n\}/g)) {
    const seqs = model.sequences.filter(s => s.label === label);
    if (seqs.length !== 1) { stats.ambiguous++; continue; }
    const [seq] = seqs;
    const act = body.match(/^\s*(ACT_\S+)\s+(\S+)/m);
    if (act || seq.activity) {
      stats.activities++;
      if (!act || act[1] !== activityName(seq.activity) || Number(act[2]) !== seq.activityWeight) problems.push(`${base}/${label}: activity`);
    }
    const events = [...body.matchAll(/\{\s*event (\S+) (\S+)(?: "([^"]*)")?/g)].map(e => `${e[1]} ${e[2]} "${e[3] ?? ''}"`);
    stats.events += compare(`${base}/${label} event`, seq.events.map(e => `${e.event} ${e.frame} "${e.options}"`), events);
  }
  for (const t of model.textures) {
    const file = path.join(dir, t.name);
    if (!fs.existsSync(file)) continue;
    if (texUses.get(file.toLowerCase()) > 1) { stats.ambiguous++; continue; }
    const tmp = path.join(fs.mkdtempSync(path.join(process.env.TEMP ?? '/tmp', 'qc-')), 't.bmp');
    fs.writeFileSync(tmp, encodeBmp(t));
    const got = readBmp(tmp), want = readBmp(file);
    fs.rmSync(path.dirname(tmp), { recursive: true });
    stats.textures++;
    if (got.width !== want.width || got.height !== want.height || got.colors.some((c, i) => c !== want.colors[i])) problems.push(`${base}/${t.name}: BMP distinto`);
  }
}
console.log(stats);
console.log(`${problems.length} diferencias`);
for (const p of problems.slice(0, 30)) console.log(' -', p);
process.exitCode = problems.length ? 1 : 0;
