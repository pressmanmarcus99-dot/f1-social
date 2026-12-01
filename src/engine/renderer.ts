import type { Mat4, V3 } from './mat4';
import { mat4Multiply } from './mat4';
import type { MeshData } from './mesh';

export interface GpuMesh {
  readonly vao: WebGLVertexArrayObject;
  readonly count: number;
}

export interface DrawOptions {
  /** Ignore lighting and fog; use vertex colour directly. */
  unlit?: boolean;
  /** Constant opacity (enables blending and disables depth writes when < 1). */
  alpha?: number;
  /** Pull towards the camera slightly so coplanar decals do not z-fight. */
  decal?: boolean;
  doubleSided?: boolean;
  /** Specular strength (0 = matte). */
  spec?: number;
  /** Draw as background: no depth test or depth write. */
  background?: boolean;
}

export interface Environment {
  /** Unit vector pointing toward the sun. */
  sunDir: V3;
  sunColor: V3;
  skyAmbient: V3;
  groundAmbient: V3;
  /** Horizon/fog colour in sRGB. */
  fogColor: V3;
  fogDensity: number;
}

const VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=2) in vec3 aCol;
uniform mat4 uViewProj;
uniform mat4 uModel;
out vec3 vWorld;
out vec3 vNor;
out vec3 vCol;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz;
  vNor = mat3(uModel) * aNor;
  vCol = aCol;
  gl_Position = uViewProj * w;
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNor;
in vec3 vCol;
uniform vec3 uLightDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmbient;
uniform vec3 uGroundAmbient;
uniform vec3 uCamPos;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uUnlit;
uniform float uAlpha;
uniform float uSpec;
out vec4 outColor;
void main() {
  vec3 albedo = pow(vCol, vec3(2.2));
  vec3 col;
  if (uUnlit > 0.5) {
    col = albedo;
  } else {
    vec3 n = normalize(vNor);
    if (!gl_FrontFacing) n = -n;
    float ndl = max(dot(n, uLightDir), 0.0);
    vec3 amb = mix(uGroundAmbient, uSkyAmbient, n.z * 0.5 + 0.5);
    vec3 v = normalize(uCamPos - vWorld);
    vec3 h = normalize(uLightDir + v);
    float spec = pow(max(dot(n, h), 0.0), 56.0) * uSpec * step(0.001, ndl);
    col = albedo * (amb + uSunColor * ndl) + uSunColor * spec;
    float d = length(uCamPos - vWorld);
    float f = 1.0 - exp(-(d * uFogDensity) * (d * uFogDensity));
    col = mix(col, pow(uFogColor, vec3(2.2)), f);
  }
  outColor = vec4(pow(col, vec3(1.0 / 2.2)), uAlpha);
}`;

const UNIFORMS = [
  'uViewProj',
  'uModel',
  'uLightDir',
  'uSunColor',
  'uSkyAmbient',
  'uGroundAmbient',
  'uCamPos',
  'uFogColor',
  'uFogDensity',
  'uUnlit',
  'uAlpha',
  'uSpec',
] as const;
type UniformName = (typeof UNIFORMS)[number];

/** Minimal forward renderer: one lit/fogged vertex-colour shader. */
export class Renderer {
  readonly gl: WebGL2RenderingContext;
  readonly env: Environment = {
    sunDir: normalize([-0.42, -0.55, 0.72]),
    sunColor: [1.15, 1.05, 0.9],
    skyAmbient: [0.38, 0.48, 0.68],
    groundAmbient: [0.2, 0.17, 0.13],
    fogColor: [0.74, 0.85, 0.95],
    fogDensity: 0.0007,
  };
  drawCalls = 0;
  private readonly program: WebGLProgram;
  private readonly u = {} as Record<UniformName, WebGLUniformLocation | null>;
  private viewProj: Mat4 = new Float32Array(16);
  private resolutionScale = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2 is not available in this browser.');
    this.gl = gl;
    this.program = this.link(VS, FS);
    for (const name of UNIFORMS) this.u[name] = gl.getUniformLocation(this.program, name);
    gl.useProgram(this.program);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
  }

  private compile(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error('Shader compile error: ' + gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  private link(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const p = gl.createProgram()!;
    gl.attachShader(p, this.compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, this.compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Program link error: ' + gl.getProgramInfoLog(p));
    return p;
  }

  createMesh(data: MeshData): GpuMesh {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, data.vertices, gl.STATIC_DRAW);
    const stride = 9 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
    const ib = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: data.indices.length };
  }

  /** Match the drawing buffer to the canvas' CSS size. Returns true when it changed. */
  resize(scale = this.resolutionScale): boolean {
    this.resolutionScale = scale;
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * scale;
    const w = Math.max(2, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(2, Math.floor(this.canvas.clientHeight * dpr));
    if (w === this.canvas.width && h === this.canvas.height) return false;
    this.canvas.width = w;
    this.canvas.height = h;
    return true;
  }

  get aspect(): number {
    return this.canvas.width / this.canvas.height;
  }

  beginFrame(view: Mat4, proj: Mat4, camPos: V3): void {
    const gl = this.gl;
    const e = this.env;
    this.viewProj = mat4Multiply(proj, view);
    this.drawCalls = 0;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.depthMask(true);
    gl.clearColor(e.fogColor[0], e.fogColor[1], e.fogColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(this.u.uViewProj, false, this.viewProj);
    gl.uniform3fv(this.u.uLightDir, e.sunDir);
    gl.uniform3fv(this.u.uSunColor, e.sunColor);
    gl.uniform3fv(this.u.uSkyAmbient, e.skyAmbient);
    gl.uniform3fv(this.u.uGroundAmbient, e.groundAmbient);
    gl.uniform3fv(this.u.uFogColor, e.fogColor);
    gl.uniform1f(this.u.uFogDensity, e.fogDensity);
    gl.uniform3f(this.u.uCamPos, camPos[0], camPos[1], camPos[2]);
  }

  draw(mesh: GpuMesh, model: Mat4, opts: DrawOptions = {}): void {
    const gl = this.gl;
    const alpha = opts.alpha ?? 1;
    gl.uniformMatrix4fv(this.u.uModel, false, model);
    gl.uniform1f(this.u.uUnlit, opts.unlit || opts.background ? 1 : 0);
    gl.uniform1f(this.u.uAlpha, alpha);
    gl.uniform1f(this.u.uSpec, opts.spec ?? 0);

    if (opts.doubleSided || opts.background) gl.disable(gl.CULL_FACE);
    else gl.enable(gl.CULL_FACE);
    if (opts.background) gl.disable(gl.DEPTH_TEST);
    else gl.enable(gl.DEPTH_TEST);
    if (opts.decal) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-2, -2);
    } else {
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    if (alpha < 1) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
    } else {
      gl.disable(gl.BLEND);
      gl.depthMask(!opts.background);
    }
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
    this.drawCalls++;
  }
}

function normalize(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}
