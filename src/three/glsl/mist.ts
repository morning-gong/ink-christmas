import { NOISE_GLSL } from './noise'

/**
 * 树后的墨气：一张很淡的程序化水墨平面，用大尺度 fBm 做水渍与洇开的云气。
 * 它不是雾，而是“纸吸了水之后晕开的淡墨”，负责把树、山、地面连成一幅画。
 */
export const MIST_VERTEX = /* glsl */ `
precision highp float;
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

export const MIST_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uEnvironment;

uniform float uTime;
uniform vec3 uInk;
uniform vec3 uWarm;

varying vec2 vUv;

${NOISE_GLSL}

void main() {
  vec2 uv = vUv;

  // 大团水渍：两层低频噪声叠出浓淡，边缘用 smoothstep 化开
  float n1 = fbm2(vec3(uv * 2.4, uTime * 0.014));
  float n2 = fbm2(vec3(uv * 5.2 + 3.7, uTime * 0.022));
  float cloud = smoothstep(0.48, 0.8, n1) * smoothstep(0.36, 0.74, n2);
  float rim = smoothstep(0.42, 0.68, n1) * (1.0 - smoothstep(0.68, 0.86, n1));

  // 只让树身周围有一团墨气，画面边缘留白
  vec2 d = (uv - vec2(0.5, 0.54)) * vec2(1.0, 0.92);
  float dist = length(d);
  float body = smoothstep(0.52, 0.04, dist);

  // 湿墨缓缓渗开：呼吸幅度很小，但一直不停
  float breath = 0.78 + 0.22 * sin(uTime * 0.09 + n2 * 3.0);
  float a = (cloud * 0.14 + rim * 0.05 + body * 0.06) * breath;
  a *= smoothstep(0.0, 0.22, uv.x) * smoothstep(1.0, 0.78, uv.x);
  a *= smoothstep(0.0, 0.18, uv.y) * smoothstep(1.0, 0.8, uv.y);
  if (a < 0.004) discard;

  vec3 col = mix(uInk, uWarm, 0.52 + 0.2 * n1);
  gl_FragColor = vec4(col, a * uEnvironment);
}
`
