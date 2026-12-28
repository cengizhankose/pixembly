/**
 * Both programs sample the atlas with texelFetch and blend the four nearest texels with weights that
 * are a hard step inside a texel and a ramp one screen pixel wide at its edge. Pixels stay square and
 * sharp at fractional zoom and do not shimmer while the camera moves by sub-texel amounts.
 */

const SAMPLE = /* glsl */ `
vec2 pixelWeights(vec2 tex, vec2 texelsPerPixel, out ivec2 base) {
  vec2 p = tex - 0.5;
  vec2 i = floor(p);
  base = ivec2(i);
  return clamp((p - i - 0.5) / max(texelsPerPixel, vec2(1e-5)) + 0.5, 0.0, 1.0);
}
`;

/** Instance attributes: rect (cx, cy, w, h in tiles), uv (x, y, w, h in texels), rot + mode, three colours. */
export const SPRITE_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_rect;
layout(location = 1) in vec4 a_uv;
layout(location = 2) in vec2 a_rm;
layout(location = 3) in vec3 a_col;
layout(location = 4) in vec2 a_corner;
uniform vec2 u_cam;
uniform vec2 u_scale;
out vec2 v_tex;
flat out ivec4 v_clip;
flat out int v_mode;
flat out vec3 v_c0;
flat out vec3 v_c1;
flat out vec3 v_c2;
flat out float v_amount;
flat out float v_alpha;

vec3 unpack(float c) {
  uint u = uint(c + 0.5);
  return vec3(float((u >> 16u) & 255u), float((u >> 8u) & 255u), float(u & 255u)) / 255.0;
}

void main() {
  vec2 c = a_corner;
  vec2 world = a_rect.xy + (c - 0.5) * a_rect.zw;
  gl_Position = vec4((world - u_cam) * u_scale, 0.0, 1.0);
  int r = int(a_rm.x + 0.5);
  vec2 t = r == 1 ? vec2(c.y, 1.0 - c.x) : r == 2 ? 1.0 - c : r == 3 ? vec2(1.0 - c.y, c.x) : c;
  v_tex = a_uv.xy + t * a_uv.zw;
  v_clip = ivec4(a_uv.xy, a_uv.xy + a_uv.zw - 1.0);
  v_mode = int(a_rm.y + 0.5);
  v_c0 = unpack(a_col.x);
  v_c1 = v_mode == 1 ? unpack(a_col.y) : vec3(0.0);
  v_c2 = v_mode == 1 ? unpack(a_col.z) : vec3(0.0);
  v_amount = v_mode == 1 ? 0.0 : a_col.y;
  v_alpha = v_mode == 1 ? 1.0 : a_col.z;
}
`;

/**
 * Modes: 0 sprite mixed toward colour 0 by `amount`, times alpha; 1 item, palette roles from the red
 * channel coloured by the three item colours (same arithmetic as `itemRoles` in palette.ts); 2 additive
 * glow; 3 sprite multiplied by colour 0, times alpha.
 */
export const SPRITE_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D u_atlas;
in vec2 v_tex;
flat in ivec4 v_clip;
flat in int v_mode;
flat in vec3 v_c0;
flat in vec3 v_c1;
flat in vec3 v_c2;
flat in float v_amount;
flat in float v_alpha;
out vec4 o;
${SAMPLE}
vec4 texel(ivec2 p) {
  vec4 t = texelFetch(u_atlas, clamp(p, v_clip.xy, v_clip.zw), 0);
  if (v_mode == 1) {
    int role = int(t.r * 255.0 + 0.5);
    vec3 c = role == 1 ? v_c0
      : role == 2 ? v_c1
      : role == 3 ? v_c2
      : role == 4 ? mix(v_c1, vec3(1.0), 0.45)
      : role == 5 ? v_c2 * 0.65
      : vec3(14.0, 15.0, 22.0) / 255.0;
    t.rgb = c;
  }
  return vec4(t.rgb * t.a, t.a);
}

void main() {
  ivec2 b;
  vec2 f = pixelWeights(v_tex, fwidth(v_tex), b);
  vec4 c = mix(mix(texel(b), texel(b + ivec2(1, 0)), f.x), mix(texel(b + ivec2(0, 1)), texel(b + ivec2(1, 1)), f.x), f.y);
  if (c.a <= 0.0) discard;
  if (v_mode == 1) {
    o = c;
    return;
  }
  vec3 rgb = c.rgb / c.a;
  if (v_mode == 2) o = vec4(rgb * v_c0 * c.a * v_alpha, 0.0);
  else if (v_mode == 3) o = vec4(rgb * v_c0 * c.a, c.a) * v_alpha;
  else o = vec4(mix(rgb, v_c0, v_amount) * c.a, c.a) * v_alpha;
}
`;

export const GROUND_VS = /* glsl */ `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID >> 1) * 4 - 1));
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

/**
 * The whole 256x256 map in one full-screen pass: per screen pixel, find the tile, look up its deposit
 * in the map texture, and read the ground and deposit art from the ground sheet in the atlas.
 */
export const GROUND_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D u_atlas;
uniform highp sampler2D u_map;
uniform vec2 u_cam;
uniform float u_ppt;
uniform vec2 u_view;
uniform int u_res;
uniform ivec2 u_sheet;
out vec4 o;
${SAMPLE}
uint hash(uvec2 t) {
  uint h = t.x * 374761393u + t.y * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return h ^ (h >> 16u);
}

vec3 ground(ivec2 t) {
  ivec2 tile = ivec2(floor(vec2(t) / float(u_res)));
  if (any(lessThan(tile, ivec2(0))) || any(greaterThanEqual(tile, ivec2(256)))) return vec3(11.0, 12.0, 18.0) / 255.0;
  ivec2 l = t - tile * u_res;
  uint h = hash(uvec2(tile));
  int variant = int(h % 7u);
  variant = variant > 3 ? 0 : variant;
  vec3 g = texelFetch(u_atlas, u_sheet + ivec2(variant * u_res + l.x, l.y), 0).rgb;
  if ((((tile.x >> 2) + (tile.y >> 2)) & 1) == 1) g *= 0.92;
  uvec2 m = uvec2(texelFetch(u_map, tile, 0).rg * 255.0 + 0.5);
  if (m.x > 0u && m.x <= 8u) {
    ivec2 at = u_sheet + ivec2(int(m.y % 4u) * u_res + l.x, int(m.x) * u_res + l.y);
    vec4 d = texelFetch(u_atlas, at, 0);
    g = mix(g, d.rgb, d.a);
  }
  return g;
}

void main() {
  vec2 frag = vec2(gl_FragCoord.x, u_view.y - gl_FragCoord.y);
  vec2 tex = (u_cam + (frag - 0.5 * u_view) / u_ppt) * float(u_res);
  ivec2 b;
  vec2 f = pixelWeights(tex, vec2(float(u_res) / u_ppt), b);
  vec3 c = mix(mix(ground(b), ground(b + ivec2(1, 0)), f.x), mix(ground(b + ivec2(0, 1)), ground(b + ivec2(1, 1)), f.x), f.y);
  o = vec4(c, 1.0);
}
`;
