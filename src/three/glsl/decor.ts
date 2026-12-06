import { NOISE_GLSL } from './noise'

export const DECOR_VERTEX = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uProgress;
uniform float uProj;
uniform float uSize;
uniform float uOpacity;
uniform float uSwirl;

attribute vec3 aScatter;
attribute vec4 aSeed;
attribute float aSize;
attribute float aKind;

varying float vKind;
varying float vAlpha;
varying float vSeed;
varying float vSpin;

${NOISE_GLSL}

void main() {
  float r = aSeed.x;
  float p = clamp((uProgress - r * 0.30) / 0.70, 0.0, 1.0);
  p = p * p * (3.0 - 2.0 * p);

  vec3 pos = mix(position, aScatter, p);
  float arc = sin(3.14159265 * p);
  vec3 n = vec3(
    noise3(position * 0.9 + aSeed.yzw * 9.0 + uTime * 0.06),
    noise3(position * 0.9 + aSeed.zwy * 9.0 + 13.1 + uTime * 0.06),
    noise3(position * 0.9 + aSeed.wyz * 9.0 + 27.3 + uTime * 0.06)
  ) - 0.5;
  pos += n * arc * (0.25 + r * 0.5);

  // 与树同步的静止墨流，让挂饰始终贴着枝梢一起流动
  float calm = 1.0 - p;
  float hNorm = clamp(position.y / 3.2, 0.0, 1.0);
  float flow = uTime * 0.34;
  float phase = position.y * 1.55 + position.x * 0.45 + position.z * 0.35 + aSeed.x * 0.2;
  float wander = sin(flow + phase) * 0.58 + sin(flow * 0.63 + phase * 1.9 + 1.7) * 0.28;
  float amp = (0.034 + hNorm * hNorm * 0.082) * calm;
  pos.x += wander * amp;
  pos.z += cos(flow * 0.82 + phase * 1.27) * amp * 0.88;
  pos.y += sin(flow * 0.71 + phase * 0.86) * amp * 0.46;
  pos.y += sin(flow * 0.5 - hNorm * 1.25) * 0.03 * calm * (0.45 + hNorm);

  float twist = sin(flow * 0.31) * 0.026 * calm;
  float twistC = cos(twist);
  float twistS = sin(twist);
  pos.xz = mat2(twistC, -twistS, twistS, twistC) * pos.xz;

  // 各自挂在枝头的小摆动：朱果和彩带比金珠多摆一点
  float swing = 0.012;
  if (aKind < 0.5) swing = 0.018;
  else if (aKind > 2.5 && aKind < 3.5) swing = 0.022;
  else if (aKind > 0.5 && aKind < 1.5) swing = 0.004;
  else if (aKind > 1.5 && aKind < 2.5) swing = 0.002;
  else if (aKind > 3.5) swing = 0.003;
  pos.x += sin(uTime * 0.7 + aSeed.w * 6.2831) * swing * calm;
  pos.z += cos(uTime * 0.6 + aSeed.w * 4.0) * swing * calm;

  // 一指龙卷风：挂饰必须跟着枝梢一起被卷走，否则会像钉在空气里
  float swirl = uSwirl * (1.0 - p);
  if (swirl > 0.001) {
    float hh = clamp(position.y / 3.2, 0.0, 1.0);
    float ang = swirl * (uTime * (1.6 + hh * 3.6) + hh * 7.0 + aSeed.y * 6.2831);
    float sc = cos(ang);
    float ss = sin(ang);
    pos.xz = mat2(sc, -ss, ss, sc) * pos.xz;
    pos.xz *= 1.0 + swirl * (0.18 - hh * 0.22);
    pos.y += swirl * sin(uTime * 1.2 + hh * 9.0 + aSeed.z * 6.2831) * 0.07;
  }

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;

  float dist = max(-mv.z, 0.1);
  float pulse = 1.0;
  if (aKind > 0.5 && aKind < 1.5) {
    pulse = 1.0 + 0.14 * sin(uTime * 1.7 + aSeed.w * 6.2831);
  } else if (aKind > 3.5) {
    pulse = 1.0 + 0.05 * sin(uTime * 5.6 + aSeed.w * 20.0);
  }
  gl_PointSize = clamp(aSize * uSize * pulse * uProj / dist, 1.5, 180.0);

  vKind = aKind;
  vSeed = r;
  vSpin = aSeed.z * 6.2831 + (aSeed.y - 0.5) * 1.4;
  float twinkle = 0.58 + 0.42 * sin(uTime * 1.9 + r * 12.0);
  float kindAlpha = 1.0;
  if (aKind > 0.5 && aKind < 1.5) kindAlpha = 0.6 + 0.4 * twinkle;
  else if (aKind > 1.5 && aKind < 2.5) kindAlpha = 0.9;
  else if (aKind > 2.5 && aKind < 3.5) kindAlpha = 0.92;
  else if (aKind > 3.5) kindAlpha = 0.78 + 0.22 * sin(uTime * 3.2 + aSeed.w * 9.0);
  vAlpha = uOpacity * (1.0 - p * 0.72) * kindAlpha;
}
`

export const DECOR_FRAGMENT = /* glsl */ `
precision highp float;

