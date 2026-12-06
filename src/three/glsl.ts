/**
 * 共享 GLSL 片段：哈希、3D 值噪声、分形噪声。
 * 所有 shader 用字符串拼装，避免运行时依赖 glsl 文件加载器。
 */

export const NOISE_GLSL = /* glsl */ `
float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float noise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash13(i + vec3(0.0, 0.0, 0.0)), hash13(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise3(p);
    p = p * 2.03 + vec3(11.3, 7.7, 5.1);
    a *= 0.5;
  }
  return v;
}

/** 两倍频 fBm：给大团墨气与雪团用，成本只有 fbm3 的一半 */
float fbm2(vec3 p) {
  float v = 0.6667 * noise3(p);
  v += 0.3333 * noise3(p * 2.03 + vec3(11.3, 7.7, 5.1));
  return v;
}
`

export const INK_VERTEX = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uProgress;
uniform float uProj;
uniform float uSize;
uniform float uOpacity;
uniform float uFormFrom;
uniform float uFormTo;
uniform float uFormMix;
uniform float uSwirl;
uniform float uSnowFall;

attribute vec3 aScatter;
attribute vec4 aScroll;
attribute vec4 aLake;
uniform float uLandscapeTime;

uniform vec3 uLandscapeView;
attribute vec4 aSeed;
attribute vec4 aBrush;
#define aSize aBrush.x
#define aTone aBrush.y
#define aAngle aBrush.z
#define aOpacity aBrush.w

attribute float aLayer;


attribute vec3 aCharm;
attribute float aTint;
attribute float aPart;
attribute vec4 aFlake;
attribute vec3 aSnow;

varying float vTone;
varying float vLayer;
varying float vAlpha;
varying float vScatter;
varying vec4 vLandscape;
varying vec4 vSeed;
varying float vRot;
varying float vTint;

${NOISE_GLSL}

/* 姜饼人挂饰：整只饼以顶上金环为轴轻轻摆荡，手臂与腿各自多晃一点，糖粉一路升起 */
vec3 charmPoint() {
  vec3 p = aCharm;
  float swing = sin(uTime * 0.62) * 0.055 + sin(uTime * 0.27 + 1.1) * 0.022;

  // 挂环固定不动，其余部位绕挂环摆荡：吊挂关系才立得住
  if (aPart > 0.5) {
    vec2 pivot = vec2(0.0, 2.36);
    vec2 rel = p.xy - pivot;
    float ang = swing * (aPart > 5.5 ? 1.2 : 1.0);
    p.xy = pivot + mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * rel;
  }

  // 手臂：以肩膀为轴，随摆荡稍微张开、收回
  if (aPart > 2.5 && aPart < 3.5) {
    float side = p.x < 0.0 ? -1.0 : 1.0;
    vec2 pivot = vec2(0.21 * side, 1.56);
    vec2 rel = p.xy - pivot;
    float ang = swing * 0.9 + sin(uTime * 0.85 + (side > 0.0 ? 1.7 : 0.0)) * 0.05;
    p.xy = pivot + mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * rel;
  }

  // 腿：脚腕轻轻来回，像挂在背包上的小挂件被走动带着晃
  if (aPart > 3.5 && aPart < 4.5) {
    float side = p.x < 0.0 ? -1.0 : 1.0;
    vec2 pivot = vec2(0.105 * side, 1.15);
    vec2 rel = p.xy - pivot;
    float ang = sin(uTime * 0.72 + (side > 0.0 ? 0.9 : 2.4)) * 0.045;
    p.xy = pivot + mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * rel;
  }

  // 糖粉：从饼身往上升，越高越散，最后化进纸里
  if (aPart > 4.5 && aPart < 5.5) {
    float rise = fract(uTime * 0.12 + aSeed.x * 0.61);
    p.y += rise * 1.15;
    p.x += sin(rise * 6.2831 + aSeed.y * 6.2831) * 0.16 * rise;
    p.z += cos(rise * 4.2 + aSeed.z * 6.2831) * 0.1 * rise;
  }
  return p;
}

