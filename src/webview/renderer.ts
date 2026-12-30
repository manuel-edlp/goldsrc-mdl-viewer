/** Renderer WebGL2: skinning en GPU e iluminación, chrome y modos de textura como los de GoldSrc. */
import {
  MAX_BONES, NF_ADDITIVE, NF_CHROME, NF_FLATSHADE, NF_FULLBRIGHT, NF_MASKED, NF_NOMIPS,
  resolveTexture, textureToRgba, type Box, type StudioModel, type SubModel, type Vec3
} from './mdl.js';

export type ShadeMode = 'textured' | 'shaded' | 'wireframe';

export interface Camera {
  yaw: number;
  pitch: number;
  distance: number;
  target: Vec3;
  /** Cámara fija en el origen mirando a +X, como los modelos v_ en el juego. */
  firstPerson: boolean;
  orthographic: boolean;
  /** Campo de visión como en el juego: grados horizontales en una pantalla 4:3. */
  fov: number;
  /** Parte del alto de la vista que ocupa la pantalla del juego (solo en primera persona). */
  frameHeight: number;
}

/** Luz del cielo, con los mismos parámetros que R_StudioLighting. */
export interface Lighting {
  /** Posición de la luz en grados: giro alrededor del modelo y altura. */
  yaw: number;
  pitch: number;
  color: Vec3;
  ambient: number;
  shade: number;
}

export interface Highlight {
  kind: 'bone' | 'hitbox' | 'attachment';
  index: number;
}

export interface ViewOptions {
  shade: ShadeMode;
  wireOverlay: boolean;
  smoothTextures: boolean;
  cullBackfaces: boolean;
  mirror: boolean;
  showBones: boolean;
  showHitboxes: boolean;
  showAttachments: boolean;
  showGrid: boolean;
  showNormals: boolean;
  showAxes: boolean;
  showEyes: boolean;
  showBoundingBox: boolean;
  showClippingBox: boolean;
  showPlayerBox: boolean;
}

export interface Bounds extends Box {
  center: Vec3;
  radius: number;
}

export interface Scene {
  camera: Camera;
  options: ViewOptions;
  /** Submodelo elegido en cada bodypart. */
  bodies: number[];
  skin: number;
  bounds: Bounds;
  lighting: Lighting;
  background: Vec3;
  highlight: Highlight | null;
}

const BONES_GLSL = `
layout(std140) uniform Bones { vec4 uBones[${MAX_BONES * 3}]; };
vec3 rotate(uint bone, vec3 v) {
  int b = int(bone) * 3;
  return vec3(dot(uBones[b].xyz, v), dot(uBones[b + 1].xyz, v), dot(uBones[b + 2].xyz, v));
}
vec3 origin(uint bone) {
  int b = int(bone) * 3;
  return vec3(uBones[b].w, uBones[b + 1].w, uBones[b + 2].w);
}`;

const MODEL_VS = `#version 300 es
${BONES_GLSL}
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aSt;
layout(location=3) in uvec2 aBone;
uniform mat4 uViewProj;
uniform vec2 uTexScale;
uniform vec3 uEye;
uniform vec3 uRight;
uniform bool uChrome;
uniform bool uFlat;
uniform bool uFullbright;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform float uAmbient;
uniform float uShade;
uniform int uHighlightBone;
out vec2 vUv;
out vec3 vLight;
out float vHighlight;

const float LAMBERT = 1.5;

void main() {
  vec3 world = rotate(aBone.x, aPos) + origin(aBone.x);
  vec3 normal = rotate(aBone.y, aNormal);
  gl_Position = uViewProj * vec4(world, 1.0);

  // R_StudioLighting
  float illum = uAmbient;
  if (uFlat) {
    illum += uShade * 0.8;
  } else {
    float c = (min(dot(normal, uLightDir), 1.0) + (LAMBERT - 1.0)) / LAMBERT;
    illum += uShade - max(c, 0.0) * uShade;
  }
  vLight = uFullbright ? vec3(1.0) : uLightColor * clamp(illum, 0.0, 255.0) / 255.0;
  vHighlight = int(aBone.x) == uHighlightBone ? 1.0 : 0.0;

  // R_StudioChrome
  vec2 st = aSt;
  if (uChrome) {
    vec3 dir = normalize(origin(aBone.y) - uEye);
    vec3 up = normalize(cross(dir, uRight));
    vec3 right = normalize(cross(dir, up));
    st = (vec2(dot(normal, right), dot(normal, up)) + 1.0) * 32.0;
  }
  vUv = st * uTexScale;
}`;

