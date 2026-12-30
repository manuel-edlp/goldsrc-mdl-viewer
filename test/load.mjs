// Carga un .mdl desde disco junto con su T.mdl y sus grupos NN.mdl.
import fs from 'node:fs';
import path from 'node:path';
import { parseMdl } from '../out/webview/mdl.js';

const toArrayBuffer = file => {
  const b = fs.readFileSync(file);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

export function loadFiles(file) {
  const dir = path.dirname(file);
  const base = path.basename(file, path.extname(file)).toLowerCase();
  const names = fs.readdirSync(dir);
  const find = name => {
    const hit = names.find(n => n.toLowerCase() === name);
    return hit ? toArrayBuffer(path.join(dir, hit)) : null;
  };
  const main = toArrayBuffer(file);
  const groups = [null];
  for (let g = 1; g < 32; g++) groups.push(find(base + String(g).padStart(2, '0') + '.mdl'));
  return { main, texture: find(base + 't.mdl'), groups };
}

export const loadModel = file => parseMdl(loadFiles(file));
