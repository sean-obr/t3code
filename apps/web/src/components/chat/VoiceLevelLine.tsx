import { useEffect, useRef } from "react";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import { cn } from "~/lib/utils";

const BAR_WIDTH = 2;
const BAR_PITCH = 5;
const MIN_BAR_HEIGHT = 2;
const LEVEL_GAIN = 2.5;
const LEVEL_CURVE = 0.75;
// Fractions of the row over which bars fade in from the oldest end and out at the newest.
const OLD_EDGE_FADE = 0.28;
const NEW_EDGE_FADE = 0.06;
// The symmetric row: one bar per 4px, and a fixed height under reduced motion.
const SYMMETRIC_BAR_PITCH = 4;
const SYMMETRIC_STILL_HEIGHT = 7;

const VOICE_VERTEX_SHADER = `
attribute vec2 a_pos;
attribute float a_alpha;
uniform vec2 u_viewport;
varying float v_alpha;
void main() {
  vec2 ndc = (a_pos / u_viewport) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  v_alpha = a_alpha;
}
`;

const VOICE_FRAGMENT_SHADER = `
precision mediump float;
uniform vec3 u_color;
varying float v_alpha;
void main() {
  gl_FragColor = vec4(u_color * v_alpha, v_alpha);
}
`;

function parseCssColorRgb(css: string): readonly [number, number, number] {
  const match = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(css.trim());
  if (!match) return [0, 0, 0];
  return [Number(match[1]) / 255, Number(match[2]) / 255, Number(match[3]) / 255];
}

function createVoiceGl(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: true,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) return null;

  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };
  const vs = compile(gl.VERTEX_SHADER, VOICE_VERTEX_SHADER);
  const fs = compile(gl.FRAGMENT_SHADER, VOICE_FRAGMENT_SHADER);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(program);
    return null;
  }
  const posLoc = gl.getAttribLocation(program, "a_pos");
  const alphaLoc = gl.getAttribLocation(program, "a_alpha");
  const viewportLoc = gl.getUniformLocation(program, "u_viewport");
  const colorLoc = gl.getUniformLocation(program, "u_color");

  return {
    draw(
      width: number,
      height: number,
      rgb: readonly [number, number, number],
      bars: ReadonlyArray<{ x: number; y: number; w: number; h: number; alpha: number }>,
    ) {
      if (gl.isContextLost()) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (bars.length === 0) return;

      const vertices = new Float32Array(bars.length * 6 * 3);
      for (let i = 0; i < bars.length; i += 1) {
        const bar = bars[i]!;
        const x0 = bar.x;
        const y0 = bar.y;
        const x1 = x0 + bar.w;
        const y1 = y0 + bar.h;
        const a = bar.alpha;
        const base = i * 18;
        vertices[base] = x0;
        vertices[base + 1] = y0;
        vertices[base + 2] = a;
        vertices[base + 3] = x1;
        vertices[base + 4] = y0;
        vertices[base + 5] = a;
        vertices[base + 6] = x0;
        vertices[base + 7] = y1;
        vertices[base + 8] = a;
        vertices[base + 9] = x1;
        vertices[base + 10] = y0;
        vertices[base + 11] = a;
        vertices[base + 12] = x1;
        vertices[base + 13] = y1;
        vertices[base + 14] = a;
        vertices[base + 15] = x0;
        vertices[base + 16] = y1;
        vertices[base + 17] = a;
      }

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(program);
      gl.uniform2f(viewportLoc, width, height);
      gl.uniform3f(colorLoc, rgb[0], rgb[1], rgb[2]);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STREAM_DRAW);
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 12, 0);
      gl.enableVertexAttribArray(alphaLoc);
      gl.vertexAttribPointer(alphaLoc, 1, gl.FLOAT, false, 12, 8);
      gl.drawArrays(gl.TRIANGLES, 0, bars.length * 6);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}

/**
 * One row of thin bars that scrolls the microphone level across its full width, in the
 * text color it inherits. It draws `history` (newest last) when it mounts and each time
 * `subscribe` notifies, outside React and never on a timer; the history lives with the recording,
 * so a remounted row shows the same bars.
 */