uniform vec3 uInk;
uniform vec3 uRed;
uniform vec3 uGold;
uniform vec3 uGlow;
uniform vec3 uPaper;

varying float vKind;
varying float vAlpha;
varying float vSeed;
varying float vSpin;

${NOISE_GLSL}

void main() {
  vec2 uv = (gl_PointCoord - 0.5) * 2.0;
  float d = length(uv);

  if (vKind < 0.5) {
    // 朱果：朱砂心、积墨边、一点金高光与系绳
    float n = noise3(vec3(uv * 4.5, vSeed * 17.0));
    float edge = smoothstep(1.0, 0.7, d + (n - 0.5) * 0.22);
    float body = smoothstep(0.95, 0.46, d);
    float rim = smoothstep(0.68, 0.9, d) * (1.0 - smoothstep(0.9, 1.04, d));

    vec3 col = mix(uInk, uRed, body * 0.97);
    float shine = smoothstep(0.44, 0.0, length(uv - vec2(-0.28, 0.3)));
    col = mix(col, uGold, shine * 0.45);

    float cap = smoothstep(0.2, 0.0, length(vec2(uv.x, uv.y - 0.86))) * smoothstep(0.1, 0.3, uv.y);
    col = mix(col, uGold, cap * 0.9);

    float thread = smoothstep(0.035, 0.0, abs(uv.x)) * smoothstep(0.5, 0.96, uv.y) * 0.4;
    float a = clamp(edge * 0.95 + rim * 0.16 + thread, 0.0, 1.0) * vAlpha;
    gl_FragColor = vec4(col, a);
  } else if (vKind < 1.5) {
    // 金珠：暖金核心与呼吸光晕
    float core = smoothstep(0.6, 0.0, d);
    float halo = exp(-d * d * 3.6) * 0.55;
    vec3 col = mix(uGold, uGlow, core * 0.7);
    gl_FragColor = vec4(col, (core * 0.9 + halo) * vAlpha);
  } else if (vKind < 2.5) {
    // 雪团：纸白的软团，背光处带一点冷灰
    float n = noise3(vec3(uv * 5.0, vSeed * 19.0));
    float body = smoothstep(0.98, 0.18, d + (n - 0.5) * 0.34);
    float halo = exp(-d * d * 3.0) * 0.36;
    vec3 col = mix(uPaper, uGlow, smoothstep(0.6, 0.0, d) * 0.16);
    col = mix(col, uInk, (1.0 - body) * 0.08);
    gl_FragColor = vec4(col, (body * 0.8 + halo) * vAlpha);
  } else if (vKind < 3.5) {
    // 朱金彩带：斜向短带，边缘描金，末端剪成燕尾
    float c = cos(vSpin);
    float s = sin(vSpin);
    vec2 q = mat2(c, -s, s, c) * uv;
    float len = smoothstep(0.98, 0.82, abs(q.y));
    float width = smoothstep(0.2, 0.06, abs(q.x));
    float notch = smoothstep(0.34, 0.0, abs(q.x)) * smoothstep(0.8, 1.0, abs(q.y));
    float body = len * width * (1.0 - notch * 0.85);
    float border = smoothstep(0.2, 0.1, abs(q.x)) * smoothstep(1.0, 0.86, abs(q.y));
    vec3 col = mix(uRed, uGold, smoothstep(0.12, 0.0, abs(q.x)) * 0.7);
    col = mix(col, uGold, border * 0.35);
    float a = max(body, border * 0.55) * vAlpha;
    gl_FragColor = vec4(col, a);
  } else {
    // 小蜡烛：纸白烛身、淡墨描边，顶上一点暖金火苗
    float body = smoothstep(0.2, 0.08, abs(uv.x)) * smoothstep(-0.82, -0.72, uv.y) * smoothstep(0.26, 0.16, uv.y);
    float rim = smoothstep(0.24, 0.18, abs(uv.x)) * (1.0 - smoothstep(0.18, 0.1, abs(uv.x))) * smoothstep(-0.8, -0.7, uv.y) * smoothstep(0.26, 0.18, uv.y);
    float flame = smoothstep(0.3, 0.02, length((uv - vec2(0.0, 0.5)) * vec2(1.7, 1.0)));
    float halo = exp(-length(uv - vec2(0.0, 0.48)) * 4.2) * 0.42;
    float wick = smoothstep(0.03, 0.0, abs(uv.x)) * smoothstep(0.28, 0.2, abs(uv.y - 0.3));

    vec3 col = mix(uPaper, uInk, rim * 0.55);
    col = mix(col, uGold, flame * 0.55);
    col = mix(col, uGlow, flame * flame * 0.5);
    col = mix(col, uInk, wick * 0.8);
    float a = max(max(body * 0.92, rim * 0.5), max(flame, halo * 0.7)) * vAlpha;
    gl_FragColor = vec4(col, a);
  }
}
`