const MODEL_FS = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform bool uUseTex;
uniform bool uMasked;
uniform vec4 uColor;
in vec2 vUv;
in vec3 vLight;
in float vHighlight;
out vec4 fragColor;
void main() {
  // uColor.a = 0 dibuja un color plano, sin luz (líneas).
  if (uColor.a == 0.0) { fragColor = vec4(uColor.rgb, 1.0); return; }
  vec3 color = uColor.rgb;
  if (uUseTex) {
    vec4 tex = texture(uTex, vUv);
    if (uMasked && tex.a < 0.5) discard;
    color = tex.rgb;
  }
  fragColor = vec4(mix(color * vLight, vec3(1.0, 0.5, 0.1), vHighlight * 0.6), 1.0);
}`;

/** Una línea por normal: cada instancia es un vértice del modelo y gl_VertexID, sus dos extremos. */
const NORMAL_VS = `#version 300 es
${BONES_GLSL}
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=3) in uvec2 aBone;
uniform mat4 uViewProj;
uniform float uLength;
out vec3 vColor;
void main() {
  vec3 world = rotate(aBone.x, aPos) + origin(aBone.x);
  world += rotate(aBone.y, aNormal) * uLength * float(gl_VertexID);
  gl_Position = uViewProj * vec4(world, 1.0);
  vColor = gl_VertexID == 0 ? vec3(0.15, 0.5, 0.2) : vec3(0.5, 1.0, 0.55);
}`;

const LINE_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aColor;
uniform mat4 uViewProj;
out vec3 vColor;
void main() { gl_Position = uViewProj * vec4(aPos, 1.0); gl_PointSize = 7.0; vColor = aColor; }`;

const LINE_FS = `#version 300 es
precision mediump float;
uniform float uAlpha;
in vec3 vColor;
out vec4 fragColor;
void main() { fragColor = vec4(vColor, uAlpha); }`;

interface GpuSubModel {
  vao: WebGLVertexArrayObject;
  wireVao: WebGLVertexArrayObject | null;
  normalVao: WebGLVertexArrayObject | null;
  buffers: WebGLBuffer[];
  source: SubModel;
}

type Uniforms = Record<string, WebGLUniformLocation | null>;

export class Renderer {
  private readonly modelProgram: WebGLProgram;
  private readonly lineProgram: WebGLProgram;
  private readonly normalProgram: WebGLProgram;
  private readonly modelUniforms: Uniforms;
  private readonly lineUniforms: Uniforms;
  private readonly normalUniforms: Uniforms;
  private readonly boneBuffer: WebGLBuffer;
  private readonly lineBuffer: WebGLBuffer;
  private readonly lineVao: WebGLVertexArrayObject;
  private model: StudioModel | null = null;
  private subModels: GpuSubModel[][] = [];
  private textures: (WebGLTexture | null)[] = [];
  private smooth: boolean | null = null;

  static create(canvas: HTMLCanvasElement): Renderer | null {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
    return gl ? new Renderer(canvas, gl) : null;
  }