export function VoiceLevelLine(props: {
  /** Notifies whenever `history`, which is mutated in place, gains a level. Absent, the bars hold still. */
  subscribe?: ((listener: () => void) => () => void) | undefined;
  history: Float32Array;
  /**
   * Bars dissolve toward both ends, the older end more slowly, so a full-width row has no hard
   * edge. `symmetric` instead tapers the bars' height toward both ends, as a capsule does.
   */
  fadeEdges?: boolean | "symmetric";
  className?: string;
}) {
  const { subscribe, history, fadeEdges = false } = props;
  const symmetric = fadeEdges === "symmetric";
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- draws each microphone level on the canvas as it arrives, without a React render
  useEffect(() => {
    const canvas = canvasRef.current;
    const view = canvas?.ownerDocument.defaultView;
    if (!canvas || !view) return;
    const glRenderer = createVoiceGl(canvas);
    const context = glRenderer ? null : canvas.getContext("2d");
    if (!glRenderer && !context) return;

    const draw = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const scale = view.devicePixelRatio || 1;
      if (
        canvas.width !== Math.round(width * scale) ||
        canvas.height !== Math.round(height * scale)
      ) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
      }
      const cssColor = view.getComputedStyle(canvas).color;
      const bars = symmetric
        ? // An odd count puts one bar on the center line.
          2 * Math.floor(width / (2 * SYMMETRIC_BAR_PITCH)) + 1
        : Math.max(1, Math.floor((width + BAR_PITCH - BAR_WIDTH) / BAR_PITCH));
      // Ordinary speech sits low on the meter's scale, so the gain and curve lift it to fill the row.
      const lift = (level: number) => Math.min(1, Math.max(0, level) * LEVEL_GAIN) ** LEVEL_CURVE;
      const current = lift(history[history.length - 1] ?? 0);
      // Hairlines on a high density screen read thinner, so the bars widen a touch there.
      const symmetricBarWidth = scale < 2 ? BAR_WIDTH : 2.15;

      const rects: Array<{ x: number; y: number; w: number; h: number; alpha: number }> = [];
      for (let bar = 0; bar < bars; bar++) {
        // Reduced motion holds every bar still and lets only its opacity follow the voice.
        const level = prefersReducedMotion ? 0.4 : lift(history[history.length - bars + bar] ?? 0);
        const position = bars > 1 ? bar / (bars - 1) : 1;
        if (symmetric) {
          // 0 at either end, 1 at the center: the bars shorten toward the capsule's rounded ends.
          const center = Math.max(0, 1 - Math.abs(2 * position - 1));
          const barHeight = prefersReducedMotion
            ? SYMMETRIC_STILL_HEIGHT
            : MIN_BAR_HEIGHT + (height - 3) * level * (0.33 + 0.67 * Math.sqrt(center));
          const alpha = 0.28 + 0.72 * (prefersReducedMotion ? current : level);
          const x = Math.round(position * (width - symmetricBarWidth) * scale) / scale;
          rects.push({ x, y: (height - barHeight) / 2, w: symmetricBarWidth, h: barHeight, alpha });
          continue;
        }
        const barHeight = Math.max(MIN_BAR_HEIGHT, level * height);
        const edge = fadeEdges
          ? Math.min(1, position / OLD_EDGE_FADE, (1 - position) / NEW_EDGE_FADE)
          : 1;
        const voice = prefersReducedMotion ? 0.3 + current * 0.6 : 0.4 + level * 0.6;
        rects.push({
          x: bar * BAR_PITCH,
          y: (height - barHeight) / 2,
          w: BAR_WIDTH,
          h: barHeight,
          alpha: voice * edge,
        });
      }

      if (glRenderer) {
        glRenderer.draw(width, height, parseCssColorRgb(cssColor), rects);
        return;
      }
      if (!context) return;
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, width, height);
      context.fillStyle = cssColor;
      for (const rect of rects) {
        context.globalAlpha = rect.alpha;
        context.beginPath();
        context.roundRect(rect.x, rect.y, rect.w, rect.h, rect.w / 2);
        context.fill();
      }
    };
    draw();
    const unsubscribe = subscribe?.(draw);
    return () => {
      unsubscribe?.();
      glRenderer?.dispose();
    };
  }, [prefersReducedMotion, history, subscribe, fadeEdges, symmetric]);

  return <canvas ref={canvasRef} aria-hidden className={cn("block min-w-0", props.className)} />;
}
