// 2.3.8 "Morph cut" renderer: WebGL2 fragment shader that warps the last
// frame of the previous clip (A) forward along the optical flow and the
// current frame (B) backward, then blends them:
//   out(y) = (1 − s)·A(y − s·F(y)) + s·B(y + (1 − s)·F(y))
// F = flow A → B (core/flow.ts) stored in a small RGBA8 texture and sampled
// with bilinear filtering. Works on an OffscreenCanvas in the page and in the
// export worker. create() returns null when WebGL2 is unavailable (the caller
// cross-fades instead).
import type { FlowField } from '../core/flow';

const VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = vec2((aPos.x + 1.0) * 0.5, (1.0 - aPos.y) * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
uniform sampler2D uA;
uniform sampler2D uB;
uniform sampler2D uFlow;
uniform float uS;
uniform float uRange;
uniform vec2 uFlowScale;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec4 f = texture(uFlow, vUv * uFlowScale);
  vec2 F = (f.rg - 0.5) * 2.0 * uRange;
  vec4 a = texture(uA, vUv - uS * F);
  vec4 b = texture(uB, vUv + (1.0 - uS) * F);
  outColor = vec4(mix(a.rgb, b.rgb, uS), 1.0);
}`;

/** Largest motion stored in the flow texture (fraction of the frame). */
const RANGE = 0.25;

export class MorphGL {
  readonly canvas: OffscreenCanvas;
  private gl: WebGL2RenderingContext;
  private texA: WebGLTexture;
  private texB: WebGLTexture;
  private texF: WebGLTexture;
  private uS: WebGLUniformLocation | null;
  private uScale: WebGLUniformLocation | null;
  private lost = false;

  private constructor(canvas: OffscreenCanvas, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.gl = gl;
    const prog = link(gl);
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.texA = tex(gl);
    this.texB = tex(gl);
    this.texF = tex(gl);
    gl.uniform1i(gl.getUniformLocation(prog, 'uA'), 0);
    gl.uniform1i(gl.getUniformLocation(prog, 'uB'), 1);
    gl.uniform1i(gl.getUniformLocation(prog, 'uFlow'), 2);
    gl.uniform1f(gl.getUniformLocation(prog, 'uRange'), RANGE);
    this.uS = gl.getUniformLocation(prog, 'uS');
    this.uScale = gl.getUniformLocation(prog, 'uFlowScale');
    canvas.addEventListener('webglcontextlost', () => {
      this.lost = true;
    });
  }

  static create(w: number, h: number): MorphGL | null {
    try {
      if (typeof OffscreenCanvas === 'undefined') return null;
      const c = new OffscreenCanvas(Math.max(2, w), Math.max(2, h));
      const gl = c.getContext('webgl2', { alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false }) as WebGL2RenderingContext | null;
      if (!gl) return null;
      return new MorphGL(c, gl);
    } catch {
      return null;
    }
  }

  get ok(): boolean {
    return !this.lost && !this.gl.isContextLost();
  }

  resize(w: number, h: number): void {
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = Math.max(2, w);
      this.canvas.height = Math.max(2, h);
    }
  }

  setFrameA(src: TexImageSource): void {
    upload(this.gl, this.texA, 0, src);
  }

  setFlow(f: FlowField): void {
    const gl = this.gl;
    const data = new Uint8Array(f.gw * f.gh * 4);
    const enc = (v: number) => Math.round(Math.min(1, Math.max(0, 0.5 + v / (2 * RANGE))) * 255);
    for (let g = 0; g < f.gw * f.gh; g++) {
      data[g * 4] = enc(f.dx[g] / f.w);
      data[g * 4 + 1] = enc(f.dy[g] / f.h);
      data[g * 4 + 2] = 128;
      data[g * 4 + 3] = 255;
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.texF);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, f.gw, f.gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.uniform2f(this.uScale, f.w / (f.gw * f.step), f.h / (f.gh * f.step));
  }

  /** Render the blend at position s with B = `cur`; returns the canvas to draw. */
  render(cur: TexImageSource, s: number): OffscreenCanvas {
    const gl = this.gl;
    upload(gl, this.texB, 1, cur);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texA);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.texF);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.uS, Math.min(1, Math.max(0, s)));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }
}

function tex(gl: WebGL2RenderingContext): WebGLTexture {
  const t = gl.createTexture();
  if (!t) throw new Error('WebGL: không tạo được texture');
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

function upload(gl: WebGL2RenderingContext, t: WebGLTexture, unit: number, src: TexImageSource): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
}

function link(gl: WebGL2RenderingContext): WebGLProgram {
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`WebGL shader: ${gl.getShaderInfoLog(s)}`);
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`WebGL program: ${gl.getProgramInfoLog(p)}`);
  return p;
}