  private constructor(private readonly canvas: HTMLCanvasElement, private readonly gl: WebGL2RenderingContext) {
    this.modelProgram = this.link(MODEL_VS, MODEL_FS);
    this.lineProgram = this.link(LINE_VS, LINE_FS);
    this.normalProgram = this.link(NORMAL_VS, LINE_FS);
    this.modelUniforms = this.uniforms(this.modelProgram, [
      'uViewProj', 'uTexScale', 'uEye', 'uRight', 'uChrome', 'uFlat', 'uFullbright', 'uUseTex', 'uMasked', 'uColor',
      'uLightDir', 'uLightColor', 'uAmbient', 'uShade', 'uHighlightBone'
    ]);
    this.lineUniforms = this.uniforms(this.lineProgram, ['uViewProj', 'uAlpha']);
    this.normalUniforms = this.uniforms(this.normalProgram, ['uViewProj', 'uAlpha', 'uLength']);

    this.boneBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.boneBuffer);
    gl.bufferData(gl.UNIFORM_BUFFER, MAX_BONES * 48, gl.DYNAMIC_DRAW);
    for (const program of [this.modelProgram, this.normalProgram]) {
      gl.uniformBlockBinding(program, gl.getUniformBlockIndex(program, 'Bones'), 0);
    }
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.boneBuffer);

    this.lineBuffer = gl.createBuffer()!;
    this.lineVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    // GoldSrc dibuja visibles las caras en sentido horario.
    gl.cullFace(gl.BACK);
  }

  setModel(model: StudioModel): void {
    this.release();
    this.model = model;
    this.subModels = model.bodyParts.map(bp => bp.models.map(m => this.upload(m)));
    this.textures = model.textures.map(t => {
      const rgba = textureToRgba(t);
      if (!rgba) return null;
      const { gl } = this;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, t.width, t.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      if (this.usesMips(t.flags)) gl.generateMipmap(gl.TEXTURE_2D);
      return tex;
    });
    this.smooth = null;
  }

  render(scene: Scene, bones: Float32Array): void {
    const { gl, canvas, model } = this;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.depthMask(true);
    gl.clearColor(...scene.background, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!model) return;

    const { options, lighting } = scene;
    if (this.smooth !== options.smoothTextures) this.applyFilter(options.smoothTextures);

    const view = cameraMatrix(scene.camera, width / height, options.mirror);
    gl.useProgram(this.modelProgram);
    const u = this.modelUniforms;
    gl.uniformMatrix4fv(u.uViewProj, false, view.viewProj);
    gl.uniform3fv(u.uEye, view.eye);
    gl.uniform3fv(u.uRight, view.right);
    gl.uniform3fv(u.uLightDir, lightDirection(lighting));
    gl.uniform3fv(u.uLightColor, lighting.color);
    gl.uniform1f(u.uAmbient, lighting.ambient);
    gl.uniform1f(u.uShade, lighting.shade);
    gl.uniform1i(u.uHighlightBone, scene.highlight?.kind === 'bone' ? scene.highlight.index : -1);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.boneBuffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, bones);

    const visible = this.subModels
      .map((models, i) => models[scene.bodies[i] ?? 0])
      .filter((m): m is GpuSubModel => !!m && m.source.indices.length > 0);

    if (options.shade !== 'wireframe') {
      if (options.cullBackfaces) gl.enable(gl.CULL_FACE);
      gl.frontFace(options.mirror ? gl.CCW : gl.CW);
      // Las superficies aditivas van al final, sobre todo lo opaco.
      this.drawMeshes(visible, scene, false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      this.drawMeshes(visible, scene, true);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
    }
    if (options.shade === 'wireframe' || options.wireOverlay) {
      gl.uniform4f(u.uColor, 0.45, 0.78, 1, 0);
      for (const m of visible) {
        m.wireVao ??= this.uploadWire(m);
        gl.bindVertexArray(m.wireVao);
        gl.drawElements(gl.LINES, m.source.indices.length * 2, gl.UNSIGNED_INT, 0);
      }
    }
    if (options.showNormals) this.drawNormals(visible, scene, view.viewProj);
    this.drawOverlays(scene, bones, view.viewProj);
    gl.bindVertexArray(null);
  }

  private drawMeshes(visible: GpuSubModel[], scene: Scene, additivePass: boolean): void {
    const { gl } = this;
    const model = this.model!;
    const u = this.modelUniforms;
    const textured = scene.options.shade === 'textured';
    for (const m of visible) {
      gl.bindVertexArray(m.vao);
      for (const mesh of m.source.meshes) {
        if (mesh.indexCount === 0) continue;
        const index = resolveTexture(model, scene.skin, mesh.skinRef);
        const info = index >= 0 ? model.textures[index] : null;
        const flags = info?.flags ?? 0;
        if ((textured && (flags & NF_ADDITIVE) !== 0) !== additivePass) continue;
        const tex = textured && index >= 0 ? this.textures[index] : null;
        gl.uniform1i(u.uUseTex, tex ? 1 : 0);
        gl.uniform4f(u.uColor, 0.75, 0.77, 0.8, 1);
        gl.uniform1i(u.uChrome, flags & NF_CHROME ? 1 : 0);
        gl.uniform1i(u.uMasked, flags & NF_MASKED ? 1 : 0);
        gl.uniform1i(u.uFlat, textured && flags & NF_FLATSHADE ? 1 : 0);
        gl.uniform1i(u.uFullbright, textured && flags & NF_FULLBRIGHT ? 1 : 0);
        gl.uniform2f(u.uTexScale, 1 / (info?.width ?? 1), 1 / (info?.height ?? 1));
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.drawElements(gl.TRIANGLES, mesh.indexCount, gl.UNSIGNED_INT, mesh.firstIndex * 4);
      }
    }
  }

  private drawNormals(visible: GpuSubModel[], scene: Scene, viewProj: Float32Array): void {
    const { gl } = this;
    gl.useProgram(this.normalProgram);
    gl.uniformMatrix4fv(this.normalUniforms.uViewProj, false, viewProj);
    gl.uniform1f(this.normalUniforms.uAlpha, 1);
    gl.uniform1f(this.normalUniforms.uLength, scene.bounds.radius * 0.04);
    for (const m of visible) {
      m.normalVao ??= this.createNormalVao(m);
      gl.bindVertexArray(m.normalVao);
      gl.drawArraysInstanced(gl.LINES, 0, 2, m.source.positions.length / 3);
    }
  }

  private drawOverlays(scene: Scene, m: Float32Array, viewProj: Float32Array): void {
    const { gl } = this;
    const model = this.model!;
    const { options, highlight, bounds } = scene;
    /** Líneas que respetan la profundidad, líneas y puntos siempre visibles, y caras translúcidas. */
    const lines: number[] = [];
    const onTop: number[] = [];
    const points: number[] = [];
    const faces: number[] = [];
    const zero: Vec3 = [0, 0, 0];
    const world = (p: Vec3) => p;
    const inBone = (bone: number) => (p: Vec3) => transform(m, bone, p);
    const line = (out: number[], a: Vec3, b: Vec3, color: Vec3) => { out.push(...a, ...color, ...b, ...color); };
    const cross = (out: number[], place: (p: Vec3) => Vec3, at: Vec3, size: number) => {
      for (let k = 0; k < 3; k++) {
        const end: Vec3 = [...at];
        end[k] += size;
        line(out, place(at), place(end), AXIS_COLORS[k]);
      }
    };

    if (options.showGrid) {
      const size = 256, step = 16, z = bounds.min[2];
      for (let i = -size; i <= size; i += step) {
        const c: Vec3 = i === 0 ? [0.55, 0.58, 0.65] : [0.32, 0.35, 0.4];
        line(lines, [i, -size, z], [i, size, z], c);
        line(lines, [-size, i, z], [size, i, z], c);
      }
    }
    if (options.showBoundingBox) boxLines(lines, model.boundingBox, world, OVERLAY_COLORS.boundingBox);
    if (options.showClippingBox) boxLines(lines, model.clippingBox, world, OVERLAY_COLORS.clippingBox);
    if (options.showPlayerBox) boxLines(lines, PLAYER_BOX, world, OVERLAY_COLORS.playerBox);
    if (options.showHitboxes) {
      for (const h of model.hitboxes) boxLines(lines, h, inBone(h.bone), HITGROUP_COLORS[h.group] ?? HITGROUP_COLORS[0]);
    }
    if (options.showBones) {
      model.bones.forEach((b, i) => {
        const p = transform(m, i, zero);
        if (b.parent >= 0) line(onTop, transform(m, b.parent, zero), p, [1, 0.75, 0.2]);
        points.push(...p, 0.3, 0.7, 1);
      });
    }
    if (options.showAttachments) {
      for (const a of model.attachments) {
        const p = transform(m, a.bone, a.origin);
        line(onTop, transform(m, a.bone, zero), p, [1, 0.3, 0.3]);
        points.push(...p, 0.3, 1, 0.3);
      }
    }
    if (options.showAxes) cross(onTop, world, zero, bounds.radius * 0.6);
    if (options.showEyes) {
      cross(onTop, world, model.eyePosition, bounds.radius * 0.12);
      points.push(...model.eyePosition, ...OVERLAY_COLORS.eyes);
    }

    if (highlight?.kind === 'bone' && model.bones[highlight.index]) {
      const { parent } = model.bones[highlight.index];
      const p = transform(m, highlight.index, zero);
      if (parent >= 0) line(onTop, transform(m, parent, zero), p, OVERLAY_COLORS.highlight);
      cross(onTop, inBone(highlight.index), zero, bounds.radius * 0.15);
      points.push(...p, ...OVERLAY_COLORS.highlight);
    } else if (highlight?.kind === 'hitbox') {
      const h = model.hitboxes[highlight.index];
      if (h) {
        boxLines(onTop, h, inBone(h.bone), OVERLAY_COLORS.highlight);
        boxFaces(faces, h, inBone(h.bone), OVERLAY_COLORS.highlight);
      }
    } else if (highlight?.kind === 'attachment') {
      const a = model.attachments[highlight.index];
      if (a) {
        cross(onTop, inBone(a.bone), a.origin, bounds.radius * 0.15);
        points.push(...transform(m, a.bone, a.origin), ...OVERLAY_COLORS.highlight);
      }
    }
    if (!lines.length && !onTop.length && !points.length) return;

    gl.useProgram(this.lineProgram);
    gl.uniformMatrix4fv(this.lineUniforms.uViewProj, false, viewProj);
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
    const draw = (data: number[], mode: number, alpha = 1) => {
      if (!data.length) return;
      gl.uniform1f(this.lineUniforms.uAlpha, alpha);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STREAM_DRAW);
      gl.drawArrays(mode, 0, data.length / 6);
    };
    draw(lines, gl.LINES);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    draw(faces, gl.TRIANGLES, 0.18);
    gl.disable(gl.BLEND);
    draw(onTop, gl.LINES);
    draw(points, gl.POINTS);
    gl.enable(gl.DEPTH_TEST);
  }

  private upload(source: SubModel): GpuSubModel {
    const { gl } = this;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer()!;
    const ibo = gl.createBuffer()!;
    this.bindVertexData(vbo, source, true);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, source.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, wireVao: null, normalVao: null, buffers: [vbo, ibo], source };
  }

  /** Los índices de aristas solo se generan cuando se pide el wireframe. */
  private uploadWire(m: GpuSubModel): WebGLVertexArrayObject {
    const { gl } = this;
    const src = m.source.indices;
    const edges = new Uint32Array(src.length * 2);
    for (let i = 0, o = 0; i < src.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        edges[o++] = src[i + k];
        edges[o++] = src[i + ((k + 1) % 3)];
      }
    }
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    this.bindVertexData(m.buffers[0], m.source, false);
    const ibo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, edges, gl.STATIC_DRAW);
    m.buffers.push(ibo);
    return vao;
  }

  private createNormalVao(m: GpuSubModel): WebGLVertexArrayObject {
    const { gl } = this;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    this.bindVertexData(m.buffers[0], m.source, false);
    for (let i = 0; i < 4; i++) gl.vertexAttribDivisor(i, 1);
    return vao;
  }

  private bindVertexData(vbo: WebGLBuffer, src: SubModel, fill: boolean): void {
    const { gl } = this;
    const stOffset = src.positions.byteLength + src.normals.byteLength;
    const boneOffset = stOffset + src.st.byteLength;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    if (fill) {
      gl.bufferData(gl.ARRAY_BUFFER, boneOffset + src.bones.byteLength, gl.STATIC_DRAW);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, src.positions);
      gl.bufferSubData(gl.ARRAY_BUFFER, src.positions.byteLength, src.normals);
      gl.bufferSubData(gl.ARRAY_BUFFER, stOffset, src.st);
      gl.bufferSubData(gl.ARRAY_BUFFER, boneOffset, src.bones);
    }
    for (let i = 0; i < 4; i++) gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, src.positions.byteLength);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, stOffset);
    gl.vertexAttribIPointer(3, 2, gl.UNSIGNED_BYTE, 0, boneOffset);
  }

  /** Con mipmaps, el recorte por alfa de las texturas MASKED las haría desaparecer de lejos. */
  private usesMips(flags: number): boolean {
    return (flags & (NF_NOMIPS | NF_MASKED)) === 0;
  }

  private applyFilter(smooth: boolean): void {
    const { gl } = this;
    this.textures.forEach((tex, i) => {
      if (!tex) return;
      const mips = this.usesMips(this.model!.textures[i].flags);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, smooth ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER,
        smooth ? (mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR) : gl.NEAREST);
    });
    this.smooth = smooth;
  }

  private release(): void {
    const { gl } = this;
    for (const m of this.subModels.flat()) {
      gl.deleteVertexArray(m.vao);
      gl.deleteVertexArray(m.wireVao);
      gl.deleteVertexArray(m.normalVao);
      m.buffers.forEach(b => gl.deleteBuffer(b));
    }
    this.textures.forEach(t => gl.deleteTexture(t));
    this.subModels = [];
    this.textures = [];
  }

  private link(vs: string, fs: string): WebGLProgram {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error('Shader compilation failed: ' + gl.getShaderInfoLog(shader));
      }
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error('Shader linking failed: ' + gl.getProgramInfoLog(program));
    }
    return program;
  }

  private uniforms(program: WebGLProgram, names: string[]): Uniforms {
    return Object.fromEntries(names.map(n => [n, this.gl.getUniformLocation(program, n)]));
  }
}

