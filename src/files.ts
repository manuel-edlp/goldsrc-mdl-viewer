/**
 * Reúne los archivos que forman un modelo: nombre.mdl, nombreT.mdl (texturas) y
 * nombre01.mdl, nombre02.mdl… (secuencias). No depende de la API de VS Code.
 */
export interface ModelFiles {
  payload: {
    fileName: string;
    /** Texto en inglés y sus valores; se traduce al mostrarlo. */
    notes: [string, ...string[]][];
    main: ArrayBuffer;
    texture: ArrayBuffer | null;
    groups: (ArrayBuffer | null)[];
  };
  /** Nombres en minúsculas cuyos cambios obligan a recargar. */
  related: Set<string>;
}

const OFFSET_NUM_BONES = 140;
const OFFSET_NUM_SEQGROUPS = 172;
const OFFSET_NUM_TEXTURES = 180;
const HEADER_SIZE = 244;
const MAX_SEQGROUPS = 100;

export async function collectFiles(
  fileName: string,
  siblings: string[],
  read: (name: string) => PromiseLike<Uint8Array>
): Promise<ModelFiles> {
  const notes: ModelFiles['payload']['notes'] = [];
  // GoldSrc nació en Windows: orange.mdl puede venir con "oranget.mdl" o "orangeT.mdl".
  const find = (name: string) => siblings.find(s => s.toLowerCase() === name.toLowerCase());
  const tryRead = async (name: string) => {
    const real = find(name);
    if (!real) return null;
    try {
      return toArrayBuffer(await read(real));
    } catch {
      return null;
    }
  };

  let main = toArrayBuffer(await read(fileName));
  const related = new Set([fileName.toLowerCase()]);

  // Los archivos compañeros no tienen malla: se abre el modelo al que pertenecen.
  const owner = ownerName(main, fileName);
  const ownerFile = owner ? find(owner) : undefined;
  if (ownerFile) {
    const data = await tryRead(ownerFile);
    if (data) {
      notes.push(['{0} is an auxiliary file; showing its main model, {1}.', fileName, ownerFile]);
      main = data;
      fileName = ownerFile;
      related.add(ownerFile.toLowerCase());
    }
  }

  const stem = fileName.replace(/\.mdl$/i, '');
  const header = new DataView(main);
  let texture: ArrayBuffer | null = null;
  const groups: (ArrayBuffer | null)[] = [null];
  if (isStudioModel(header)) {
    if (header.getInt32(OFFSET_NUM_TEXTURES, true) === 0) {
      related.add(`${stem}t.mdl`.toLowerCase());
      texture = await tryRead(`${stem}T.mdl`);
    }
    const count = Math.min(MAX_SEQGROUPS, header.getInt32(OFFSET_NUM_SEQGROUPS, true));
    const names = Array.from({ length: Math.max(0, count - 1) }, (_, i) => `${stem}${String(i + 1).padStart(2, '0')}.mdl`);
    names.forEach(n => related.add(n.toLowerCase()));
    groups.push(...(await Promise.all(names.map(tryRead))));
  }
  return { payload: { fileName, notes, main, texture, groups }, related };
}

/**
 * Rutas donde el motor buscaría un sonido: primero la carpeta sound/ del mod que contiene
 * al modelo y después la de valve. El nombre viene del .mdl, así que se valida: solo se
 * aceptan .wav dentro de sound/.
 */
export function soundCandidates(modelPath: string, name: string): string[] {
  const parts = name.split('/');
  if (!/\.wav$/i.test(name) || parts.some(p => !/^[\w\-. ()'&+!#$]+$/.test(p) || /^\.+$/.test(p))) return [];
  const folders = modelPath.split('/').slice(0, -1);
  const models = folders.map(f => f.toLowerCase()).lastIndexOf('models');
  if (models < 1) return [];
  const mod = folders.slice(0, models);
  const valve = [...mod.slice(0, -1), 'valve'];
  return [...new Set([mod, valve].map(dir => [...dir, 'sound', ...parts].join('/')))];
}

function ownerName(data: ArrayBuffer, fileName: string): string | null {
  const view = new DataView(data);
  if (magic(view) === 'IDSQ' && /\d\d\.mdl$/i.test(fileName)) return fileName.replace(/\d\d\.mdl$/i, '.mdl');
  if (isStudioModel(view) && view.getInt32(OFFSET_NUM_BONES, true) === 0 && /t\.mdl$/i.test(fileName)) {
    return fileName.replace(/t\.mdl$/i, '.mdl');
  }
  return null;
}

function isStudioModel(view: DataView): boolean {
  return view.byteLength >= HEADER_SIZE && magic(view) === 'IDST' && view.getInt32(4, true) === 10;
}

function magic(view: DataView): string {
  return view.byteLength < 4 ? '' : String.fromCharCode(...new Uint8Array(view.buffer, 0, 4));
}

/** Copia exacta: el buffer de origen puede ser parte de uno más grande. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
