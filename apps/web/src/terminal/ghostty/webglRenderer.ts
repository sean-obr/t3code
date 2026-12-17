import {
  GHOSTTY_CELL_WIDE,
  ghosttyColorsEqual,
  type GhosttyCell,
  type GhosttyColor,
  type GhosttySnapshot,
} from "./core";
import type { GhosttyCellMetrics, GhosttyCellRange } from "./renderer";

const DEFAULT_SELECTION_RGBA: readonly [number, number, number, number] = [
  72 / 255,
  122 / 255,
  191 / 255,
  0.35,
];

const RECT_VERTEX_SHADER = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec4 a_rect;
layout(location = 2) in vec4 a_color;
uniform vec2 u_viewport;
out vec4 v_color;
void main() {
  vec2 px = a_rect.xy + a_pos * a_rect.zw;
  vec2 ndc = (px / u_viewport) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  v_color = a_color;
}
`;

const RECT_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec4 v_color;
out vec4 outColor;
void main() {
  outColor = vec4(v_color.rgb * v_color.a, v_color.a);
}
`;

const GLYPH_VERTEX_SHADER = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec4 a_rect;
layout(location = 2) in vec4 a_uv;
layout(location = 3) in vec4 a_color;
uniform vec2 u_viewport;
out vec2 v_uv;
out vec4 v_color;
void main() {
  vec2 px = a_rect.xy + a_pos * a_rect.zw;
  vec2 ndc = (px / u_viewport) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  v_uv = a_uv.xy + a_pos * a_uv.zw;
  v_color = a_color;
}
`;

const GLYPH_FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform sampler2D u_atlas;
in vec2 v_uv;
in vec4 v_color;
out vec4 outColor;
void main() {
  vec4 tex = texture(u_atlas, v_uv);
  outColor = vec4(v_color.rgb * tex.a, tex.a * v_color.a);
}
`;

