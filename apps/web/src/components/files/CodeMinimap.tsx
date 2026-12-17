import { useEffect, useRef } from "react";

import { useRenderedAppearance } from "~/hooks/useTheme";
import { observeResize } from "~/lib/observeResize";

const MIN_LINES_FOR_MINIMAP = 40;
const MINIMAP_WIDTH_PX = 44;

const VERTEX_SHADER = `
attribute vec2 a_pos;
attribute vec4 a_color;
uniform vec2 u_viewport;
varying vec4 v_color;
void main() {
  vec2 ndc = (a_pos / u_viewport) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  v_color = a_color;
}
`;

const FRAGMENT_SHADER = `
precision mediump float;
varying vec4 v_color;
void main() {
  gl_FragColor = vec4(v_color.rgb * v_color.a, v_color.a);
}
`;

interface LineSpan {
  readonly indent: number;
  readonly length: number;
}

function sampleLineSpans(text: string, maxSamples: number): LineSpan[] {
  const lines = text.split(/\r\n|\r|\n/);
  const total = lines.length;
  if (total < MIN_LINES_FOR_MINIMAP) return [];
  const step = Math.max(1, total / maxSamples);
  const spans: LineSpan[] = [];
  for (let i = 0; i < total; i += step) {
    const line = lines[Math.floor(i)] ?? "";
    let indent = 0;
    while (indent < line.length && (line[indent] === " " || line[indent] === "\t")) {
      indent += 1;
    }
    const trimmed = line.length - indent;
    spans.push({
      indent: Math.min(1, indent / 80),
      length: Math.min(1, trimmed / 100),
    });
  }
  return spans;
}

