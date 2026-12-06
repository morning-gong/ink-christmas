import { NOISE_GLSL } from './noise'

export const GOLD_VERTEX = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uProgress;
uniform float uProj;
uniform float uSize;
uniform float uOpacity;
uniform float uSwirl;

attribute vec4 aSeed;
attribute float aSize;

varying float vAlpha;
varying float vSeed;

${NOISE_GLSL}

void main() {
  float r = aSeed.x;
  float p = clamp((uProgress - r * 0.3) / 0.7, 0.0, 1.0);
  p = p * p * (3.0 - 2.0 * p);

  vec3 pos = position;
  pos.x += sin(uTime * 0.31 + r * 6.28) * 0.05;
  pos.y += cos(uTime * 0.24 + r * 4.19) * 0.05;
  pos += vec3(
    noise3(position * 1.3 + uTime * 0.1),
    noise3(position * 1.3 + 5.0 + uTime * 0.1),
    noise3(position * 1.3 + 9.0 + uTime * 0.1)
  ) * 0.06;

  vec3 scattered = pos * 1.6 + vec3(
    sin(r * 12.0) * 1.8,
    0.5 + cos(r * 7.0) * 1.2,
    cos(r * 9.0) * 1.8
  );
  pos = mix(pos, scattered, p);

  // 与树同步的龙卷风：金点跟着枝梢一起被卷起来
  float swirl = uSwirl * (1.0 - p);
  if (swirl > 0.001) {
    float hh = clamp(position.y / 3.2, 0.0, 1.0);
    float ang = swirl * (uTime * (1.6 + hh * 3.6) + hh * 7.0 + r * 6.2831);
    float sc = cos(ang);
    float ss = sin(ang);
    pos.xz = mat2(sc, -ss, ss, sc) * pos.xz;
    pos.xz *= 1.0 + swirl * (0.18 - hh * 0.22);
    pos.y += swirl * sin(uTime * 1.2 + hh * 9.0 + r * 6.2831) * 0.07;
  }

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;

  float dist = max(-mv.z, 0.1);
  gl_PointSize = clamp(aSize * uSize * uProj / dist, 1.0, 120.0);

  float twinkle = 0.55 + 0.45 * sin(uTime * 1.3 + r * 12.0);
  // 尺寸很大的金点其实是树顶的淡金晕，单独压低不透明度，避免变成金色圆盘
  float haloFade = mix(1.0, 0.16, smoothstep(0.09, 0.25, aSize));
  vAlpha = (1.0 - p * 0.55) * twinkle * uOpacity * haloFade;
  vSeed = r;
}
`

export const GOLD_FRAGMENT = /* glsl */ `
precision highp float;

uniform vec3 uGold;
uniform vec3 uGlow;

varying float vAlpha;
varying float vSeed;

void main() {
  vec2 p = (gl_PointCoord - 0.5) * 2.0;
  float d = length(p);
  float core = smoothstep(0.55, 0.0, d);
  float halo = exp(-d * d * 3.2) * 0.55;
  float a = (core * 0.85 + halo) * vAlpha;
  if (a < 0.004) discard;
  vec3 col = mix(uGold, uGlow, core * 0.6);
  gl_FragColor = vec4(col, a);
}
`