/** Colores por hitgroup: genérico, cabeza, pecho, estómago, brazos y piernas. */
const HITGROUP_COLORS: Vec3[] = [
  [0.8, 0.8, 0.8], [1, 0.3, 0.3], [0.35, 1, 0.35], [1, 1, 0.35],
  [0.4, 0.55, 1], [1, 0.4, 1], [0.35, 1, 1], [1, 0.65, 0.3]
];

export const OVERLAY_COLORS = {
  highlight: [1, 0.5, 0.1], boundingBox: [1, 0.85, 0.3], clippingBox: [0.8, 0.5, 1],
  playerBox: [0.4, 0.9, 1], eyes: [1, 1, 1]
} satisfies Record<string, Vec3>;

/** X rojo, Y verde, Z azul. */
const AXIS_COLORS: Vec3[] = [[1, 0.3, 0.3], [0.35, 1, 0.35], [0.4, 0.6, 1]];

/** Volumen de colisión de un jugador de pie, centrado en su origen. */
const PLAYER_BOX: Box = { min: [-16, -16, -36], max: [16, 16, 36] };

function boxCorner(box: Box, i: number): Vec3 {
  return [(i & 1 ? box.max : box.min)[0], (i & 2 ? box.max : box.min)[1], (i & 4 ? box.max : box.min)[2]];
}