/* 雪花：每片结晶绕自身轴慢慢转，整片沿着雪往下落，落到底再从顶上回来 */
vec3 snowPoint() {
  float span = 6.6;
  float seed = aFlake.w;
  float speed = 0.15 + seed * 0.24;
  float fall = mod(uTime * speed + seed * span, span) * uSnowFall;
  float y = aFlake.y - fall;
  y = y < 0.0 ? y + span : y;

  float spin = uTime * (0.4 + seed * 0.8) * (seed < 0.5 ? -1.0 : 1.0) * uSnowFall;
  float c = cos(spin);
  float s = sin(spin);
  vec3 local = aSnow;
  local.xz = mat2(c, -s, s, c) * local.xz;
  local.x += sin(uTime * 0.55 + seed * 6.2831) * 0.10 * uSnowFall;
  local.z += cos(uTime * 0.47 + seed * 4.7) * 0.08 * uSnowFall;
  local.y += sin(uTime * 0.85 + seed * 9.0) * 0.03 * uSnowFall;
  return vec3(aFlake.x + local.x, y + local.y, aFlake.z + local.z);
}

vec3 formPoint(float f) {
  if (f < 0.5) return position;
  if (f < 1.5) return charmPoint();
  return snowPoint();
}

float formWeight(float f) {
  float a = abs(uFormFrom - f) < 0.5 ? 1.0 : 0.0;
  float b = abs(uFormTo - f) < 0.5 ? 1.0 : 0.0;
  return mix(a, b, uFormMix);
}

// Decode the fitted brush, expressed in source widths, without a landscape texture.
vec4 landscapeBrush(vec4 record) {
  vec2 code = floor(record.zw * 65535.0 + 0.5);
  float sigma = exp2(floor(code.x / 64.0) / 128.0) / 8192.0;
  float ratio = mod(code.x, 64.0) / 63.0;
  float angle = floor(mod(code.y, 32768.0) / 2048.0) * 0.19634954;
  float mass = mod(code.y, 2048.0) * (2.8 / 2047.0);
  return vec4(sigma, ratio, angle, mass);
}

// Neighboring ink strokes move together. The shoreline and pagodas stay registered.
vec2 inkCurrent(vec2 uv, float tall, float time) {
  float cloudBase = mix(0.50 + 0.12 * exp(-100.0 * (uv.x-0.10)*(uv.x-0.10)), 0.46, tall);
  float wet = smoothstep(cloudBase, cloudBase + 0.14, uv.y);
  // 一道很慢的横向水汽：云团整体被带着往右上走，但幅度小到不会把笔触撕开。
  // 早先的摆幅接近 0.09 UV（上百像素），相邻笔触互相错位，云才会散成一团团絮状。
  float slow = time * 0.13;
  vec2 sweep = vec2(
    sin(slow + uv.x * 4.1 + uv.y * 5.2) - sin(uv.x * 4.1 + uv.y * 5.2),
    cos(slow * 0.82 + uv.y * 6.6 - uv.x * 2.0) - cos(uv.y * 6.6 - uv.x * 2.0)
  );
  // 细一档的洇动：墨水沿着纸纤维慢慢爬，让静止画面仍有活气
  vec2 creep = vec2(
    sin(time * 0.63 + uv.y * 15.0 + uv.x * 8.0),
    cos(time * 0.51 + uv.x * 13.0 - uv.y * 10.0)
  );
  return wet * (sweep * vec2(0.0125, 0.0072) + creep * vec2(0.0032, 0.0020));
}


