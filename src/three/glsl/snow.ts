export const SNOW_VERTEX = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uProj;
uniform float uSize;
uniform float uOpacity;
uniform float uAmount;

attribute float aSpeed;
attribute float aSeed;
attribute float aSize;

varying float vAlpha;

void main() {
  vec3 pos = position;
  float speed = (0.16 + aSpeed * 0.20) * (1.0 + uAmount * 0.9);
  float fall = mod(pos.y - uTime * speed, 9.0);
  pos.y = fall;
  pos.x += sin(uTime * 0.35 + aSeed * 6.28) * (0.35 + uAmount * 0.35);
  pos.z += cos(uTime * 0.22 + aSeed * 4.71) * 0.25;

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;

  float dist = max(-mv.z, 0.1);
  gl_PointSize = clamp(aSize * uSize * uProj / dist * (1.0 + uAmount * 0.45), 1.0, 26.0);

  vAlpha = uOpacity * (0.35 + 0.65 * aSeed) * smoothstep(9.0, 3.0, fall) * smoothstep(16.0, 4.0, dist) * (1.0 + uAmount * 0.55);
}
`

export const SNOW_FRAGMENT = /* glsl */ `
precision highp float;

uniform vec3 uSnow;
varying float vAlpha;

void main() {
  vec2 p = (gl_PointCoord - 0.5) * 2.0;
  float d = length(p);
  float a = smoothstep(1.0, 0.15, d) * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uSnow, a);
}
`