function boxLines(out: number[], box: Box, place: (p: Vec3) => Vec3, color: Vec3): void {
  for (let i = 0; i < 8; i++) {
    for (const bit of [1, 2, 4]) {
      if (!(i & bit)) out.push(...place(boxCorner(box, i)), ...color, ...place(boxCorner(box, i | bit)), ...color);
    }
  }
}

function boxFaces(out: number[], box: Box, place: (p: Vec3) => Vec3, color: Vec3): void {
  for (const [u, v, w] of [[1, 2, 4], [2, 4, 1], [4, 1, 2]]) {
    for (const base of [0, w]) {
      for (const i of [0, u, u | v, 0, u | v, v]) out.push(...place(boxCorner(box, base | i)), ...color);
    }
  }
}

/** Sentido en que viaja la luz, a partir de su posición en grados. */
function lightDirection(l: Lighting): Vec3 {
  const yaw = (l.yaw * Math.PI) / 180;
  const pitch = (l.pitch * Math.PI) / 180;
  return [-Math.cos(pitch) * Math.cos(yaw), -Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch)];
}

/** Caja que ocupan los submodelos visibles en la pose actual. */
export function computeBounds(model: StudioModel, bodies: number[], bones: Float32Array): Bounds {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const grow = (p: Vec3) => {
    for (let k = 0; k < 3; k++) {
      if (p[k] < min[k]) min[k] = p[k];
      if (p[k] > max[k]) max[k] = p[k];
    }
  };
  model.bodyParts.forEach((bp, i) => {
    const m = bp.models[bodies[i] ?? 0];
    if (!m) return;
    for (let v = 0; v < m.positions.length / 3; v++) {
      grow(transform(bones, m.bones[v * 2], m.positions.subarray(v * 3, v * 3 + 3)));
    }
  });
  if (!Number.isFinite(min[0] + max[0] + min[1] + max[1] + min[2] + max[2])) {
    for (let k = 0; k < 3; k++) { min[k] = -32; max[k] = 32; }
  }
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.max(1, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
  return { min, max, center, radius };
}

/** Campo de visión vertical, en radianes, de un valor horizontal en 4:3. */
export function verticalFov(fov: number): number {
  return 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * 0.75);
}