void main() {
  float r = aSeed.x;

  // 分层错峰：每颗粒子有自己的启程时刻，聚散因此有层次而非齐步走
  float stagger = r * 0.40;
  float p = clamp((uProgress - stagger) / 0.60, 0.0, 1.0);
  p = p * p * (3.0 - 2.0 * p);

  float wTree = formWeight(0.0);
  float wCharm = formWeight(1.0);
  float wSnow = formWeight(2.0);

  vec3 base = mix(formPoint(uFormFrom), formPoint(uFormTo), uFormMix);
  vec3 pos = mix(base, aScatter, sin(3.14159 * p) * 0.32);

  // 中途的流体弧线：两端归零，中段最强，于是墨迹是“飘”出去而不是直线炸开
  float arc = sin(3.14159265 * p);
  vec3 n1 = vec3(
    noise3(base * 0.70 + aSeed.yzw * 9.0 + uTime * 0.06),
    noise3(base * 0.70 + aSeed.zwy * 9.0 + 13.1 + uTime * 0.06),
    noise3(base * 0.70 + aSeed.wyz * 9.0 + 27.3 + uTime * 0.06)
  ) - 0.5;
  pos += n1 * arc * (0.62 + r * 1.12);

  // 树体成形时的呼吸起伏；姜饼人与雪花有自己的动势，只保留一点墨的活气
  float calm = 1.0 - p;
  float alive = calm * mix(0.2, 1.0, wTree);
  float hNorm = clamp(base.y / 3.2, 0.0, 1.0);
  vec3 n2 = vec3(
    noise3(base * 1.60 + uTime * 0.17),
    noise3(base * 1.60 + 6.2 + uTime * 0.17),
    noise3(base * 1.60 + 11.7 + uTime * 0.17)
  ) - 0.5;
  pos += n2 * alive * 0.075;

  // ---- 静止墨流 ----
  // 一道低频行波从树根缓缓爬到树梢，墨粒沿枝打旋、起伏、错身而过。
  // 这不是均匀抖动，而是有方向的“流”：近看能看到墨在枝上慢慢游走。
  float flow = uTime * 0.34;
  // 相位由空间位置决定，同一根枝上的墨粒与挂饰才会一起流动；每颗粒子只留一点微差
  float phase = base.y * 1.55 + base.x * 0.45 + base.z * 0.35 + aSeed.x * 0.2;
  float wander = sin(flow + phase) * 0.58 + sin(flow * 0.63 + phase * 1.9 + 1.7) * 0.28;
  float amp = (0.034 + hNorm * hNorm * 0.082) * alive;
  pos.x += wander * amp;
  pos.z += cos(flow * 0.82 + phase * 1.27) * amp * 0.88;
  pos.y += sin(flow * 0.71 + phase * 0.86) * amp * 0.46;
  // 每颗粒子自己的细微游丝，不破坏整体流向
  pos.x += sin(uTime * 0.9 + aSeed.x * 6.2831) * 0.008 * alive;

  // 湿墨未干：树身纵向缓慢起伏，越靠树梢越明显
  pos.y += sin(flow * 0.5 - hNorm * 1.25) * 0.03 * alive * (0.45 + hNorm);

  // 整棵树极慢地扭转，轮廓像墨在纸上轻轻游走
  float twist = sin(flow * 0.31) * 0.026 * alive;
  float twistC = cos(twist);
  float twistS = sin(twist);
  pos.xz = mat2(twistC, -twistS, twistS, twistC) * pos.xz;

  // ---- 龙卷风 ----
  // 一指触发：越靠上转得越快，半径随高度收放，墨粒被卷成一道竖着的漩涡。
  float swirl = uSwirl * wTree * (1.0 - p * 0.7);
  if (swirl > 0.001) {
    float hh = clamp(base.y / 3.2, 0.0, 1.0);
    float ang = swirl * (uTime * (1.6 + hh * 3.6) + hh * 7.0 + aSeed.y * 6.2831);
    float sc = cos(ang);
    float ss = sin(ang);
    pos.xz = mat2(sc, -ss, ss, sc) * pos.xz;
    pos.xz *= 1.0 + swirl * (0.18 - hh * 0.22);
    pos.y += swirl * sin(uTime * 1.2 + hh * 9.0 + aSeed.z * 6.2831) * 0.07;
  }

  // 散开后的缓慢漂浮
  float drift = p;
  vec3 n3 = vec3(
    noise3(pos * 0.40 + uTime * 0.05 + aSeed.xyz * 3.0),
    noise3(pos * 0.40 + 8.3 + uTime * 0.05 + aSeed.xyz * 3.0),
    noise3(pos * 0.40 + 17.1 + uTime * 0.05 + aSeed.xyz * 3.0)
  ) - 0.5;
  pos += n3 * drift * (0.35 + r * 0.45);
  pos.y += sin(uTime * 0.28 + r * 6.2831) * 0.07 * drift;

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;

  float dist = max(-mv.z, 0.1);
  // 墨在纸里一呼一吸：笔肚大小轻微涨落，让静止画面保持“活着”
  float breathe = 1.0 + 0.055 * sin(uTime * 0.55 + aSeed.w * 6.2831) * calm;
  float idlePulse = breathe;
  if (aLayer > 1.5 && aLayer < 2.5) {
    idlePulse *= 1.0 + 0.12 * sin(uTime * 0.5 + aSeed.w * 6.2831);
  }
  // 大团墨云 / 淡墨晕限制屏幕尺寸：它们负责铺墨，不该用几百像素的透明大点吃掉填充率
  float maxSize = 220.0;
  if (aLayer > 1.5 && aLayer < 2.5) maxSize = 120.0;
  else if (aLayer > 3.5) maxSize = 132.0;
  // 姜饼人与雪花是“形”，不该被湿墨大点糊成一团：收紧单点尺寸
  if (wSnow > 0.5) maxSize = min(maxSize, 22.0);
  else if (wCharm > 0.5) maxSize = min(maxSize, 46.0);
  // 雪花只取细小的一笔，密集的点会把六角结晶糊成一块
  float sizeBase = mix(aSize, min(aSize, 0.06), wSnow);
  // 姜饼人同理：树上的淡墨晕 / 墨云单点能到 0.9，原样搬过来会把饼身糊成一块橙色色块，
  // 所以这里把过大的笔触压成小点，让饼干保留水墨的笔痕与糖霜细节
  sizeBase = mix(sizeBase, min(sizeBase, 0.066), wCharm);
  float formSize = mix(1.0, 0.85, wCharm) * mix(1.0, 0.7, wSnow);
  gl_PointSize = clamp(sizeBase * uSize * idlePulse * uProj / dist * formSize, 1.0, maxSize);

  // Destinations belong to these same vertices in every frame, including on reversal.
  float aspect = projectionMatrix[1][1] / projectionMatrix[0][0];
  const float wideRatio = 1942.0 / 809.0;
  const float tallRatio = 941.0 / 1672.0;
  float t = uLandscapeTime;
  vec2 wideUV = aScroll.xy + inkCurrent(aScroll.xy, 0.0, t);
  vec2 destination = (wideUV - 0.5) * vec2(2.0, 2.0 * aspect / wideRatio);
  vec4 brush = landscapeBrush(aScroll);
  float sourceWidth = 1.0;
  float red = step(0.5, aScroll.w);
  vec2 anchor = aScroll.xy;
  float shore = 0.31;
  if (aspect < 1.0) {
    vec2 tallUV = aLake.xy + inkCurrent(aLake.xy, 1.0, t);
    float fit = min(1.0, tallRatio / aspect);
    vec2 tall = (tallUV - 0.5) * 2.0 * vec2(fit, fit * aspect / tallRatio);
    float phase = sin(t * 0.085);
    float visit = smoothstep(0.42, 0.94, abs(phase));
    float districtWidth = 0.76 * wideRatio / aspect;
    vec2 district = (wideUV - vec2(0.5 + 0.36 * phase, 0.5))
                  * 2.0 * vec2(districtWidth, 0.76);
    destination = mix(tall, district, visit);
    vec4 lakeBrush = landscapeBrush(aLake);
    brush.z = lakeBrush.z + (mod(brush.z - lakeBrush.z + 1.570796, 3.141593) - 1.570796) * visit;
    brush.xyw = mix(lakeBrush.xyw, brush.xyw, visit);
    sourceWidth = mix(fit, districtWidth, visit);
    red = mix(step(0.5, aLake.w), red, visit);
    anchor = mix(aLake.xy, anchor, visit);
    shore = mix(0.375, shore, visit);
  }
  destination += (anchor.y - 0.35) * uLandscapeView.xy;
  destination *= uLandscapeView.z;
  gl_Position.xy = mix(gl_Position.xy, destination * gl_Position.w, p);
  gl_Position.z *= 1.0 - p;

  float viewportWidth = 2.0 * uProj * aspect / projectionMatrix[1][1];
  float sigma = brush.x * viewportWidth * sourceWidth * uLandscapeView.z;
  vec2 radii = sigma * vec2(1.0, brush.y);
  // Integrate subpixel roof lines instead of inflating them into fuzzy dots.
  vec2 filtered = sqrt(radii*radii + vec2(0.12));
  // 亚像素补偿只赔一点点：细笔本来就只有一两个像素宽，若按面积比全额扣墨，
  // 屋檐、桥栏这些靠细笔立住的线会一起变淡，画面只剩软塌塌的一片。
  float mass = brush.w * clamp(radii.x * radii.y / (filtered.x * filtered.y), 0.8, 1.0);
  float veil = exp(-pow(abs(anchor.y - shore) / 0.083, 2.0));
  mass *= 1.0 - 0.29 * veil * smoothstep(0.4, 0.96, sin(t * 0.27 - anchor.x * 8.0));
  float spriteSize = max(1.1, 5.2 * filtered.x);
  gl_PointSize = mix(gl_PointSize, spriteSize, p);
  vLandscape = vec4(mass, red, brush.z, filtered.x / filtered.y);

  vTone = mix(aTone, max(aTone, 0.72), wCharm * 0.9);
  vTone = mix(vTone, 0.86, wSnow);
  // 雪花用细针笔法，结晶才是干净的短笔，而不是一团团墨云
  vLayer = mix(aLayer, 1.0, wSnow);
  vScatter = p;
  vSeed = aSeed;
  vRot = aAngle + (r - 0.5) * 0.9 + uTime * 0.02 * (r - 0.5);
  // 姜饼人按部位取姜黄 / 朱 / 金 / 纸白；雪花整体是一种偏冷的雪白（4），靠墨边立住轮廓
  vTint = mix(mix(0.0, aTint, wCharm), 4.0, wSnow);

  float far = smoothstep(8.0, 20.0, dist);
  float shimmer = 0.9 + 0.1 * sin(uTime * 0.62 + aSeed.w * 6.2831 + aSeed.y * 2.0);
  vAlpha = aOpacity * uOpacity * (1.0 - far * 0.9) * mix(1.0, shimmer, calm);
  // 换了墨形之后，粒子里还带着树各层的浓淡；这里把姜饼人 / 雪花提亮，让形立住
  vAlpha *= mix(1.0, 1.45, wCharm) * mix(1.0, 1.5, wSnow);

  // 糖粉越往上越淡，飘到顶时化进纸里
  if (aPart > 4.5 && aPart < 5.5) {
    float rise = fract(uTime * 0.10 + aSeed.x * 0.61);
    vAlpha *= mix(1.0, (1.0 - rise) * 1.2, wCharm);
  }
  // 雪花要压得住淡墨的薄，才看得清结晶
  vAlpha *= mix(1.0, 1.3, wSnow);
}
`

export const INK_FRAGMENT = /* glsl */ `
precision highp float;

