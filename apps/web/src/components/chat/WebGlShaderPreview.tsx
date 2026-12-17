import { useGT } from "gt-react";
import { AlertTriangleIcon, PauseIcon, PlayIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "../ui/button";

function isWebGl300Source(source: string): boolean {
  return /^\s*#version\s+300\s+es\b/m.test(source);
}

function isShadertoySource(source: string): boolean {
  return /\bvoid\s+mainImage\s*\(/.test(source) && !/\bvoid\s+main\s*\(/.test(source);
}

function isUnityShaderSource(source: string): boolean {
  return (
    /\b(?:CGPROGRAM|HLSLPROGRAM)\b/.test(source) ||
    (/^\s*Shader\s+"[^"]+"/m.test(source) && /\bSubShader\b/.test(source)) ||
    /\bSV_Target\b/.test(source)
  );
}

function parseUnityPropertiesDefaults(source: string): string {
  const propsMatch = /\bProperties\s*\{([\s\S]*?)\n\s*\}/.exec(source);
  if (!propsMatch) return "";
  const lines: Array<string> = [];
  const body = propsMatch[1]!;
  // Float / Range: _Name ("Label", Float) = 1.0
  for (const m of body.matchAll(
    /^\s*(_\w+)\s*\([^)]*,\s*(?:Float|Range\s*\([^)]*\)|Int)\s*\)\s*=\s*([-+]?\d*\.?\d+)/gm,
  )) {
    const val = m[2]!.includes(".") ? m[2]! : `${m[2]!}.0`;
    lines.push(`const float ${m[1]!} = ${val};`);
  }
  // Color / Vector: _Color ("Label", Color) = (1, 0.5, 0, 1)
  for (const m of body.matchAll(
    /^\s*(_\w+)\s*\([^)]*,\s*(?:Color|Vector)\s*\)\s*=\s*\(\s*([^)]+)\s*\)/gm,
  )) {
    const parts = m[2]!
      .split(",")
      .map((s) => s.trim())
      .slice(0, 4)
      .map((n) => (n.includes(".") ? n : `${n}.0`));
    if (parts.length === 4) {
      lines.push(`const vec4 ${m[1]!} = vec4(${parts.join(", ")});`);
    }
  }
  return lines.join("\n");
}

