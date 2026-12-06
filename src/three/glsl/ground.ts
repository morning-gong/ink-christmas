import { NOISE_GLSL } from './noise'

export const GROUND_VERTEX = /* glsl */ `
precision highp float;
varying vec2 vWorld;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

export const GROUND_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uEnvironment;

uniform float uTime;
uniform vec3 uInk;
uniform vec3 uWarm;

varying vec2 vWorld;

${NOISE_GLSL}

void main() {
  float r = length(vWorld);
  float n = fbm3(vec3(vWorld * 0.30, 0.0));
  float n2 = fbm3(vec3(vWorld * 1.10 + 7.0, uTime * 0.015));

  // 树下的淡墨积水与向外扩散的墨痕
  float pool = smoothstep(0.62, 0.36, n) * smoothstep(11.0, 1.2, r);
  float bleed = smoothstep(0.70, 0.42, n2) * smoothstep(6.5, 0.5, r) * 0.6;
  float shadow = smoothstep(2.6, 0.0, r) * 0.10;

  float a = (pool * 0.16 + bleed * 0.12 + shadow) * 0.9;
  a *= smoothstep(17.0, 6.0, r);
  if (a < 0.004) discard;

  vec3 col = mix(uInk, uWarm, 0.35 + 0.3 * n2);
  gl_FragColor = vec4(col, a * uEnvironment);
}
`

