/**
 * GLSL 着色器桶文件：具体着色器按用途拆分在 ./glsl/ 下，
 * 这里统一再导出，保持既有 import 路径不变。
 *
 * - noise.ts    共享噪声片段（哈希 / 值噪声 / fBm）
 * - ink.ts      墨粒（圣诞树 / 山水 / 墨形）
 * - gold.ts     金珠灯串
 * - decor.ts    朱果、彩带等挂饰
 * - snow.ts     前景雪点
 * - ground.ts   地面
 * - mountain.ts 远山
 * - mist.ts     树后墨气
 */
export { NOISE_GLSL } from './glsl/noise'
export { INK_VERTEX, INK_FRAGMENT } from './glsl/ink'
export { GOLD_VERTEX, GOLD_FRAGMENT } from './glsl/gold'
export { DECOR_VERTEX, DECOR_FRAGMENT } from './glsl/decor'
export { SNOW_VERTEX, SNOW_FRAGMENT } from './glsl/snow'
export { GROUND_VERTEX, GROUND_FRAGMENT } from './glsl/ground'
export { MOUNTAIN_VERTEX, MOUNTAIN_FRAGMENT } from './glsl/mountain'
export { MIST_VERTEX, MIST_FRAGMENT } from './glsl/mist'
