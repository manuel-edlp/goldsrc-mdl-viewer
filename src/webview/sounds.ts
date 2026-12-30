/** Sonidos de los eventos. Los archivos los busca la extensión en la carpeta sound del juego. */
import type { SequenceEvent } from './mdl.js';

/** Ruta relativa a sound/ si el evento reproduce un .wav, o null. */
export function eventSound(e: SequenceEvent): string | null {
  // Un prefijo como "*" indica al motor cómo cargar el sonido; no es parte del nombre.
  const name = e.options.trim().replace(/^[*?!#@<>^)]+/, '').replace(/\\/g, '/');
  return /\.wav$/i.test(name) ? name : null;
}

export type SoundState = 'loading' | 'ready' | 'missing';

export class SoundPlayer {
  private context: AudioContext | null = null;
  private readonly buffers = new Map<string, AudioBuffer | null>();
  private readonly waiting = new Set<string>();

  constructor(private readonly request: (name: string) => void, private readonly onChange: () => void) {}

  get enabled(): boolean {
    return this.context !== null;
  }

  /** Debe llamarse desde un clic: el navegador no deja iniciar audio de otra forma. */
  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    if (on) {
      this.retryMissing();
      this.context = new AudioContext();
    } else {
      void this.context?.close();
      this.context = null;
    }
  }

  state(name: string): SoundState {
    const buffer = this.buffers.get(name);
    return buffer ? 'ready' : buffer === null ? 'missing' : 'loading';
  }

  /** Olvida los que no se encontraron, por si el archivo se agregó después. */
  retryMissing(): void {
    for (const [name, buffer] of this.buffers) {
      if (!buffer) this.buffers.delete(name);
    }
  }

  load(names: string[]): void {
    if (!this.enabled) return;
    for (const name of names) {
      if (this.buffers.has(name) || this.waiting.has(name)) continue;
      this.waiting.add(name);
      this.request(name);
    }
  }

  async receive(name: string, data: ArrayBuffer | null): Promise<void> {
    let buffer: AudioBuffer | null = null;
    if (data && this.context) {
      try {
        buffer = await this.context.decodeAudioData(data);
      } catch {
        // Formato de WAV que el navegador no admite: se informa como no disponible.
      }
    }
    this.waiting.delete(name);
    // Si se apagó el audio mientras cargaba, se vuelve a pedir al encenderlo.
    if (this.context) this.buffers.set(name, buffer);
    this.onChange();
  }

  play(name: string): void {
    const buffer = this.buffers.get(name);
    if (!this.context || !buffer) return;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    source.start();
  }
}