function translateHlslBodyToGlsl(code: string): string {
  return (
    code
      // Strip preprocessor lines, includes, and semantics
      .replace(/^\s*#(?:pragma|include)[^\n]*$/gm, "")
      .replace(/\s*:\s*SV_[A-Za-z0-9_]+/g, "")
      .replace(/\s*:\s*(?:TEXCOORD\d*|COLOR\d*|NORMAL|POSITION|TANGENT)/g, "")
      // Strip CBUFFER macros
      .replace(/\bCBUFFER_START\s*\([^)]*\)/g, "")
      .replace(/\bCBUFFER_END\b/g, "")
      .replace(/\b(?:SAMPLER|TEXTURE2D)\s*\([^)]*\)\s*;/g, "")
      // Types
      .replace(/\b(?:half|fixed|float)4\b/g, "vec4")
      .replace(/\b(?:half|fixed|float)3\b/g, "vec3")
      .replace(/\b(?:half|fixed|float)2\b/g, "vec2")
      .replace(/\b(?:half|fixed)4x4\b|\bfloat4x4\b/g, "mat4")
      .replace(/\b(?:half|fixed)3x3\b|\bfloat3x3\b/g, "mat3")
      .replace(/\b(?:half|fixed)2x2\b|\bfloat2x2\b/g, "mat2")
      .replace(/\b(?:half|fixed)\b/g, "float")
      // Intrinsics
      .replace(/\blerp\s*\(/g, "mix(")
      .replace(/\bfrac\s*\(/g, "fract(")
      .replace(/\batan2\s*\(/g, "atan(")
      .replace(/\bddx\s*\(/g, "dFdx(")
      .replace(/\bddy\s*\(/g, "dFdy(")
      .replace(/\bsaturate\s*\(([^()]+)\)/g, "clamp($1, 0.0, 1.0)")
      .replace(/\bmul\s*\(([^,()]+),([^()]+)\)/g, "($1 * $2)")
      .replace(/\btex2D\s*\(\s*[^,()]+\s*,\s*([^()]+)\)/g, "_melonSampleFallback($1)")
      .replace(
        /\bSAMPLE_TEXTURE2D\s*\(\s*[^,()]+\s*,\s*[^,()]+\s*,\s*([^()]+)\)/g,
        "_melonSampleFallback($1)",
      )
      // Float suffixes like 1.0f / 0.5h
      .replace(/(\d+\.\d*|\.\d+|\d+)[fh]\b/g, "$1")
  );
}

function buildUnityFragmentSource(rawSource: string): { source: string; webgl2: boolean } {
  const propDefaults = parseUnityPropertiesDefaults(rawSource);
  const blockMatch = /\b(?:CGPROGRAM|HLSLPROGRAM)\b([\s\S]*?)\b(?:ENDCG|ENDHLSL)\b/.exec(rawSource);
  const rawProgram = blockMatch ? blockMatch[1]! : rawSource;
  const fragNameMatch = /#pragma\s+fragment\s+(\w+)/.exec(rawProgram);
  const fragName = fragNameMatch?.[1] ?? "frag";

  // Remove vertex function definition if present so vertex-only Unity macros don't fail fragment compile
  const vertNameMatch = /#pragma\s+vertex\s+(\w+)/.exec(rawProgram);
  const vertName = vertNameMatch?.[1] ?? "vert";

  let glsl = translateHlslBodyToGlsl(rawProgram);
  // Drop simple appdata / vert function blocks if they reference UnityObjectToClipPos
  glsl = glsl.replace(
    new RegExp(String.raw`\b\w+\s+${vertName}\s*\([^)]*\)\s*\{[\s\S]*?\n\}`, "g"),
    "",
  );

  // Detect input struct parameter on frag(v2f i) and provide v_uv in main()
  const fragSigRe = new RegExp(String.raw`\bvec4\s+${fragName}\s*\(\s*(\w+)\s+(\w+)\s*\)\s*\{`);
  const sigMatch = fragSigRe.exec(glsl);
  let mainCall = `${fragName}();`;
  if (sigMatch) {
    const structType = sigMatch[1]!;
    const paramName = sigMatch[2]!;
    const hasStruct = new RegExp(String.raw`\bstruct\s+${structType}\b`).test(glsl);
    const structDecl = hasStruct
      ? ""
      : `struct ${structType} { vec2 uv; vec4 vertex; vec4 pos; vec4 positionCS; };`;
    mainCall = `${structType} _in;
  _in.uv = v_uv;
  _in.vertex = vec4(v_uv, 0.0, 1.0);
  _in.pos = vec4(v_uv, 0.0, 1.0);
  _in.positionCS = vec4(v_uv, 0.0, 1.0);
  _melon_fragColor = ${fragName}(_in);`;
    glsl = `${structDecl}\n${glsl}`;
    void paramName;
  } else {
    mainCall = `_melon_fragColor = ${fragName}();`;
  }

  return {
    webgl2: true,
    source: `#version 300 es
precision highp float;
uniform float u_time;
uniform vec2 u_resolution;
uniform vec2 u_mouse;
in vec2 v_uv;
out vec4 _melon_fragColor;
#define _Time vec4(u_time / 20.0, u_time, u_time * 2.0, u_time * 3.0)
#define _SinTime vec4(sin(u_time / 8.0), sin(u_time / 4.0), sin(u_time / 2.0), sin(u_time))
#define _CosTime vec4(cos(u_time / 8.0), cos(u_time / 4.0), cos(u_time / 2.0), cos(u_time))
#define _ScreenParams vec4(u_resolution.x, u_resolution.y, 1.0 + 1.0 / max(u_resolution.x, 1.0), 1.0 + 1.0 / max(u_resolution.y, 1.0))
#define UNITY_PI 3.14159265359
#define UNITY_TWO_PI 6.28318530718
vec4 _melonSampleFallback(vec2 uv) {
  vec2 c = floor(uv * 8.0);
  float checker = mod(c.x + c.y, 2.0);
  return mix(vec4(0.18, 0.24, 0.26, 1.0), vec4(uv.x, uv.y, 0.55, 1.0), 0.75 + 0.15 * checker);
}
${propDefaults}
${glsl}
void main() {
  ${mainCall}
}
`,
  };
}

function buildFragmentSource(rawSource: string): { source: string; webgl2: boolean } {
  const trimmed = rawSource.trim();
  if (isUnityShaderSource(trimmed)) {
    return buildUnityFragmentSource(trimmed);
  }
  const webgl2 = isWebGl300Source(trimmed);
  if (isShadertoySource(trimmed)) {
    const body = trimmed.replace(/^\s*#version\s+300\s+es\s*/m, "");
    return {
      webgl2: true,
      source: `#version 300 es
precision highp float;
uniform float iTime;
uniform float u_time;
uniform vec3 iResolution;
uniform vec2 u_resolution;
uniform vec4 iMouse;
uniform vec2 u_mouse;
in vec2 v_uv;
out vec4 _melon_fragColor;
${body}
void main() {
  mainImage(_melon_fragColor, gl_FragCoord.xy);
}
`,
    };
  }
  return { source: trimmed, webgl2 };
}

function buildVertexSource(webgl2: boolean): string {
  if (webgl2) {
    return `#version 300 es
in vec2 a_position;
out vec2 v_uv;
out vec2 vUv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  vUv = v_uv;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;
  }
  return `attribute vec2 a_position;
varying vec2 v_uv;
varying vec2 vUv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  vUv = v_uv;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;
}

export function looksLikeWebGlFragmentShader(language: string, code: string): boolean {
  if (isUnityShaderSource(code)) {
    return /\b(?:frag|fragment)\b/.test(code);
  }
  const normalizedLang = language.trim().toLowerCase();
  if (/^(?:glsl|frag|fs|shader|webgl|hlsl)$/.test(normalizedLang)) {
    return /\bvoid\s+main(?:Image)?\s*\(/.test(code);
  }
  return (
    /\bvoid\s+mainImage\s*\(/.test(code) ||
    (/\bvoid\s+main\s*\(/.test(code) &&
      (/\bgl_FragColor\b/.test(code) ||
        /\bprecision\s+(?:lowp|mediump|highp)\s+float\b/.test(code) ||
        /^\s*#version\s+300\s+es\b/m.test(code)))
  );
}

function mountWebGlShaderCanvas(input: {
  canvas: HTMLCanvasElement;
  source: string;
  playing: boolean;
  mouseRef: { current: { x: number; y: number; down: boolean } };
  messages: {
    unavailable: string;
    createShaderFailed: string;
    createProgramFailed: string;
  };
  onError: (error: string | null) => void;
}): () => void {
  const { canvas, source, playing, mouseRef, messages, onError } = input;
  const { source: fragSource, webgl2 } = buildFragmentSource(source);
  const gl = webgl2
    ? canvas.getContext("webgl2", { antialias: true, alpha: false })
    : (canvas.getContext("webgl", { antialias: true, alpha: false }) ??
      canvas.getContext("webgl2", { antialias: true, alpha: false }));

  if (!gl) {
    onError(messages.unavailable);
    return () => {};
  }

  const useGl2 =
    typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
  const vertSource = buildVertexSource(webgl2 && useGl2);

  const compileShader = (type: number, shaderSource: string) => {
    const shader = gl.createShader(type);
    if (!shader) return { shader: null, error: messages.createShaderFailed };
    gl.shaderSource(shader, shaderSource);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? "Shader compilation failed.";
      gl.deleteShader(shader);
      return { shader: null, error: log };
    }
    return { shader, error: null };
  };

  const vertResult = compileShader(gl.VERTEX_SHADER, vertSource);
  if (!vertResult.shader) {
    onError(vertResult.error);
    return () => {};
  }
  const fragResult = compileShader(gl.FRAGMENT_SHADER, fragSource);
  if (!fragResult.shader) {
    gl.deleteShader(vertResult.shader);
    onError(fragResult.error);
    return () => {};
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vertResult.shader);
    gl.deleteShader(fragResult.shader);
    onError(messages.createProgramFailed);
    return () => {};
  }
  gl.attachShader(program, vertResult.shader);
  gl.attachShader(program, fragResult.shader);
  gl.linkProgram(program);
  gl.deleteShader(vertResult.shader);
  gl.deleteShader(fragResult.shader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? "Program link failed.";
    gl.deleteProgram(program);
    onError(log);
    return () => {};
  }

  onError(null);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );

  const positionLocation = gl.getAttribLocation(program, "a_position");
  const uTimeLoc = gl.getUniformLocation(program, "u_time");
  const iTimeLoc = gl.getUniformLocation(program, "iTime");
  const uResolutionLoc = gl.getUniformLocation(program, "u_resolution");
  const iResolutionLoc = gl.getUniformLocation(program, "iResolution");
  const uMouseLoc = gl.getUniformLocation(program, "u_mouse");
  const iMouseLoc = gl.getUniformLocation(program, "iMouse");

  let rafId = 0;
  const startMs = performance.now();

  const drawFrame = (nowMs: number) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    gl.viewport(0, 0, width, height);
    gl["useProgram"](program);

    if (positionLocation >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(positionLocation);
      gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);
    }

    const elapsedSec = (nowMs - startMs) / 1000;
    if (uTimeLoc) gl.uniform1f(uTimeLoc, elapsedSec);
    if (iTimeLoc) gl.uniform1f(iTimeLoc, elapsedSec);
    if (uResolutionLoc) gl.uniform2f(uResolutionLoc, width, height);
    if (iResolutionLoc) gl.uniform3f(iResolutionLoc, width, height, 1);
    if (uMouseLoc) gl.uniform2f(uMouseLoc, mouseRef.current.x, mouseRef.current.y);
    if (iMouseLoc) {
      gl.uniform4f(
        iMouseLoc,
        mouseRef.current.x * width,
        mouseRef.current.y * height,
        mouseRef.current.down ? 1 : 0,
        0,
      );
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };

  drawFrame(performance.now());

  if (playing) {
    const tick = (nowMs: number) => {
      drawFrame(nowMs);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
  }

  return () => {
    if (rafId !== 0) window.cancelAnimationFrame(rafId);
    if (buffer) gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
  };
}

export function WebGlShaderPreview({ source }: { readonly source: string }) {
  const gt = useGT();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mouseRef = useRef<{ x: number; y: number; down: boolean }>({ x: 0, y: 0, down: false });
  const [playing, setPlaying] = useState(true);
  const [compileError, setCompileError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    return mountWebGlShaderCanvas({
      canvas,
      source,
      playing,
      mouseRef,
      messages: {
        unavailable: gt`WebGL is unavailable in this renderer.`,
        createShaderFailed: gt`Unable to create shader.`,
        createProgramFailed: gt`Unable to create WebGL program.`,
      },
      onError: setCompileError,
    });
  }, [gt, playing, source]);

  if (compileError) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive-foreground">
        <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
        <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap font-mono text-2xs">
          {compileError}
        </pre>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-lg border border-border/70 bg-black">
      <canvas
        ref={canvasRef}
        className="block h-56 w-full cursor-crosshair"
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          mouseRef.current.x = (event.clientX - rect.left) / rect.width;
          mouseRef.current.y = 1 - (event.clientY - rect.top) / rect.height;
        }}
        onPointerDown={() => {
          mouseRef.current.down = true;
        }}
        onPointerUp={() => {
          mouseRef.current.down = false;
        }}
      />
      <div className="pointer-events-auto absolute right-2 bottom-2 flex items-center gap-1">
        <Button
          type="button"
          variant="glass"
          size="icon-xs"
          aria-label={playing ? gt`Pause shader` : gt`Play shader`}
          onClick={() => setPlaying((value) => !value)}
        >
          {playing ? <PauseIcon className="size-3" /> : <PlayIcon className="size-3" />}
        </Button>
      </div>
    </div>
  );
}
