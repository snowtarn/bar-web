// Paints flattened draw-list ops on a WebGL2 overlay as GL's fixed pipeline would:
// texture times vertex colour. Text comes as sprites, clips as the scissor.

import { createTextCanvas, spriteKey, textSprite } from "./text-sprite.mjs";

const FLOATS = 8; // x y u v r g b a
const MAX_SPRITES = 600;

const VERTEX = `#version 300 es
in vec2 position;
in vec2 uv;
in vec4 colour;
uniform vec2 view;
out vec2 vUv;
out vec4 vColour;
void main() {
  vUv = uv;
  vColour = colour;
  gl_Position = vec4(position / view * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec2 vUv;
in vec4 vColour;
uniform sampler2D picture;
out vec4 colour;
void main() {
  colour = texture(picture, vUv) * vColour;
}`;

function shader(gl, type, source) {
  const s = gl.createShader(type);
  gl.shaderSource(s, source);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

function program(gl) {
  const p = gl.createProgram();
  gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

function vertexArray(gl, p, buffer) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const attribute = (name, size, offset) => {
    const at = gl.getAttribLocation(p, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, FLOATS * 4, offset * 4);
  };
  attribute("position", 2, 0);
  attribute("uv", 2, 2);
  attribute("colour", 4, 4);
  return vao;
}

// The engine repeats textures unless the name's options ask for clamping, such as ":c:".
export const repeats = (name) => !/^:[^:]*c[^:]*:/.test(name);

function textureOf(gl, source, repeat = false) {
  const t = gl.createTexture();
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return t;
}

function spriteQuad(x, y, w, h) {
  const v = [
    [x, y, 0, 1],
    [x + w, y, 1, 1],
    [x + w, y + h, 1, 0],
    [x, y, 0, 1],
    [x + w, y + h, 1, 0],
    [x, y + h, 0, 0],
  ];
  return Float32Array.from(v.flatMap((c) => [...c, 1, 1, 1, 1]));
}

export function createPainter(canvas, assets) {
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, alpha: true });
  const p = program(gl);
  const buffer = gl.createBuffer();
  const vao = vertexArray(gl, p, buffer);
  const white = textureOf(gl, new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1));
  const textures = new Map();
  const sprites = new Map();
  const textCanvas = createTextCanvas();
  const counts = { draws: 0, triangles: 0, texts: 0, missingTextures: new Set() }; // of the last draw
  const uniforms = { view: gl.getUniformLocation(p, "view") };

  const textureFor = (name) => {
    if (!name) return white;
    if (textures.has(name)) return textures.get(name);
    const source = assets.texture(name);
    if (!source) {
      counts.missingTextures.add(name);
      return null;
    }
    const t = textureOf(gl, source, repeats(name));
    textures.set(name, t);
    return t;
  };

  const spriteFor = (op, fonts, scale) => {
    const font = fonts.get(op.font);
    const family = font && assets.font(font.file);
    if (!family) return null;
    const key = spriteKey(op, family, scale);
    let sprite = sprites.get(key);
    if (!sprite) {
      if (sprites.size > MAX_SPRITES) clearSprites();
      const { image, ...place } = textSprite(op, family, scale, textCanvas);
      sprite = { ...place, texture: textureOf(gl, image) };
      sprites.set(key, sprite);
    }
    return sprite;
  };

  const clearSprites = () => {
    for (const s of sprites.values()) gl.deleteTexture(s.texture);
    sprites.clear();
  };

  const drawVertices = (texture, blend, vertices) => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.blendFuncSeparate(blend[0], blend[1], gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, vertices.length / FLOATS);
    counts.triangles += vertices.length / FLOATS / 3;
  };

  const drawText = (op, fonts, scale) => {
    const sprite = spriteFor(op, fonts, scale);
    if (!sprite) return;
    const quad = spriteQuad(
      op.x + sprite.left,
      op.y - (sprite.height - sprite.top),
      sprite.width,
      sprite.height,
    );
    drawVertices(sprite.texture, [gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA], quad); // not premultiplied once uploaded
    counts.texts++;
  };

  const clip = (rect, scale) => {
    if (!rect) return gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(...rect.map((v) => Math.round(v * scale)));
  };

  return {
    draw(ops, view, fonts) {
      const scale = canvas.width / view.width;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(p);
      gl.bindVertexArray(vao);
      gl.uniform2f(uniforms.view, view.width, view.height);
      gl.enable(gl.BLEND);
      counts.triangles = 0;
      counts.texts = 0;
      counts.missingTextures.clear();
      for (const op of ops) {
        if (op.kind === "clip") clip(op.rect, scale);
        else if (op.kind === "text") drawText(op, fonts, scale);
        else {
          const texture = textureFor(op.texture);
          if (texture) drawVertices(texture, op.blend, op.vertices);
        }
      }
      gl.disable(gl.SCISSOR_TEST);
      counts.draws++;
    },
    stats: () => ({
      draws: counts.draws,
      triangles: counts.triangles,
      texts: counts.texts,
      sprites: sprites.size,
      textures: textures.size,
      missingTextures: [...counts.missingTextures].slice(0, 20),
    }),
  };
}