uniform vec3 uInk;
uniform vec3 uWarm;
uniform vec3 uRed;
uniform vec3 uGold;
uniform vec3 uPaper;
uniform vec3 uGinger;
uniform float uTime;

varying float vTone;
varying float vLayer;
varying float vAlpha;
varying float vScatter;
varying vec4 vLandscape;
varying vec4 vSeed;
varying float vRot;
varying float vTint;

${NOISE_GLSL}

void main() {
  // Wet brush footprints overlap into ink masses; an empty region is simply paper.
  float density = 0.0;
  vec3 pigment = vec3(0.0);
  if (vScatter > 0.001) {
    float angle = vLandscape.z;
    vec2 offset = gl_PointCoord - 0.5;
    vec2 local = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * offset;
    local *= vec2(5.2, 5.2 * vLandscape.w);
    float r = length(local);
    // 一笔落纸：平一点的笔肚 + 收得住的锋。指数 2.4 的高斯比原来的 2.0 更「结」，
    // 六成墨留在芯里，裙边只有原来的一半 —— 裙边叠几千层就是糊住画面的那层灰纱。
    float rr = r * r;
    float body = exp(-0.5 * pow(rr, 1.2));
    // 纸吸水的洇痕：很淡、略宽，接住笔锋，墨才不会硬切在纸上（晕染感）
    float halo = exp(-0.34 * rr) * (1.0 - smoothstep(1.95, 2.60, r));
    float deposit = (body + 0.13 * halo) * 0.974;
    // Optical depth reproduces transparent ink pooling in overlapping brushstrokes.
    density = 1.0 - exp(-vLandscape.x * deposit);
    // 纸要干净：极淡的一层墨雾会整片抬高底色，留白就不亮了。
    density = max(density - 0.012, 0.0) * 1.012;

    // 淡墨在宣纸上是暖灰褐，浓墨才偏冷黑；墨色随浓淡走，画面才有层次。
    // 但只许偏一点点：墨色一浅，整幅就浮起来 —— 变浅的应该是墨的浓淡，不是墨本身。
    float thin = 1.0 - smoothstep(0.10, 0.55, density);
    vec3 wash = mix(vec3(0.155, 0.142, 0.126), vec3(0.255, 0.222, 0.182), thin * 0.55);
    pigment = mix(wash, vec3(0.43, 0.13, 0.09), vLandscape.y);

    if (vScatter >= 0.999) {
      if (density < 0.003) discard;
      gl_FragColor = vec4(pigment, density);
      return;
    }
  }


  vec2 uv = gl_PointCoord - 0.5;
  float c = cos(vRot);
  float s = sin(vRot);
  vec2 p = mat2(c, -s, s, c) * (uv * 2.0);
  float seed = vSeed.y * 37.0 + vSeed.z * 11.0;

  float alpha = 0.0;
  float edge = 0.0;
  float wet = 0.0;

  if (vLayer < 0.5) {
    // 主笔触：湿墨长笔，中段饱满、两头收锋；边缘积墨，笔外洇开一圈水痕，笔内有飞白。
    vec2 q = vec2(p.x * 0.58, p.y * 1.72);
    float taper = mix(0.7, 1.0, smoothstep(0.0, 0.55, abs(q.y)));
    float n = fbm3(vec3(q * 2.4, seed));
    float d = length(vec2(q.x / taper, q.y)) + (n - 0.5) * 0.46;
    float body = smoothstep(1.02, 0.16, d);
    float rim = smoothstep(0.52, 0.84, d) * (1.0 - smoothstep(0.9, 1.12, d));
    float bleed = smoothstep(1.9, 0.45, d + (n - 0.5) * 0.8) * 0.10;
    float halo = exp(-d * d * 2.2) * 0.05;
    float streak = noise3(vec3(p.x * 9.0 + seed, p.y * 2.4 - seed, 4.0));
    float fly = smoothstep(0.26, 0.66, streak);
    float gran = noise3(vec3(uv * 11.0, seed + 2.0));
    alpha = body * mix(0.22, 0.72, fly) * (0.82 + 0.28 * gran) + bleed + halo + rim * 0.1;
    edge = max(rim, body * 0.24);
    wet = bleed + halo * 1.4;
  } else if (vLayer < 1.5) {
    // 细针：短促、略带方向的松针墨点，末端收锋，边缘有一点洇开
    vec2 q = vec2(p.x * 0.92, p.y * 1.52);
    float d = length(q);
    float n = noise3(vec3(p * 3.4, seed + 2.0));
    float body = smoothstep(1.16, 0.02, d + (n - 0.5) * 0.58);
    float streak = noise3(vec3(p.x * 7.0 + seed, p.y * 3.0, 8.0));
    alpha = body * mix(0.24, 0.72, smoothstep(0.2, 0.7, streak));
    alpha += smoothstep(1.5, 0.66, d) * 0.06;
    edge = smoothstep(0.5, 0.9, d) * 0.6;
    wet = smoothstep(1.4, 0.7, d) * 0.05;
  } else if (vLayer < 2.5) {
    // 墨云：大团湿墨，边缘被水化开，中心有一点透气的淡墨
    float d = length(p);
    float n = fbm2(vec3(p * 2.3, seed + 5.0));
    float body = smoothstep(1.14, 0.0, d + (n - 0.5) * 0.56);
    float rim = smoothstep(0.58, 0.9, d) * (1.0 - smoothstep(0.9, 1.14, d));
    alpha = body * 0.2 + rim * 0.09 + exp(-d * d * 1.9) * 0.04;
    edge = rim;
    wet = body * 0.3;
  } else if (vLayer < 3.5) {
    // 枝干：更长、更深的收锋线，撑起树的骨架；墨线两侧也留一点水汽
    vec2 q = vec2(p.x * 0.24, p.y * 2.05);
    float taper = mix(0.62, 1.0, smoothstep(0.0, 0.6, abs(q.y)));
    float d = length(vec2(q.x / taper, q.y));
    float n = noise3(vec3(p * 4.0, seed + 7.0));
    float bleed = smoothstep(1.35, 0.8, d) * 0.05;
    alpha = smoothstep(1.02, 0.05, d) * 0.8 * (0.84 + 0.24 * n) + bleed;
    edge = smoothstep(0.65, 1.0, d);
    wet = bleed;
  } else {
    // 淡墨晕：大面积湿墨铺底，边缘由水痕化开，给树身罩一层墨气
    float d = length(p);
    float n = fbm2(vec3(p * 2.2, seed + 9.0));
    float body = smoothstep(1.22, 0.0, d + (n - 0.5) * 0.7);
    float rim = smoothstep(0.54, 0.9, d) * (1.0 - smoothstep(0.92, 1.16, d));
    alpha = body * 0.115 + rim * 0.05 + exp(-d * d * 1.6) * 0.03;
    edge = rim;
    wet = body * 0.6;
  }

  // 纸纤维吃墨不匀：颗粒让墨面有干湿层次，而不是一团均匀的灰
  float grain = noise3(vec3(p * 7.0, seed + uTime * 0.012));
  float a = alpha * vAlpha * mix(0.38, 0.92, vTone);
  a *= 0.86 + 0.3 * grain;
  // 湿墨在纸纤维间缓慢渗开，透明度有极轻的呼吸
  a *= 0.94 + 0.06 * sin(uTime * 0.4 + vSeed.w * 6.2831);
  // 散开时墨色变轻：墨烟是稀的，不该像一整块黑雾压住纸面
  a *= mix(1.0, 0.68, vScatter);
  a *= 0.84;

  // 纸白雪花：淡墨层本身太薄，这里把它提起来，让结晶在纸面上立得住
  if (vTint > 3.5 && vTint < 4.5) {
    a = clamp(a * 3.4 + 0.14, 0.0, 0.96);
  } else if (vTint > 4.5) {
    // 姜饼：饼干要够实才压得住淡墨的薄，但不能糊成一块实色 —— 留出笔痕与纸纹
    a = clamp(a * 1.12 + 0.02, 0.0, 0.95);
  } else if (vTint > 0.5) {
    a = clamp(a * 1.5, 0.0, 0.97);
  }
  a = clamp(a, 0.0, 0.97);


  // 墨色混入纸纤维的暖褐，而不是屏幕纯黑；边缘与积墨处更深，洇开处偏暖
  float warmth = clamp(
    0.05 + vTone * 0.27 + (vSeed.z - 0.5) * 0.08 + edge * 0.05 + wet * 0.12,
    0.0,
    0.68
  );
  vec3 col = mix(uInk, uWarm, warmth);
  col = mix(col, uInk, edge * 0.22);

  // 姜饼人与雪花各自换色：姜黄饼干、朱红蝴蝶结、金色挂环与糖豆、纸白糖霜 / 雪
  if (vTint > 0.5 && vTint < 1.5) {
    col = mix(uRed, uInk, 0.16 + edge * 0.32);
  } else if (vTint >= 1.5 && vTint < 2.5) {
    col = mix(uGold, uPaper, edge * 0.4);
  } else if (vTint >= 2.5 && vTint < 3.5) {
    col = mix(uPaper, uInk, 0.12 + edge * 0.5);
    col = mix(col, uWarm, wet * 0.18);
  } else if (vTint >= 3.5 && vTint < 4.5) {
    // 雪白带一点冷灰，纸面上才看得见；边缘压墨，像用淡墨勾出来的结晶
    col = mix(vec3(0.80, 0.82, 0.81), uInk, 0.22 + edge * 0.46);
    col = mix(col, uPaper, 0.12 + wet * 0.2);
  } else if (vTint >= 4.5) {
    // 姜饼：烤过的暖黄饼干，边缘略深（烤色），糖霜与水痕处提亮；
    // 再掺一点墨与纸纤维的暖褐，让饼干仍是「水墨里的一笔」，而不是一块实色贴图
    col = mix(uGinger, uGold, edge * 0.28 + wet * 0.14);
    col = mix(col, uWarm, 0.16 + (1.0 - vTone) * 0.12);
    col = mix(col, uPaper, clamp(wet * 0.42 + edge * 0.18, 0.0, 0.38));
  }

  float opacity = mix(a, density, vScatter);
  if (opacity < 0.003) discard;
  gl_FragColor = vec4(mix(col, pigment, vScatter), opacity);
}
`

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