export function cameraAxes(c: Camera): { forward: Vec3; right: Vec3; up: Vec3 } {
  const yaw = c.firstPerson ? Math.PI : c.yaw;
  const pitch = c.firstPerson ? 0 : c.pitch;
  const forward: Vec3 = [-Math.cos(pitch) * Math.cos(yaw), -Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch)];
  const right: Vec3 = [-Math.sin(yaw), Math.cos(yaw), 0];
  const up: Vec3 = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0]
  ];
  return { forward, right, up };
}

function cameraMatrix(c: Camera, aspect: number, mirror: boolean) {
  const { forward: f, right: r, up: u } = cameraAxes(c);
  const eye: Vec3 = c.firstPerson
    ? [0, 0, 0]
    : [c.target[0] - f[0] * c.distance, c.target[1] - f[1] * c.distance, c.target[2] - f[2] * c.distance];
  const dot = (v: Vec3) => v[0] * eye[0] + v[1] * eye[1] + v[2] * eye[2];
  const half = Math.tan(verticalFov(c.fov) / 2);
  const ortho = c.orthographic && !c.firstPerson;
  const viewProj = new Float32Array(16);
  // Profundidad d a lo largo de `forward`: z = zs * d + zo, w = ws * d + wo.
  let fy: number, zs: number, zo: number, ws: number, wo: number;
  if (ortho) {
    // Mismo tamaño que en perspectiva a la distancia del objetivo, y sin recortar lo que queda detrás.
    const range = Math.max(8192, c.distance * 10);
    fy = 1 / (half * c.distance);
    zs = 1 / range;
    zo = -c.distance / range;
    ws = 0;
    wo = 1;
  } else {
    const near = c.firstPerson ? 1 : Math.max(0.05, c.distance / 200);
    const far = c.firstPerson ? 8192 : c.distance * 20 + 2048;
    fy = (c.firstPerson ? c.frameHeight : 1) / half;
    zs = (far + near) / (far - near);
    zo = (-2 * far * near) / (far - near);
    ws = 1;
    wo = 0;
  }
  const fx = (fy / aspect) * (mirror ? -1 : 1);
  for (let k = 0; k < 3; k++) {
    viewProj[k * 4] = fx * r[k];
    viewProj[k * 4 + 1] = fy * u[k];
    viewProj[k * 4 + 2] = zs * f[k];
    viewProj[k * 4 + 3] = ws * f[k];
  }
  viewProj[12] = -fx * dot(r);
  viewProj[13] = -fy * dot(u);
  viewProj[14] = -zs * dot(f) + zo;
  viewProj[15] = -ws * dot(f) + wo;
  // Los reflejos chrome dependen del ojo. En ortográfica los rayos son paralelos: equivale a un ojo muy lejano.
  const chromeEye = ortho ? (eye.map((v, k) => v - f[k] * 1e5) as Vec3) : eye;
  return { viewProj, eye: chromeEye, right: r };
}

function transform(m: Float32Array, bone: number, p: ArrayLike<number>): Vec3 {
  const b = bone * 12;
  return [
    m[b] * p[0] + m[b + 1] * p[1] + m[b + 2] * p[2] + m[b + 3],
    m[b + 4] * p[0] + m[b + 5] * p[1] + m[b + 6] * p[2] + m[b + 7],
    m[b + 8] * p[0] + m[b + 9] * p[1] + m[b + 10] * p[2] + m[b + 11]
  ];
}