interface AtlasGlyph {
  readonly u: number;
  readonly v: number;
  readonly uw: number;
  readonly vh: number;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Failed to allocate WebGL2 shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) ?? "unknown error";
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile failed: ${info}`);
  }
  return shader;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error("Failed to allocate WebGL2 program");
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) ?? "unknown error";
    gl.deleteProgram(program);
    throw new Error(`WebGL2 program link failed: ${info}`);
  }
  return program;
}

function parseRgbaCss(color: string | undefined): readonly [number, number, number, number] {
  if (!color) return DEFAULT_SELECTION_RGBA;
  const match = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(
    color.trim(),
  );
  if (!match) return DEFAULT_SELECTION_RGBA;
  return [
    Number(match[1]) / 255,
    Number(match[2]) / 255,
    Number(match[3]) / 255,
    match[4] === undefined ? 1 : Number(match[4]),
  ];
}

function colorToNorm(color: GhosttyColor): readonly [number, number, number, number] {
  return [color.r / 255, color.g / 255, color.b / 255, 1];
}

function fontForCell(
  cell: Pick<GhosttyCell, "bold" | "italic">,
  fontSize: number,
  fontFamily: string,
): string {
  const style = cell.italic ? "italic " : "";
  const weight = cell.bold ? "700 " : "400 ";
  return `${style}${weight}${fontSize}px ${fontFamily}`;
}

export interface GhosttyWebglRenderOptions {
  readonly snapshot: GhosttySnapshot;
  readonly metrics: GhosttyCellMetrics;
  readonly fontSize: number;
  readonly fontFamily: string;
  readonly padding: number;
  readonly originY: number;
  readonly ratio: number;
  readonly cursorOn: boolean;
  readonly focused?: boolean;
  readonly hoveredLinkRange?: GhosttyCellRange | null;
  readonly selectionBackground?: string;
}

export class GhosttyWebglRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly rectProgram: WebGLProgram;
  private readonly glyphProgram: WebGLProgram;
  private readonly rectViewportLoc: WebGLUniformLocation | null;
  private readonly glyphViewportLoc: WebGLUniformLocation | null;
  private readonly glyphAtlasLoc: WebGLUniformLocation | null;
  private readonly quadBuffer: WebGLBuffer;
  private readonly rectVao: WebGLVertexArrayObject;
  private readonly rectInstanceBuffer: WebGLBuffer;
  private readonly glyphVao: WebGLVertexArrayObject;
  private readonly glyphInstanceBuffer: WebGLBuffer;
  private readonly atlasTexture: WebGLTexture;
  private readonly atlasSize = 1024;
  private atlasX = 0;
  private atlasY = 0;
  private atlasRowHeight = 0;
  private readonly glyphs = new Map<string, AtlasGlyph>();
  private readonly glyphCanvas: HTMLCanvasElement;
  private readonly glyphContext: CanvasRenderingContext2D;
  private rectData = new Float32Array(1024 * 8);
  private glyphData = new Float32Array(1024 * 12);
  private disposed = false;

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.rectProgram = createProgram(gl, RECT_VERTEX_SHADER, RECT_FRAGMENT_SHADER);
    this.glyphProgram = createProgram(gl, GLYPH_VERTEX_SHADER, GLYPH_FRAGMENT_SHADER);
    this.rectViewportLoc = gl.getUniformLocation(this.rectProgram, "u_viewport");
    this.glyphViewportLoc = gl.getUniformLocation(this.glyphProgram, "u_viewport");
    this.glyphAtlasLoc = gl.getUniformLocation(this.glyphProgram, "u_atlas");

    const quadBuffer = gl.createBuffer();
    const rectInstanceBuffer = gl.createBuffer();
    const glyphInstanceBuffer = gl.createBuffer();
    const rectVao = gl.createVertexArray();
    const glyphVao = gl.createVertexArray();
    const atlasTexture = gl.createTexture();
    if (
      !quadBuffer ||
      !rectInstanceBuffer ||
      !glyphInstanceBuffer ||
      !rectVao ||
      !glyphVao ||
      !atlasTexture
    ) {
      throw new Error("Failed to allocate WebGL2 buffers");
    }
    this.quadBuffer = quadBuffer;
    this.rectInstanceBuffer = rectInstanceBuffer;
    this.glyphInstanceBuffer = glyphInstanceBuffer;
    this.rectVao = rectVao;
    this.glyphVao = glyphVao;
    this.atlasTexture = atlasTexture;

    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);

    gl.bindVertexArray(rectVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, rectInstanceBuffer);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
    gl.vertexAttribDivisor(2, 1);

    gl.bindVertexArray(glyphVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, glyphInstanceBuffer);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 48, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 48, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 48, 32);
    gl.vertexAttribDivisor(3, 1);

    gl.bindVertexArray(null);

    gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      this.atlasSize,
      this.atlasSize,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.glyphCanvas = document.createElement("canvas");
    const ctx = this.glyphCanvas.getContext("2d");
    if (!ctx) throw new Error("2D glyph rasterizer unavailable");
    this.glyphContext = ctx;
  }

  static create(canvas: HTMLCanvasElement): GhosttyWebglRenderer | null {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });
    if (!gl) return null;
    try {
      return new GhosttyWebglRenderer(gl);
    } catch {
      return null;
    }
  }

  private resetAtlas(): void {
    this.glyphs.clear();
    this.atlasX = 0;
    this.atlasY = 0;
    this.atlasRowHeight = 0;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      this.atlasSize,
      this.atlasSize,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
  }

  private getOrRasterizeGlyph(
    text: string,
    bold: boolean,
    italic: boolean,
    wide: boolean,
    metrics: GhosttyCellMetrics,
    fontSize: number,
    fontFamily: string,
    ratio: number,
  ): AtlasGlyph | null {
    const key = `${text}\0${bold ? 1 : 0}${italic ? 1 : 0}${wide ? 1 : 0}\0${fontSize}\0${fontFamily}\0${ratio}`;
    const cached = this.glyphs.get(key);
    if (cached) return cached;

    const cellPxW = Math.max(1, Math.ceil(metrics.width * (wide ? 2 : 1) * ratio));
    const cellPxH = Math.max(1, Math.ceil(metrics.height * ratio));
    if (cellPxW > this.atlasSize || cellPxH > this.atlasSize) return null;

    if (this.atlasX + cellPxW > this.atlasSize) {
      this.atlasX = 0;
      this.atlasY += this.atlasRowHeight + 1;
      this.atlasRowHeight = 0;
    }
    if (this.atlasY + cellPxH > this.atlasSize) {
      this.resetAtlas();
    }

    const canvas = this.glyphCanvas;
    if (canvas.width !== cellPxW) canvas.width = cellPxW;
    if (canvas.height !== cellPxH) canvas.height = cellPxH;
    const ctx = this.glyphContext;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, metrics.width * (wide ? 2 : 1), metrics.height);
    ctx.font = fontForCell({ bold, italic }, fontSize, fontFamily);
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = wide ? "center" : "start";
    ctx.fillText(text, wide ? metrics.width : 0, metrics.baseline, metrics.width * (wide ? 2 : 1));

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, this.atlasX, this.atlasY, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    const entry: AtlasGlyph = {
      u: this.atlasX / this.atlasSize,
      v: this.atlasY / this.atlasSize,
      uw: cellPxW / this.atlasSize,
      vh: cellPxH / this.atlasSize,
    };
    this.glyphs.set(key, entry);
    this.atlasX += cellPxW + 1;
    if (cellPxH > this.atlasRowHeight) this.atlasRowHeight = cellPxH;
    return entry;
  }

  private pushRect(
    count: number,
    x: number,
    y: number,
    w: number,
    h: number,
    color: readonly [number, number, number, number],
  ): number {
    const offset = count * 8;
    if (offset + 8 > this.rectData.length) {
      const next = new Float32Array(this.rectData.length * 2);
      next.set(this.rectData);
      this.rectData = next;
    }
    this.rectData[offset] = x;
    this.rectData[offset + 1] = y;
    this.rectData[offset + 2] = w;
    this.rectData[offset + 3] = h;
    this.rectData[offset + 4] = color[0];
    this.rectData[offset + 5] = color[1];
    this.rectData[offset + 6] = color[2];
    this.rectData[offset + 7] = color[3];
    return count + 1;
  }

  private pushGlyph(
    count: number,
    x: number,
    y: number,
    w: number,
    h: number,
    glyph: AtlasGlyph,
    color: readonly [number, number, number, number],
  ): number {
    const offset = count * 12;
    if (offset + 12 > this.glyphData.length) {
      const next = new Float32Array(this.glyphData.length * 2);
      next.set(this.glyphData);
      this.glyphData = next;
    }
    this.glyphData[offset] = x;
    this.glyphData[offset + 1] = y;
    this.glyphData[offset + 2] = w;
    this.glyphData[offset + 3] = h;
    this.glyphData[offset + 4] = glyph.u;
    this.glyphData[offset + 5] = glyph.v;
    this.glyphData[offset + 6] = glyph.uw;
    this.glyphData[offset + 7] = glyph.vh;
    this.glyphData[offset + 8] = color[0];
    this.glyphData[offset + 9] = color[1];
    this.glyphData[offset + 10] = color[2];
    this.glyphData[offset + 11] = color[3];
    return count + 1;
  }

  render(options: GhosttyWebglRenderOptions): void {
    if (this.disposed) return;
    const gl = this.gl;
    if (gl.isContextLost()) return;
    const {
      snapshot,
      metrics,
      fontSize,
      fontFamily,
      padding,
      originY,
      ratio,
      cursorOn,
      focused = true,
      hoveredLinkRange = null,
    } = options;
    const cssWidth = gl.canvas.width / ratio;
    const cssHeight = gl.canvas.height / ratio;
    const selectionColor = parseRgbaCss(options.selectionBackground);
    const bg = colorToNorm(snapshot.background);

    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    let rectCount = 0;
    let glyphCount = 0;

    const rowTop = (rowIndex: number) => originY + rowIndex * metrics.height;
    const inHoveredLink = (row: number, column: number) => {
      if (!hoveredLinkRange) return false;
      if (row < hoveredLinkRange.start.y || row > hoveredLinkRange.end.y) return false;
      if (row === hoveredLinkRange.start.y && column < hoveredLinkRange.start.x) return false;
      if (row === hoveredLinkRange.end.y && column > hoveredLinkRange.end.x) return false;
      return true;
    };

    for (let rowIndex = 0; rowIndex < snapshot.rows; rowIndex += 1) {
      const row = snapshot.rowData[rowIndex];
      if (!row) continue;
      const top = rowTop(rowIndex);
      const height = metrics.height;

      for (let column = 0; column < row.cells.length; column += 1) {
        const cell = row.cells[column];
        if (!cell) continue;
        const left = padding + column * metrics.width;
        if (!ghosttyColorsEqual(cell.background, snapshot.background)) {
          rectCount = this.pushRect(
            rectCount,
            left,
            top,
            metrics.width,
            height,
            colorToNorm(cell.background),
          );
        }
        if (cell.selected) {
          rectCount = this.pushRect(rectCount, left, top, metrics.width, height, selectionColor);
        }
        if (cell.text.length > 0 && !cell.invisible && cell.text.trim().length > 0) {
          const wide = cell.wide === GHOSTTY_CELL_WIDE.wide;
          const glyph = this.getOrRasterizeGlyph(
            cell.text,
            cell.bold,
            cell.italic,
            wide,
            metrics,
            fontSize,
            fontFamily,
            ratio,
          );
          if (glyph) {
            glyphCount = this.pushGlyph(
              glyphCount,
              left,
              top,
              metrics.width * (wide ? 2 : 1),
              height,
              glyph,
              colorToNorm(cell.foreground),
            );
          }
        }
        if (!cell.invisible) {
          const underline = cell.underline || inHoveredLink(rowIndex, column);
          if (underline) {
            const underlineColor = cell.underlineColor
              ? colorToNorm(cell.underlineColor)
              : colorToNorm(cell.foreground);
            rectCount = this.pushRect(
              rectCount,
              left,
              Math.min(top + height - 1, top + metrics.baseline + 2),
              metrics.width,
              1,
              underlineColor,
            );
          }
          if (cell.strikethrough) {
            rectCount = this.pushRect(
              rectCount,
              left,
              top + Math.round(metrics.baseline * 0.62),
              metrics.width,
              1,
              colorToNorm(cell.foreground),
            );
          }
          if (cell.overline) {
            rectCount = this.pushRect(
              rectCount,
              left,
              top,
              metrics.width,
              1,
              colorToNorm(cell.foreground),
            );
          }
        }
      }
    }

    if (cursorOn && snapshot.cursorVisible && snapshot.cursorX >= 0 && snapshot.cursorY >= 0) {
      const left = padding + snapshot.cursorX * metrics.width;
      const top = rowTop(snapshot.cursorY);
      const height = metrics.height;
      const cells = snapshot.rowData[snapshot.cursorY]?.cells ?? [];
      const cell = cells[snapshot.cursorX];
      const wide = cell?.wide === GHOSTTY_CELL_WIDE.wide;
      const width = wide ? metrics.width * 2 : metrics.width;
      const cursorColor = colorToNorm(snapshot.cursor);
      if (!focused || snapshot.cursorStyle === 3) {
        rectCount = this.pushRect(rectCount, left, top, width, 1, cursorColor);
        rectCount = this.pushRect(rectCount, left, top + height - 1, width, 1, cursorColor);
        rectCount = this.pushRect(rectCount, left, top, 1, height, cursorColor);
        rectCount = this.pushRect(rectCount, left + width - 1, top, 1, height, cursorColor);
      } else if (snapshot.cursorStyle === 0) {
        rectCount = this.pushRect(rectCount, left, top, 2, height, cursorColor);
      } else if (snapshot.cursorStyle === 2) {
        rectCount = this.pushRect(rectCount, left, top + height - 2, width, 2, cursorColor);
      } else {
        rectCount = this.pushRect(rectCount, left, top, width, height, cursorColor);
        if (cell?.text && !cell.invisible && cell.text.trim().length > 0) {
          const glyph = this.getOrRasterizeGlyph(
            cell.text,
            cell.bold,
            cell.italic,
            wide,
            metrics,
            fontSize,
            fontFamily,
            ratio,
          );
          if (glyph) {
            glyphCount = this.pushGlyph(glyphCount, left, top, width, height, glyph, bg);
          }
        }
      }
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (rectCount > 0) {
      gl.useProgram(this.rectProgram);
      gl.uniform2f(this.rectViewportLoc, cssWidth, cssHeight);
      gl.bindVertexArray(this.rectVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.rectInstanceBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.rectData.subarray(0, rectCount * 8), gl.STREAM_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, rectCount);
    }

    if (glyphCount > 0) {
      gl.useProgram(this.glyphProgram);
      gl.uniform2f(this.glyphViewportLoc, cssWidth, cssHeight);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
      gl.uniform1i(this.glyphAtlasLoc, 0);
      gl.bindVertexArray(this.glyphVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glyphInstanceBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.glyphData.subarray(0, glyphCount * 12), gl.STREAM_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, glyphCount);
    }

    gl.bindVertexArray(null);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    gl.deleteTexture(this.atlasTexture);
    gl.deleteBuffer(this.quadBuffer);
    gl.deleteBuffer(this.rectInstanceBuffer);
    gl.deleteBuffer(this.glyphInstanceBuffer);
    gl.deleteVertexArray(this.rectVao);
    gl.deleteVertexArray(this.glyphVao);
    gl.deleteProgram(this.rectProgram);
    gl.deleteProgram(this.glyphProgram);
    this.glyphs.clear();
  }
}