function createMinimapGl(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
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
  const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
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
  const colorLoc = gl.getAttribLocation(program, "a_color");
  const viewportLoc = gl.getUniformLocation(program, "u_viewport");

  return {
    draw(width: number, height: number, rects: Float32Array, rectCount: number) {
      if (gl.isContextLost()) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (rectCount === 0) return;

      const vertices = new Float32Array(rectCount * 6 * 6);
      for (let i = 0; i < rectCount; i += 1) {
        const src = i * 8;
        const x0 = rects[src]!;
        const y0 = rects[src + 1]!;
        const x1 = x0 + rects[src + 2]!;
        const y1 = y0 + rects[src + 3]!;
        const r = rects[src + 4]!;
        const g = rects[src + 5]!;
        const b = rects[src + 6]!;
        const a = rects[src + 7]!;
        const base = i * 36;
        // Triangle 1: (x0,y0), (x1,y0), (x0,y1)
        vertices[base] = x0;
        vertices[base + 1] = y0;
        vertices[base + 2] = r;
        vertices[base + 3] = g;
        vertices[base + 4] = b;
        vertices[base + 5] = a;
        vertices[base + 6] = x1;
        vertices[base + 7] = y0;
        vertices[base + 8] = r;
        vertices[base + 9] = g;
        vertices[base + 10] = b;
        vertices[base + 11] = a;
        vertices[base + 12] = x0;
        vertices[base + 13] = y1;
        vertices[base + 14] = r;
        vertices[base + 15] = g;
        vertices[base + 16] = b;
        vertices[base + 17] = a;
        // Triangle 2: (x1,y0), (x1,y1), (x0,y1)
        vertices[base + 18] = x1;
        vertices[base + 19] = y0;
        vertices[base + 20] = r;
        vertices[base + 21] = g;
        vertices[base + 22] = b;
        vertices[base + 23] = a;
        vertices[base + 24] = x1;
        vertices[base + 25] = y1;
        vertices[base + 26] = r;
        vertices[base + 27] = g;
        vertices[base + 28] = b;
        vertices[base + 29] = a;
        vertices[base + 30] = x0;
        vertices[base + 31] = y1;
        vertices[base + 32] = r;
        vertices[base + 33] = g;
        vertices[base + 34] = b;
        vertices[base + 35] = a;
      }

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(program);
      gl.uniform2f(viewportLoc, width, height);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STREAM_DRAW);
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(colorLoc);
      gl.vertexAttribPointer(colorLoc, 4, gl.FLOAT, false, 24, 8);
      gl.drawArrays(gl.TRIANGLES, 0, rectCount * 6);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}

export function CodeMinimap(props: {
  readonly text: string;
  readonly scrollContainer: HTMLElement | null;
}) {
  const { text, scrollContainer } = props;
  const appearance = useRenderedAppearance();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !scrollContainer) return;
    const view = canvas.ownerDocument.defaultView ?? window;
    const glRenderer = createMinimapGl(canvas);
    const ctx2d = glRenderer ? null : canvas.getContext("2d");
    if (!glRenderer && !ctx2d) return;

    let frameId: number | null = null;
    let spans: LineSpan[] = [];
    let lastHeight = 0;

    const draw = () => {
      frameId = null;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width <= 0 || height <= 0) return;
      const scale = view.devicePixelRatio || 1;
      const pixelW = Math.round(width * scale);
      const pixelH = Math.round(height * scale);
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
      }
      if (height !== lastHeight || spans.length === 0) {
        lastHeight = height;
        spans = sampleLineSpans(text, Math.max(40, Math.floor(height / 2)));
      }
      if (spans.length === 0) {
        glRenderer?.draw(width, height, new Float32Array(0), 0);
        ctx2d?.clearRect(0, 0, width, height);
        return;
      }

      const isDark = appearance === "dark";
      const lineColor: readonly [number, number, number, number] = isDark
        ? [0.78, 0.82, 0.88, 0.28]
        : [0.22, 0.26, 0.32, 0.24];
      const thumbColor: readonly [number, number, number, number] = isDark
        ? [0.85, 0.89, 0.96, 0.14]
        : [0.15, 0.2, 0.28, 0.12];

      const rowPitch = Math.max(1.5, Math.min(3, height / spans.length));
      const padX = 4;
      const usableW = Math.max(4, width - padX * 2);
      const maxRects = spans.length + 1;
      const rects = new Float32Array(maxRects * 8);
      let rectCount = 0;

      const { scrollTop, scrollHeight, clientHeight } = scrollContainer;
      if (scrollHeight > clientHeight && clientHeight > 0) {
        const thumbY = (scrollTop / scrollHeight) * height;
        const thumbH = Math.max(18, (clientHeight / scrollHeight) * height);
        const offset = rectCount * 8;
        rects[offset] = 0;
        rects[offset + 1] = thumbY;
        rects[offset + 2] = width;
        rects[offset + 3] = thumbH;
        rects[offset + 4] = thumbColor[0];
        rects[offset + 5] = thumbColor[1];
        rects[offset + 6] = thumbColor[2];
        rects[offset + 7] = thumbColor[3];
        rectCount += 1;
      }

      for (let i = 0; i < spans.length; i += 1) {
        const span = spans[i]!;
        if (span.length <= 0) continue;
        const y = i * rowPitch;
        if (y >= height) break;
        const offset = rectCount * 8;
        rects[offset] = padX + span.indent * usableW * 0.45;
        rects[offset + 1] = y;
        rects[offset + 2] = Math.max(2, span.length * usableW * 0.85);
        rects[offset + 3] = Math.max(1, rowPitch * 0.65);
        rects[offset + 4] = lineColor[0];
        rects[offset + 5] = lineColor[1];
        rects[offset + 6] = lineColor[2];
        rects[offset + 7] = lineColor[3];
        rectCount += 1;
      }

      if (glRenderer) {
        glRenderer.draw(width, height, rects, rectCount);
      } else if (ctx2d) {
        ctx2d.setTransform(scale, 0, 0, scale, 0, 0);
        ctx2d.clearRect(0, 0, width, height);
        for (let i = 0; i < rectCount; i += 1) {
          const offset = i * 8;
          ctx2d.fillStyle = `rgba(${Math.round(rects[offset + 4]! * 255)}, ${Math.round(
            rects[offset + 5]! * 255,
          )}, ${Math.round(rects[offset + 6]! * 255)}, ${rects[offset + 7]!})`;
          ctx2d.fillRect(
            rects[offset]!,
            rects[offset + 1]!,
            rects[offset + 2]!,
            rects[offset + 3]!,
          );
        }
      }
    };

    const scheduleDraw = () => {
      if (frameId !== null) return;
      frameId = requestAnimationFrame(draw);
    };

    const scrollToClientY = (clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.height <= 0) return;
      const frac = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      const maxScroll = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
      scrollContainer.scrollTop = frac * maxScroll;
    };

    let dragging = false;
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      dragging = true;
      canvas.setPointerCapture?.(event.pointerId);
      scrollToClientY(event.clientY);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (dragging) scrollToClientY(event.clientY);
    };
    const onPointerUp = () => {
      dragging = false;
    };

    draw();
    const stopResize = observeResize(canvas, scheduleDraw);
    scrollContainer.addEventListener("scroll", scheduleDraw, { passive: true });
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);

    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      stopResize();
      scrollContainer.removeEventListener("scroll", scheduleDraw);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      glRenderer?.dispose();
    };
  }, [text, scrollContainer, appearance]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="hidden h-full shrink-0 cursor-pointer select-none sm:block"
      style={{ width: MINIMAP_WIDTH_PX }}
    />
  );
}
