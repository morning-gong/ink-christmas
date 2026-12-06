import { NOISE_GLSL } from './noise'

export const MOUNTAIN_VERTEX = /* glsl */ `
precision highp float;
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

export const MOUNTAIN_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uEnvironment;

uniform float uTime;
uniform vec3 uInkSoft;
uniform vec3 uPaper;

varying vec2 vUv;

${NOISE_GLSL}

void main() {
  float x = vUv.x;
  float y = vUv.y; // 0 底部, 1 顶部

  vec3 col = uInkSoft;
  float alpha = 0.0;

  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float wobble = fbm3(vec3(x * (2.0 + fi * 1.4) + fi * 9.0, fi * 3.1, uTime * 0.01));
    float h = 0.20 + fi * 0.075 + wobble * 0.24;
    float silhouette = smoothstep(h - 0.004, h + 0.004, y);
    float strength = (0.115 - fi * 0.022) * (1.0 - smoothstep(0.55, 0.98, y));
    if (silhouette * strength > alpha) {
      alpha = silhouette * strength;
      col = mix(uInkSoft, uPaper, 0.35 + fi * 0.12);
    }
  }

  // 山脚云雾：把山体下缘化开
  float mist = fbm3(vec3(x * 3.0, y * 2.2, uTime * 0.02));
  float mistMask = smoothstep(0.10, 0.34, mist) * smoothstep(0.55, 0.05, y);
  alpha *= 1.0 - mistMask * 0.75;

  // 顶部与两侧淡出，避免出现硬边
  alpha *= smoothstep(0.0, 0.18, x) * smoothstep(1.0, 0.82, x);
  alpha *= smoothstep(0.0, 0.12, y);

  if (alpha < 0.003) discard;
  gl_FragColor = vec4(col, alpha * uEnvironment);
}
`

