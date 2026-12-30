/** Vista 2D de una textura con su mapa UV, zoom y exportación. */
import { $, el } from './dom.js';
import { t } from './l10n.js';
import { textureToRgba, type StudioModel, type Texture } from './mdl.js';
import { encodeBmp, exportName, hasFixedUvs, uvMap, type UvMap } from './texture.js';

export interface ExportFile {
  label: string;
  extension: string;
  data: ArrayBuffer;
}

interface Selection {
  model: StudioModel;
  bodies: number[];
  skin: number;
}

const UV_COLOR = '#35e0ff';

export class TextureView {
  private index = -1;
  private image: HTMLCanvasElement | null = null;
  private uv: UvMap | null = null;
  private zoom = 1;
  private x = 0;
  private y = 0;
  private pending = 0;
  private readonly canvas = $<HTMLCanvasElement>('texCanvas');
  private readonly select = $<HTMLSelectElement>('texSelect');
  private readonly showUv = $<HTMLInputElement>('texUv');

  constructor(
    private readonly selection: () => Selection | null,
    private readonly save: (name: string, files: ExportFile[]) => void
  ) {
    $('texClose').addEventListener('click', () => this.close());
    $('texFit').addEventListener('click', () => this.fit());
    $('texExport').addEventListener('click', () => void this.exportTexture());
    $('uvExport').addEventListener('click', () => void this.exportUv());
    this.select.addEventListener('change', () => this.open(Number(this.select.value)));
    this.showUv.addEventListener('change', () => this.invalidate());
    this.canvas.addEventListener('pointerdown', e => this.canvas.setPointerCapture(e.pointerId));
    this.canvas.addEventListener('pointermove', e => {
      if (!this.canvas.hasPointerCapture(e.pointerId)) return;
      this.x += e.movementX;
      this.y += e.movementY;
      this.invalidate();
    });
    this.canvas.addEventListener('dblclick', () => this.fit());
    this.canvas.addEventListener('wheel', e => {
      e.preventDefault();
      // El téxel bajo el cursor queda fijo.
      const zoom = Math.max(0.1, Math.min(64, this.zoom * Math.exp(-e.deltaY * 0.0015)));
      this.x = e.offsetX - ((e.offsetX - this.x) * zoom) / this.zoom;
      this.y = e.offsetY - ((e.offsetY - this.y) * zoom) / this.zoom;
      this.zoom = zoom;
      this.invalidate();
    }, { passive: false });
    new ResizeObserver(() => this.invalidate()).observe(this.canvas);
  }

  get isOpen(): boolean {
    return !$('textureView').hidden;
  }

  open(index: number): void {
    const s = this.selection();
    const texture = s?.model.textures[index];
    if (!s || !texture) return this.close();
    const sameSize = this.isOpen && this.image?.width === texture.width && this.image.height === texture.height;
    this.index = index;
    this.image = textureCanvas(texture);
    this.select.replaceChildren(...s.model.textures.map((t, i) => el('option', { value: String(i) }, t.name)));
    this.select.value = String(index);
    $<HTMLButtonElement>('texExport').disabled = !texture.pixels;
    $('textureView').hidden = false;
    this.refresh();
    if (!sameSize) this.fit();
  }

  close(): void {
    $('textureView').hidden = true;
    this.image = null;
    this.uv = null;
    this.index = -1;
  }

  /** Vuelve a leer la textura abierta después de recargar el archivo. */
  reload(): void {
    if (this.isOpen) this.open(this.index);
  }

  /** Recalcula el mapa cuando cambian el submodelo o la skin. */
  refresh(): void {
    const s = this.selection();
    const texture = s?.model.textures[this.index];
    if (!this.isOpen || !s || !texture) return;
    this.uv = hasFixedUvs(texture) ? uvMap(s.model, this.index, s.bodies, s.skin) : null;
    const usable = !!this.uv && this.uv.edges.length > 0;
    this.showUv.disabled = !usable;
    $<HTMLButtonElement>('uvExport').disabled = !usable;
    $('texStatus').textContent = !this.uv
      ? t('Chrome texture: its coordinates depend on the camera, so it has no fixed UV map.')
      : !usable ? t('No mesh uses this texture with the selected skin.')
      : `${texture.width}×${texture.height} · ` + (this.uv.visible
        ? t('{0} triangles', this.uv.triangleCount)
        : t('{0} triangles in submodels that are not selected', this.uv.triangleCount));
    this.invalidate();
  }

  fit(): void {
    if (!this.image) return;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.zoom = Math.max(0.1, Math.min(w / this.image.width, h / this.image.height) * 0.92);
    this.x = (w - this.image.width * this.zoom) / 2;
    this.y = (h - this.image.height * this.zoom) / 2;
    this.invalidate();
  }

  private invalidate(): void {
    if (this.isOpen && !this.pending) {
      this.pending = requestAnimationFrame(() => {
        this.pending = 0;
        this.draw();
      });
    }
  }

  private draw(): void {
    if (!this.image) return;
    const { canvas, image, zoom, x, y } = this;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#444';
    ctx.fillRect(x, y, image.width * zoom, image.height * zoom);
    ctx.drawImage(image, x, y, image.width * zoom, image.height * zoom);
    ctx.strokeStyle = '#888';
    ctx.strokeRect(x, y, image.width * zoom, image.height * zoom);
    if (this.uv && this.showUv.checked) {
      strokeUv(ctx, this.uv, x, y, zoom, 'rgb(0 0 0 / .6)', 3);
      strokeUv(ctx, this.uv, x, y, zoom, UV_COLOR, 1);
    }
  }

  private async exportTexture(): Promise<void> {
    const texture = this.selection()?.model.textures[this.index];
    const bmp = texture && encodeBmp(texture);
    if (!texture || !bmp) return;
    const png = await toPng(textureCanvas(texture));
    this.save(exportName(texture), [
      { label: t('8-bit BMP (original palette, for studiomdl)'), extension: 'bmp', data: bmp.buffer },
      { label: 'PNG', extension: 'png', data: png }
    ]);
  }

  private async exportUv(): Promise<void> {
    const texture = this.selection()?.model.textures[this.index];
    if (!texture || !this.uv) return;
    // Al menos 1024 píxeles de lado, para que se distingan las líneas en texturas chicas.
    const scale = Math.max(1, Math.ceil(1024 / Math.max(texture.width, texture.height)));
    const canvas = document.createElement('canvas');
    canvas.width = texture.width * scale;
    canvas.height = texture.height * scale;
    strokeUv(canvas.getContext('2d')!, this.uv, 0, 0, scale, UV_COLOR, 1);
    this.save(`${exportName(texture)}_uv`, [{ label: 'PNG', extension: 'png', data: await toPng(canvas) }]);
  }
}

export function textureCanvas(t: Texture): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = t.width;
  c.height = t.height;
  const rgba = textureToRgba(t);
  if (rgba) c.getContext('2d')!.putImageData(new ImageData(rgba, t.width, t.height), 0, 0);
  return c;
}

function strokeUv(
  ctx: CanvasRenderingContext2D, uv: UvMap, x: number, y: number, zoom: number, color: string, width: number
): void {
  ctx.beginPath();
  const { edges } = uv;
  for (let i = 0; i < edges.length; i += 4) {
    ctx.moveTo(x + edges[i] * zoom, y + edges[i + 1] * zoom);
    ctx.lineTo(x + edges[i + 2] * zoom, y + edges[i + 3] * zoom);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

async function toPng(canvas: HTMLCanvasElement): Promise<ArrayBuffer> {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error(t('The image could not be generated.'));
  return blob.arrayBuffer();
}
