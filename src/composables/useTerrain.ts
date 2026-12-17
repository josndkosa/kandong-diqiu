/**
 * useTerrain —— 实验室 2「等高线地形」的同源地形数学模型
 *
 * 2D 等高线图、3D 山体、剖面图与选址判题全部从这里取数：
 * 同一个 elevationAt(u, v) 既是 Marching Squares 提取等高线的输入，
 * 也是 3D 网格顶点高度与剖面采样的来源，所以 2D 与 3D 不会各画各的。
 *
 * 坐标系：归一化平面域 u, v ∈ [-1, 1]，1 个单位 = 1000 m，地图为 2000 m × 2000 m；
 * u 向东为正，v 向北为正；海拔单位为米。
 *
 * 地形是专为高中地理教学构造的解析函数（光滑可微），不是真实 DEM：
 *   基底缓倾斜平原 + 东西向主山脉（北坡陡、南坡缓，双峰夹鞍部）
 *   + 主峰南坡向南伸出的山脊 + 自鞍部向南切出的山谷（上游宽谷、下游峡口）
 */

/* ================= 尺度与等高线常量 ================= */

/** 模拟地图边长（米） */
export const WORLD_SIZE_M = 2000
/** 1 个归一化单位对应的米数 */
export const HALF_SIZE_M = WORLD_SIZE_M / 2
/** 等高距（米） */
export const CONTOUR_INTERVAL = 25
/** 计曲线间隔（米）：100 / 200 / 300 / 400 / 500 m 加粗并标高程数字 */
export const INDEX_INTERVAL = 100
/** 全部等高线层级（首曲线 + 计曲线） */
export const CONTOUR_LEVELS: readonly number[] = Array.from(
  { length: 21 },
  (_, index) => 50 + index * CONTOUR_INTERVAL,
)
/** 计曲线层级 */
export const INDEX_LEVELS: readonly number[] = [100, 200, 300, 400, 500]
/** Marching Squares 与 3D 网格共用的分段数（同一张高程网格） */
export const DEFAULT_GRID = 132
/** 水位切片滑杆上限（米） */
export const WATER_LEVEL_MAX = 580

export interface UV {
  u: number
  v: number
}

/** 实验室 2 的三种交互模式 */
export type TerrainMode = 'explore' | 'profile' | 'challenge'

/* ================= 基础数学工具 ================= */

const DEG = 180 / Math.PI

function gauss(x: number, sigma: number): number {
  return Math.exp(-(x * x) / (2 * sigma * sigma))
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** 黄金分割搜索：在 [lo, hi] 上求 f 的极小值点 */
function goldenMin(f: (x: number) => number, lo: number, hi: number, rounds = 46): number {
  const k = (Math.sqrt(5) - 1) / 2
  let a = lo
  let b = hi
  let c = b - k * (b - a)
  let d = a + k * (b - a)
  let fc = f(c)
  let fd = f(d)
  for (let i = 0; i < rounds; i++) {
    if (fc < fd) {
      b = d
      d = c
      fd = fc
      c = b - k * (b - a)
      fc = f(c)
    } else {
      a = c
      c = d
      fc = fd
      d = a + k * (b - a)
      fd = f(d)
    }
  }
  return (a + b) / 2
}

function goldenMax(f: (x: number) => number, lo: number, hi: number, rounds = 46): number {
  return goldenMin((x) => -f(x), lo, hi, rounds)
}

/* ================= 教学地形函数 ================= */

/* ---- 基底：北高南低的缓倾斜平原（让南坡更缓、北坡更陡） ---- */
const BASE_LEVEL = 40
const BASE_TILT_V = 6
const BASE_TILT_U = 3

/* ---- 主山脉：一条东西向山脊线，线上叠两座山峰与中间的连接段 ---- */
const CREST_V = 0.36
const CREST_WAVE = 0.035
/** 北坡（陡）横向衰减尺度 / 南坡（缓）横向衰减尺度，单位：归一化长度 */
const SIGMA_NORTH = 0.2
const SIGMA_SOUTH = 1.15
/** 南北陡缓过渡带宽 */
const CREST_BLEND = 0.07
/** 东西内外侧过渡带宽 */
const CREST_U_BLEND = 0.05
/**
 * 两座山峰：朝鞍部的一侧（内侧）收得快，外侧放缓，
 * 于是“陡”集中在北坡与两峰之间的内坡，“缓”落在南坡与东西两翼。
 */
const PEAK_MAIN = { u: -0.3, amp: 498.5, sigmaInner: 0.2, sigmaOuter: 0.9, outer: -1 }
const PEAK_SECOND = { u: 0.38, amp: 398.1, sigmaInner: 0.2, sigmaOuter: 0.9, outer: 1 }
const PEAK_LINK = { u: 0.04, amp: 81.5, sigma: 0.22 }

/* ---- 山脊：自西峰沿南坡中线向南伸出的一条凸起脊线（末端是向南凸出的鼻） ---- */
const RIDGE_TOP_V = -0.15
const RIDGE_END_V = -0.75
const RIDGE_DU = 0
const RIDGE_HEIGHT = 60
const RIDGE_SIGMA = 0.075

/* ---- 山谷：自鞍部南侧向高处切入，向南经宽谷、峡口流出图外 ---- */
const VALLEY_HEAD_V = 0.22
const VALLEY_HEAD_RAMP = 0.14
const VALLEY_FLOOR_HEAD = 300
const VALLEY_FLOOR_SLOPE = 150
const BASIN_V = -0.22
const BASIN_DEPTH = 25
const BASIN_SIGMA = 0.14
const GORGE_V = -0.42
const SILL_RISE = 26
const SILL_SIGMA = 0.06

/* ---- 峡口两侧夹峙的山嘴（带缺口的一道横向凸起） ---- */
const RIM_HEIGHT = 75
const RIM_SIGMA_V = 0.12
const RIM_NOTCH_SIGMA = 0.05
const RIM_SPAN_SIGMA = 0.13

/** 山脊线（主山脉脊线）的 v 坐标 */
function crestLineV(u: number): number {
  return CREST_V + CREST_WAVE * Math.sin(u * 2.4 + 0.4)
}

/** 单座山峰沿山脊线方向的贡献：内侧（朝鞍部）窄而陡，外侧宽而缓 */
function peakTerm(u: number, peak: typeof PEAK_MAIN | typeof PEAK_SECOND): number {
  const du = u - peak.u
  const outer = 0.5 + 0.5 * Math.tanh((du * peak.outer) / CREST_U_BLEND)
  const sigma = peak.sigmaInner + (peak.sigmaOuter - peak.sigmaInner) * outer
  return peak.amp * Math.exp(-(du * du) / (2 * sigma * sigma))
}

/** 山脊线上的相对高度：双峰 + 连接段 */
function crestHeight(u: number): number {
  return (
    peakTerm(u, PEAK_MAIN) + peakTerm(u, PEAK_SECOND) + PEAK_LINK.amp * gauss(u - PEAK_LINK.u, PEAK_LINK.sigma)
  )
}

/** 垂直山脊线方向的剖面：北侧短而陡，南侧长而缓 */
function crossProfile(d: number): number {
  const south = 0.5 - 0.5 * Math.tanh(d / CREST_BLEND)
  const sigma = SIGMA_NORTH + (SIGMA_SOUTH - SIGMA_NORTH) * south
  return Math.exp(-(d * d) / (2 * sigma * sigma))
}

/** 山脊（支脊）轴线的 u 坐标 */
function ridgeAxisU(v: number): number {
  return PEAK_MAIN.u - (RIDGE_DU * (RIDGE_TOP_V - v)) / (RIDGE_TOP_V - RIDGE_END_V)
}

function ridgeAt(u: number, v: number): number {
  const t = (RIDGE_TOP_V - v) / (RIDGE_TOP_V - RIDGE_END_V)
  // 脊线从主峰南坡约 500 m 处才逐渐凸起，保证主峰仍是真正的最高点
  const amp = RIDGE_HEIGHT * smoothstep(0, 1, t)
  return amp * gauss(u - ridgeAxisU(v), RIDGE_SIGMA)
}

/** 山谷轴线的 u 坐标 */
function valleyAxisU(v: number): number {
  return 0.13 + 0.045 * Math.sin((v - 0.1) * 2.6) + 0.03 * v
}

/** 山谷谷底高程：自源头向南下降，宽谷处下凹成洼地，峡口处略抬成门槛 */
function valleyFloor(v: number): number {
  return (
    VALLEY_FLOOR_HEAD -
    VALLEY_FLOOR_SLOPE * (0.2 - v) -
    BASIN_DEPTH * gauss(v - BASIN_V, BASIN_SIGMA) +
    SILL_RISE * gauss(v - GORGE_V, SILL_SIGMA)
  )
}

/** 山谷半宽：上游窄、宽谷处展宽、峡口处收窄 */
function valleyWidth(v: number): number {
  const basin = smoothstep(-0.37, -0.25, v) * (1 - smoothstep(-0.22, 0.1, v))
  return (
    0.06 +
    0.11 * basin -
    0.014 * gauss(v - GORGE_V, 0.04) +
    0.03 * smoothstep(-0.5, -1.0, v)
  )
}

/** 山谷切割强度：源头为 0，向下游渐强到 1 */
function valleyStrength(v: number): number {
  return smoothstep(VALLEY_HEAD_V, VALLEY_HEAD_V - VALLEY_HEAD_RAMP, v)
}

function rimAt(u: number, v: number): number {
  const du = u - valleyAxisU(GORGE_V)
  return (
    RIM_HEIGHT *
    gauss(v - GORGE_V, RIM_SIGMA_V) *
    (1 - gauss(du, RIM_NOTCH_SIGMA)) *
    gauss(du, RIM_SPAN_SIGMA)
  )
}

/** 未切谷前的地表（基底 + 主山脉 + 山脊 + 峡口山嘴） */
function massifAt(u: number, v: number): number {
  const base = BASE_LEVEL + BASE_TILT_V * v + BASE_TILT_U * u
  const crest = crestHeight(u) * crossProfile(v - crestLineV(u))
  return base + crest + ridgeAt(u, v) + rimAt(u, v)
}

/**
 * 山谷在谷线处切掉的深度（米）：未切谷前的谷线地表 − 谷底高程。
 * 深度只随 v 变化，所以谷形两侧对称，不会把谷肩以外的高坡一起削掉。
 */
function valleyDepth(v: number): number {
  return Math.max(0, massifAt(valleyAxisU(v), v) - valleyFloor(v))
}

/**
 * 山谷在该点切掉的深度（米）：只在谷线附近大于 0
 */
export function valleyCarveAt(u: number, v: number): number {
  const d = (u - valleyAxisU(v)) / valleyWidth(v)
  return valleyDepth(v) * valleyStrength(v) * Math.exp(-0.5 * d * d)
}

/* ================= 自然山脊微起伏（确定性 ridged fBm） ================= */

/** 起伏幅度上限（米）：斜坡与高脊处约 ±18~26 m */
const NOISE_AMPLITUDE = 28
/** 基础频率：一层起伏约覆盖 400 m，四层叠加后最小波长约 110 m */
const NOISE_BASE_FREQ = 2.6
/** 噪声种子：固定值保证每次刷新地形完全一致 */
const NOISE_SEED = 20261215
/** ridged 值的中轴，用来把 [0, 1] 的脊状噪声扳成有正有负 */
const RIDGE_CENTER = 0.52

/** 32 位整数哈希：同一 (ix, iy, seed) 永远返回同一个 [0, 1) 值 */
function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

function fadeS(t: number): number {
  return t * t * (3 - 2 * t)
}

/** 平滑值噪声：格点哈希 + 三次淡入插值，返回 [0, 1] */
function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = fadeS(x - ix)
  const fy = fadeS(y - iy)
  const n00 = hash2(ix, iy, NOISE_SEED)
  const n10 = hash2(ix + 1, iy, NOISE_SEED)
  const n01 = hash2(ix, iy + 1, NOISE_SEED)
  const n11 = hash2(ix + 1, iy + 1, NOISE_SEED)
  const bottom = n00 + (n10 - n00) * fx
  const top = n01 + (n11 - n01) * fx
  return bottom + (top - bottom) * fy
}

/**
 * 4 层 ridged fBm：先做轻微域扭曲，再让每层绕原点旋转一个固定角度，
 * 于是脊线方向逐层错开，不会出现规则的方格纹；返回值 [0, 1]，脊线附近接近 1。
 */
function ridgedFbm(u: number, v: number): number {
  const wx = (valueNoise(u * 1.7 + 3.1, v * 1.7 - 1.4) - 0.5) * 0.34
  const wy = (valueNoise(u * 1.7 - 2.3, v * 1.7 + 4.7) - 0.5) * 0.34
  const x = u + wx
  const y = v + wy
  let sum = 0
  let norm = 0
  let amp = 1
  let freq = NOISE_BASE_FREQ
  for (let layer = 0; layer < 4; layer++) {
    const angle = 0.62 * layer + 0.35
    const ca = Math.cos(angle)
    const sa = Math.sin(angle)
    const n = valueNoise(x * ca * freq - y * sa * freq + layer * 17.3, x * sa * freq + y * ca * freq - layer * 9.1)
    const ridged = 1 - Math.abs(n * 2 - 1)
    sum += amp * ridged * ridged
    norm += amp
    amp *= 0.42
    freq *= 1.8
  }
  return sum / norm
}

/** 鞍部锚点：只用解析山体求，不反过来依赖含噪声的高程，避免循环依赖 */
const SADDLE_ANCHOR: UV = (() => {
  const u = goldenMin((x) => massifAt(x, crestLineV(x)), PEAK_MAIN.u + 0.03, PEAK_SECOND.u - 0.03)
  return { u, v: crestLineV(u) }
})()

/** 峡口锚点 */
const GORGE_ANCHOR: UV = { u: valleyAxisU(GORGE_V), v: GORGE_V }

/**
 * 教学安全衰减：在鞍部中心、峡口、山谷谷底中心线与支脊脊线上把起伏压平，
 * 让“主峰 > 次峰 > 鞍部”“凸高为谷、凸低为脊”和口袋形洼地 / 峡口的高低关系不被噪点破坏。
 */
function noiseDamping(u: number, v: number): number {
  let weight = 1
  weight *= 1 - 0.9 * gauss(Math.hypot(u - SADDLE_ANCHOR.u, v - SADDLE_ANCHOR.v), 0.085)
  weight *= 1 - 0.84 * gauss(Math.hypot(u - GORGE_ANCHOR.u, v - GORGE_ANCHOR.v), 0.075)

  const acrossValley = (u - valleyAxisU(v)) / 0.075
  weight *= 1 - 0.8 * Math.exp(-0.5 * acrossValley * acrossValley)

  const acrossRidge = (u - ridgeAxisU(v)) / 0.055
  const ridgeBand = smoothstep(-0.85, -0.62, v) * (1 - smoothstep(0.02, 0.14, v))
  weight *= 1 - 0.55 * ridgeBand * Math.exp(-0.5 * acrossRidge * acrossRidge)

  // 图幅边缘柔和收敛，避免边界出现突兀的锯齿状切口
  const edge = Math.max(Math.abs(u), Math.abs(v))
  weight *= 1 - 0.6 * smoothstep(0.86, 1, edge)
  return Math.max(0.04, weight)
}

/**
 * 自然山脊起伏（米）：
 * 用 ridged fBm 重映射成“脊凸 / 沟凹”，并按基底高差加权——平原上很轻、山体上较明显，
 * 同时乘教学安全衰减，保证关键判读部位不被噪点搅乱。
 */
function naturalReliefAt(u: number, v: number, base: number): number {
  const ridged = ridgedFbm(u, v)
  const upward = Math.max(0, ridged - RIDGE_CENTER) / (1 - RIDGE_CENTER)
  const downward = Math.max(0, RIDGE_CENTER - ridged) / RIDGE_CENTER
  const shaped = upward - downward
  const elevationWeight = 0.28 + 0.72 * smoothstep(80, 320, base)
  return NOISE_AMPLITUDE * shaped * elevationWeight * noiseDamping(u, v)
}

/** 诊断用：单独取“自然山脊起伏”这一项（米），供数值自检核对幅度 */
export function reliefNoiseAt(u: number, v: number): number {
  return naturalReliefAt(u, v, massifAt(u, v) - valleyCarveAt(u, v))
}

/**
 * 教学地形高度函数：2D 等高线、3D 山体、剖面与判题的唯一高程来源。
 * 解析山体（基底 + 双峰 + 山脊 + 切谷）再叠加确定性的自然山脊起伏。
 * @param u 东西向归一化坐标，[-1, 1]，向东为正
 * @param v 南北向归一化坐标，[-1, 1]，向北为正
 * @returns 海拔（米）
 */
export function elevationAt(u: number, v: number): number {
  const base = massifAt(u, v) - valleyCarveAt(u, v)
  return base + naturalReliefAt(u, v, base)
}

/* ================= 基础地形计算工具 ================= */

export interface Slope {
  /** 坡度（度） */
  degrees: number
  /** 坡度（百分比：升高 / 水平距离 × 100） */
  percent: number
}

const GRADIENT_EPS = 1e-3

/** 中心差分求梯度（米 / 归一化单位，1 单位 = 1000 m） */
export function gradientAt(u: number, v: number): { dhdu: number; dhdv: number } {
  const dhdu = (elevationAt(u + GRADIENT_EPS, v) - elevationAt(u - GRADIENT_EPS, v)) / (2 * GRADIENT_EPS)
  const dhdv = (elevationAt(u, v + GRADIENT_EPS) - elevationAt(u, v - GRADIENT_EPS)) / (2 * GRADIENT_EPS)
  return { dhdu, dhdv }
}

/** 真实坡度：中心差分取梯度，再按 1 单位 = 1000 m 换算 */
export function slopeAt(u: number, v: number): Slope {
  const { dhdu, dhdv } = gradientAt(u, v)
  const rise = Math.hypot(dhdu, dhdv) / HALF_SIZE_M
  return { degrees: Math.atan(rise) * DEG, percent: rise * 100 }
}

export type SlopeClass = 'steep' | 'moderate' | 'gentle'

/** 坡度分级：≥ 25° 陡坡，≤ 15° 缓坡，其余中等 */
export function classifySlope(degrees: number): SlopeClass {
  if (degrees >= 25) return 'steep'
  if (degrees <= 15) return 'gentle'
  return 'moderate'
}

export function slopeClassLabel(kind: SlopeClass): string {
  if (kind === 'steep') return '陡坡'
  if (kind === 'gentle') return '缓坡'
  return '中等坡度'
}

/**
 * 地形位置指数：周边一圈（8 点）的平均海拔 − 该点海拔。
 * > 0 表示该点比周边低（汇水、谷地），< 0 表示比周边高（山脊、山顶）。
 */
export function reliefAt(u: number, v: number, radius = 0.12): number {
  const elevation = elevationAt(u, v)
  let sum = 0
  for (let k = 0; k < 8; k++) {
    const angle = (k * Math.PI) / 4
    sum += elevationAt(u + radius * Math.cos(angle), v + radius * Math.sin(angle))
  }
  return sum / 8 - elevation
}

/** 两点间水平距离（米） */
export function distanceM(a: UV, b: UV): number {
  return Math.hypot(a.u - b.u, a.v - b.v) * HALF_SIZE_M
}

export interface ProfileSample {
  /** 距起点的水平距离（米） */
  distance: number
  /** 海拔（米） */
  elevation: number
  u: number
  v: number
  /** 剖面线在该点的坡度（度）：沿线方向的高程变化率，不是地面最大坡度 */
  slopeDeg: number
}

export interface TerrainProfile {
  from: UV
  to: UV
  /** 剖面线水平长度（米） */
  length: number
  samples: ProfileSample[]
  startElevation: number
  endElevation: number
  maxElevation: number
  maxPoint: ProfileSample
  minElevation: number
  minPoint: ProfileSample
  /** 沿线各采样点坡度的算术平均（度） */
  avgSlopeDeg: number
  /** 沿线各采样点坡度的最大值（度） */
  maxSlopeDeg: number
  avgSlopePercent: number
  maxSlopePercent: number
}

/** 沿任意线段采样距离、海拔与坡度（坡度取剖面线自身的高程变化率） */
export function sampleProfile(p1: UV, p2: UV, steps = 120): TerrainProfile {
  const du = p2.u - p1.u
  const dv = p2.v - p1.v
  const length = Math.hypot(du, dv) * HALF_SIZE_M
  if (length < 1e-6) {
    // 起终点重合：返回坡度为 0 的安全样本，避免 0 / 0 产生 NaN
    const elevation = elevationAt(p1.u, p1.v)
    const sample: ProfileSample = { distance: 0, elevation, u: p1.u, v: p1.v, slopeDeg: 0 }
    return {
      from: { u: p1.u, v: p1.v },
      to: { u: p2.u, v: p2.v },
      length: 0,
      samples: [sample],
      startElevation: elevation,
      endElevation: elevation,
      maxElevation: elevation,
      maxPoint: sample,
      minElevation: elevation,
      minPoint: sample,
      avgSlopeDeg: 0,
      maxSlopeDeg: 0,
      avgSlopePercent: 0,
      maxSlopePercent: 0,
    }
  }
  const elevations: number[] = []
  const samples: ProfileSample[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const u = p1.u + du * t
    const v = p1.v + dv * t
    const elevation = elevationAt(u, v)
    elevations.push(elevation)
    samples.push({ distance: length * t, elevation, u, v, slopeDeg: 0 })
  }
  const step = length / steps
  let maxPoint = samples[0]
  let minPoint = samples[0]
  let slopeSum = 0
  let slopeMax = 0
  for (let i = 0; i <= steps; i++) {
    const before = elevations[Math.max(0, i - 1)]
    const after = elevations[Math.min(steps, i + 1)]
    const span = (Math.min(steps, i + 1) - Math.max(0, i - 1)) * step
    const slopeDeg = Math.atan(Math.abs(after - before) / span) * DEG
    const sample = samples[i]
    sample.slopeDeg = slopeDeg
    slopeSum += slopeDeg
    if (slopeDeg > slopeMax) slopeMax = slopeDeg
    if (sample.elevation > maxPoint.elevation) maxPoint = sample
    if (sample.elevation < minPoint.elevation) minPoint = sample
  }
  const first = samples[0]
  const last = samples[samples.length - 1]
  const avgSlopeDeg = slopeSum / samples.length
  return {
    from: { u: p1.u, v: p1.v },
    to: { u: p2.u, v: p2.v },
    length,
    samples,
    startElevation: first.elevation,
    endElevation: last.elevation,
    maxElevation: maxPoint.elevation,
    maxPoint,
    minElevation: minPoint.elevation,
    minPoint,
    avgSlopeDeg,
    maxSlopeDeg: slopeMax,
    avgSlopePercent: Math.tan(avgSlopeDeg / DEG) * 100,
    maxSlopePercent: Math.tan(slopeMax / DEG) * 100,
  }
}

export interface ProfileSplit {
  /** 剖面最高点（同时也是前后两段的分界点） */
  peak: ProfileSample
  /** 起点 → 最高点 */
  before: TerrainProfile
  /** 最高点 → 终点 */
  after: TerrainProfile
}

/** 把一条剖面线在最高点处一分为二，用于“同一座山两坡对比” */
export function splitProfileAtPeak(p1: UV, p2: UV, steps = 120): ProfileSplit {
  const whole = sampleProfile(p1, p2, steps)
  const peak = whole.maxPoint
  return {
    peak,
    before: sampleProfile(p1, { u: peak.u, v: peak.v }, Math.max(24, Math.round(steps / 2))),
    after: sampleProfile({ u: peak.u, v: peak.v }, p2, Math.max(24, Math.round(steps / 2))),
  }
}

/* ================= Marching Squares 等高线提取 ================= */

const gridCache = new Map<number, Float32Array>()

/**
 * 取一张 (gridSize + 1)² 的高程网格（按 gridSize 缓存）。
 * 行优先存储：values[j * (gridSize + 1) + i]，i 向东、j 向北。
 */
export function getElevationGrid(gridSize: number): Float32Array {
  const cached = gridCache.get(gridSize)
  if (cached) return cached
  const n = gridSize + 1
  const values = new Float32Array(n * n)
  const step = 2 / gridSize
  for (let j = 0; j < n; j++) {
    const v = -1 + j * step
    for (let i = 0; i < n; i++) values[j * n + i] = elevationAt(-1 + i * step, v)
  }
  gridCache.set(gridSize, values)
  return values
}

export interface ContourExtraction {
  level: number
  gridSize: number
  /** 扁平数组，每条线段 4 个数：[u1, v1, u2, v2] */
  segments: number[]
  /** 每条线段两个端点所在的网格边编号（拼接折线时用） */
  edgeIds: number[]
  /** 线段数量 */
  count: number
}

/**
 * 原生 Marching Squares：在 gridSize × gridSize 的网格上，
 * 对海拔 level 做逐格线性插值，提取等高线段。
 * 歧义格（对角两点同侧）按格心平均值决定连接方式。
 */
export function extractContours(level: number, gridSize: number = DEFAULT_GRID): ContourExtraction {
  const n = gridSize
  const row = n + 1
  // 纵向网格边每行有 n + 1 条，用 stride 编号避免行末与下一行行首边 ID 碰撞
  const stride = n + 1
  const values = getElevationGrid(n)
  const step = 2 / n
  const segments: number[] = []
  const edgeIds: number[] = []

  // 单元格四条边：0 下、1 右、2 上、3 左；偶数编号为横向边，奇数编号为纵向边
  const px = [0, 0, 0, 0]
  const py = [0, 0, 0, 0]
  const pe = [0, 0, 0, 0]
  const has = [false, false, false, false]

  const push = (e1: number, e2: number): void => {
    segments.push(px[e1], py[e1], px[e2], py[e2])
    edgeIds.push(pe[e1], pe[e2])
  }

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = values[j * row + i] // 左下
      const b = values[j * row + i + 1] // 右下
      const c = values[(j + 1) * row + i + 1] // 右上
      const d = values[(j + 1) * row + i] // 左上
      const ia = a >= level
      const ib = b >= level
      const ic = c >= level
      const id = d >= level
      const code = (ia ? 1 : 0) | (ib ? 2 : 0) | (ic ? 4 : 0) | (id ? 8 : 0)
      if (code === 0 || code === 15) continue

      const x0 = -1 + i * step
      const y0 = -1 + j * step
      has[0] = ia !== ib
      has[1] = ib !== ic
      has[2] = id !== ic
      has[3] = ia !== id
      if (has[0]) {
        px[0] = x0 + ((level - a) / (b - a)) * step
        py[0] = y0
        pe[0] = 2 * (j * n + i)
      }
      if (has[1]) {
        px[1] = x0 + step
        py[1] = y0 + ((level - b) / (c - b)) * step
        pe[1] = 2 * (j * stride + i + 1) + 1
      }
      if (has[2]) {
        px[2] = x0 + ((level - d) / (c - d)) * step
        py[2] = y0 + step
        pe[2] = 2 * ((j + 1) * n + i)
      }
      if (has[3]) {
        px[3] = x0
        py[3] = y0 + ((level - a) / (d - a)) * step
        pe[3] = 2 * (j * stride + i) + 1
      }

      if (!has[0] && !has[1] && !has[2] && !has[3]) continue
      if (has[0] && has[1] && !has[2] && !has[3]) push(0, 1)
      else if (!has[0] && has[1] && has[2] && !has[3]) push(1, 2)
      else if (!has[0] && !has[1] && has[2] && has[3]) push(2, 3)
      else if (has[0] && !has[1] && !has[2] && has[3]) push(3, 0)
      else if (has[0] && !has[1] && has[2] && !has[3]) push(0, 2)
      else if (!has[0] && has[1] && !has[2] && has[3]) push(1, 3)
      else {
        // 四条边都有交点：对角两点同侧，按格心决定是“连通”还是“各自孤立”
        const centerAbove = (a + b + c + d) / 4 >= level
        if (ia && ic) {
          // 左下、右上高于 level
          if (centerAbove) {
            push(0, 1)
            push(2, 3)
          } else {
            push(3, 0)
            push(1, 2)
          }
        } else if (centerAbove) {
          push(3, 0)
          push(1, 2)
        } else {
          push(0, 1)
          push(2, 3)
        }
      }
    }
  }

  return { level, gridSize, segments, edgeIds, count: edgeIds.length / 2 }
}

export interface ContourPolyline {
  /** 扁平数组：u, v 交替 */
  points: number[]
  /** 首尾是否相接（闭合等高线） */
  closed: boolean
  /** 折线长度（米） */
  length: number
}

/** 把 Marching Squares 的线段按公共网格边拼成折线（支持平滑绘制与沿线标注） */
export function stitchContours(extraction: ContourExtraction): ContourPolyline[] {
  const { segments, edgeIds, count } = extraction
  const byEdge = new Map<number, number[]>()
  for (let s = 0; s < count; s++) {
    for (let k = 0; k < 2; k++) {
      const edge = edgeIds[s * 2 + k]
      const list = byEdge.get(edge)
      if (list) list.push(s)
      else byEdge.set(edge, [s])
    }
  }
  const used = new Uint8Array(count)
  const polylines: ContourPolyline[] = []

  const grow = (
    points: number[],
    fromEdge: number,
    targetEdge: number,
    forward: boolean,
  ): boolean => {
    let edge = fromEdge
    for (;;) {
      const list = byEdge.get(edge)
      if (!list) return false
      let next = -1
      for (const candidate of list) {
        if (!used[candidate]) {
          next = candidate
          break
        }
      }
      if (next < 0) return false
      used[next] = 1
      const first = edgeIds[next * 2] === edge
      const otherEdge = edgeIds[next * 2 + (first ? 1 : 0)]
      const x = segments[next * 4 + (first ? 2 : 0)]
      const y = segments[next * 4 + (first ? 3 : 1)]
      if (forward) points.push(x, y)
      else points.unshift(x, y)
      if (otherEdge === targetEdge) return true
      edge = otherEdge
    }
  }

  for (let s = 0; s < count; s++) {
    if (used[s]) continue
    used[s] = 1
    const points = [segments[s * 4], segments[s * 4 + 1], segments[s * 4 + 2], segments[s * 4 + 3]]
    const closedForward = grow(points, edgeIds[s * 2 + 1], edgeIds[s * 2], true)
    if (!closedForward) grow(points, edgeIds[s * 2], edgeIds[s * 2 + 1], false)
    let length = 0
    for (let k = 2; k < points.length; k += 2) {
      length += Math.hypot(points[k] - points[k - 2], points[k + 1] - points[k - 1]) * HALF_SIZE_M
    }
    polylines.push({ points, closed: closedForward, length })
  }
  return polylines
}

/* ================= 地形部位元数据（坐标与海拔均由函数校验） ================= */

export type FeatureId =
  | 'main-peak'
  | 'second-peak'
  | 'saddle'
  | 'ridge'
  | 'valley'
  | 'steep-slope'
  | 'gentle-slope'
  | 'gorge'
  | 'basin'

export type FeatureKind = 'peak' | 'saddle' | 'ridge' | 'valley' | 'slope' | 'gorge' | 'basin'

export interface TerrainFeature {
  id: FeatureId
  name: string
  kind: FeatureKind
  u: number
  v: number
  /** 判读法则 */
  rule: string
  /** 海拔：运行时由 elevationAt(u, v) 计算，不手写 */
  elevation: number
}

/** 在种子点附近交替做一维黄金分割，收敛到真正的极值点 */
function refineExtremum(seed: UV, mode: 'max' | 'min'): UV {
  const search = mode === 'max' ? goldenMax : goldenMin
  let { u, v } = seed
  let span = 0.05
  for (let round = 0; round < 18; round++) {
    u = search((x) => elevationAt(x, v), u - span, u + span)
    v = search((y) => elevationAt(u, y), v - span, v + span)
    span *= 0.6
  }
  return { u, v }
}

/** 沿某条轴线在固定 v 上找谷底 / 脊顶的 u 坐标 */
function refineAcross(axis: (v: number) => number, v: number, span: number, mode: 'max' | 'min'): UV {
  const search = mode === 'max' ? goldenMax : goldenMin
  const center = axis(v)
  return { u: search((x) => elevationAt(x, v), center - span, center + span), v }
}

const MAIN_PEAK_POINT = refineExtremum({ u: PEAK_MAIN.u, v: CREST_V }, 'max')
const SECOND_PEAK_POINT = refineExtremum({ u: PEAK_SECOND.u, v: CREST_V }, 'max')
/** 鞍部：两峰之间山脊线上的最低点（沿山脊线一维搜索） */
const SADDLE_POINT: UV = (() => {
  const u = goldenMin(
    (x) => elevationAt(x, crestLineV(x)),
    MAIN_PEAK_POINT.u + 0.02,
    SECOND_PEAK_POINT.u - 0.02,
  )
  return { u, v: crestLineV(u) }
})()

/** 山脊测试点：支脊中段的脊顶 */
const RIDGE_TEST_V = -0.45
const RIDGE_POINT = refineAcross(ridgeAxisU, RIDGE_TEST_V, 0.06, 'max')
/** 山谷测试点：上游窄谷段的谷底（V 形最清楚的一段） */
const VALLEY_TEST_V = 0.04
const VALLEY_POINT = refineAcross(valleyAxisU, VALLEY_TEST_V, 0.08, 'min')
/** 峡口：谷线在峡口处的谷底 */
const GORGE_POINT = refineAcross(valleyAxisU, GORGE_V, 0.05, 'min')
/** 口袋形洼地：宽谷中心的谷底 */
const BASIN_POINT = refineAcross(valleyAxisU, BASIN_V, 0.12, 'min')

/**
 * 缓坡取样点：在南坡一小片范围里选“邻域平均坡度最缓”的位置，
 * 保证“缓坡 · 等高线稀疏”的标注落在真正平缓的开阔坡面上，而不是噪声形成的陡斑。
 */
const GENTLE_SLOPE_POINT: UV = (() => {
  const baseU = MAIN_PEAK_POINT.u
  const baseV = crestLineV(MAIN_PEAK_POINT.u) - 0.27
  let best: UV = { u: baseU, v: baseV }
  let bestScore = Infinity
  for (let i = -6; i <= 6; i++) {
    for (let j = -6; j <= 6; j++) {
      const u = baseU + i * 0.02
      const v = baseV + j * 0.02
      let score = slopeAt(u, v).degrees
      for (let k = 0; k < 4; k++) {
        const angle = (k * Math.PI) / 2
        score += slopeAt(u + 0.03 * Math.cos(angle), v + 0.03 * Math.sin(angle)).degrees
      }
      score /= 5
      if (score < bestScore) {
        bestScore = score
        best = { u, v }
      }
    }
  }
  return best
})()

function feature(
  id: FeatureId,
  name: string,
  kind: FeatureKind,
  point: UV,
  rule: string,
): TerrainFeature {
  return { id, name, kind, u: point.u, v: point.v, rule, elevation: elevationAt(point.u, point.v) }
}

export const TERRAIN_FEATURES: readonly TerrainFeature[] = [
  feature('main-peak', '主峰', 'peak', MAIN_PEAK_POINT, '闭合等高线的中心，内高外低'),
  feature('second-peak', '次峰', 'peak', SECOND_PEAK_POINT, '闭合等高线的中心，内高外低'),
  feature('saddle', '鞍部', 'saddle', SADDLE_POINT, '两座山顶之间的低洼过渡部位'),
  feature('ridge', '山脊', 'ridge', RIDGE_POINT, '等高线凸向低处（凸低为脊）'),
  feature('valley', '山谷', 'valley', VALLEY_POINT, '等高线凸向高处（凸高为谷），易汇水'),
  feature(
    'steep-slope',
    '陡坡',
    'slope',
    { u: MAIN_PEAK_POINT.u, v: crestLineV(MAIN_PEAK_POINT.u) + 0.3 },
    '等高线密集，坡度陡',
  ),
  feature(
    'gentle-slope',
    '缓坡',
    'slope',
    GENTLE_SLOPE_POINT,
    '等高线稀疏，坡度缓',
  ),
  feature('gorge', '峡口', 'gorge', GORGE_POINT, '口袋形洼地出口处谷地最窄，宜建坝'),
  feature('basin', '口袋形洼地', 'basin', BASIN_POINT, '三面高、出口窄的宽谷，宜作库区'),
]

export function findFeature(id: FeatureId): TerrainFeature {
  const found = TERRAIN_FEATURES.find((item) => item.id === id)
  if (!found) throw new Error(`unknown terrain feature: ${id}`)
  return found
}

/** 山脊线（支脊脊顶）折线：自西峰向西南，贴合真实脊顶 */
export const RIDGE_LINE: readonly UV[] = (() => {
  const line: UV[] = []
  const steps = 36
  for (let i = 0; i <= steps; i++) {
    const v = RIDGE_TOP_V + ((RIDGE_END_V - RIDGE_TOP_V) * i) / steps
    line.push(refineAcross(ridgeAxisU, v, 0.06, 'max'))
  }
  return line
})()

/** 山谷线（谷底）折线：自源头向南，经宽谷、峡口到图外 */
export const VALLEY_LINE: readonly UV[] = (() => {
  const line: UV[] = []
  const steps = 44
  const head = VALLEY_HEAD_V - 0.03
  for (let i = 0; i <= steps; i++) {
    const v = head + ((-1 - head) * i) / steps
    line.push(refineAcross(valleyAxisU, v, 0.1, 'min'))
  }
  return line
})()

/** 实测海拔范围（200 × 200 网格扫描），用于设色与坐标轴 */
export const ELEVATION_RANGE: { min: number; max: number } = (() => {
  const grid = getElevationGrid(200)
  let min = Infinity
  let max = -Infinity
  for (const value of grid) {
    if (value < min) min = value
    if (value > max) max = value
  }
  return { min, max }
})()

/* ================= 预设剖面线 ================= */

export interface PresetProfile {
  id: 'steep-vs-gentle' | 'twin-peaks'
  name: string
  from: UV
  to: UV
  note: string
}

/** 预设 1：自北麓翻过主峰到南坡，同一座山两坡陡缓对比 */
const STEEP_GENTLE_LINE: PresetProfile = (() => {
  const length = Math.hypot(0.36, 1)
  const dirU = 0.36 / length
  const dirV = 1 / length
  return {
    id: 'steep-vs-gentle',
    name: '陡坡 vs 缓坡对比线',
    from: { u: MAIN_PEAK_POINT.u + dirU * 0.52, v: MAIN_PEAK_POINT.v + dirV * 0.52 },
    to: { u: MAIN_PEAK_POINT.u - dirU * 1.15, v: MAIN_PEAK_POINT.v - dirV * 1.15 },
    note: '北坡等高线密集（陡），南坡等高线稀疏（缓）',
  }
})()

/** 预设 2：自西峰东侧穿过鞍部到次峰东侧 */
const TWIN_PEAKS_LINE: PresetProfile = (() => {
  const length = Math.hypot(SECOND_PEAK_POINT.u - MAIN_PEAK_POINT.u, SECOND_PEAK_POINT.v - MAIN_PEAK_POINT.v)
  const dirU = (SECOND_PEAK_POINT.u - MAIN_PEAK_POINT.u) / length
  const dirV = (SECOND_PEAK_POINT.v - MAIN_PEAK_POINT.v) / length
  return {
    id: 'twin-peaks',
    name: '双峰与鞍部线',
    from: { u: MAIN_PEAK_POINT.u - dirU * 0.12, v: MAIN_PEAK_POINT.v - dirV * 0.12 },
    to: { u: SECOND_PEAK_POINT.u + dirU * 0.12, v: SECOND_PEAK_POINT.v + dirV * 0.12 },
    note: '主峰 → 鞍部 → 次峰，鞍部是两峰之间的最低点',
  }
})()

export const PRESET_PROFILES: readonly PresetProfile[] = [STEEP_GENTLE_LINE, TWIN_PEAKS_LINE]

/** 当前剖面线：手绘或来自预设 */
export interface ProfileLine {
  from: UV
  to: UV
  presetId: PresetProfile['id'] | null
}

export interface SlopeSegment {
  id: 'steep' | 'gentle'
  name: string
  from: UV
  to: UV
}

/**
 * 陡坡 / 缓坡预设段：把“陡坡 vs 缓坡对比线”在最高点处切开，
 * 前半段（北坡）为陡坡段，后半段（南坡）为缓坡段。
 */
export const SLOPE_SEGMENTS: { steep: SlopeSegment; gentle: SlopeSegment } = (() => {
  const split = splitProfileAtPeak(STEEP_GENTLE_LINE.from, STEEP_GENTLE_LINE.to)
  return {
    steep: {
      id: 'steep',
      name: '陡坡段（北坡）',
      from: { ...split.before.from },
      to: { u: split.peak.u, v: split.peak.v },
    },
    gentle: {
      id: 'gentle',
      name: '缓坡段（南坡）',
      from: { u: split.peak.u, v: split.peak.v },
      to: { ...split.after.to },
    },
  }
})()

/* ================= 选址判题 ================= */

export type SiteVerdict = 'safe' | 'caution' | 'danger'

export interface SiteEvaluation {
  verdict: SiteVerdict
  /** 一句话结论 */
  title: string
  /** 判读依据 */
  reason: string
  elevation: number
  slopeDeg: number
  /** 周边平均海拔 − 该点海拔（米） */
  relief: number
  /** 是否落在山谷汇水线上（3D 据此触发山洪警示） */
  inValley: boolean
}

export interface SiteMark {
  kind: 'camp' | 'dam'
  u: number
  v: number
  verdict: SiteVerdict
  label: string
}

/** 汇水线判定：仅以真实沟谷刻蚀深度为准（米），避免误杀山坡 */
const VALLEY_CARVE_LIMIT = 15
/** 坡度小于该值视为平坦点（山顶、鞍部） */
const FLAT_SPOT_DEG = 3
/** 露营安全阈值 */
const CAMP_STEEP_DEG = 28
const CAMP_SAFE_SLOPE_DEG = 15
const CAMP_SAFE_RELIEF = 10
const CAMP_SAFE_ELEVATION = 300
const SADDLE_RADIUS = 130
/** 山顶雷击 / 风害提示半径（米） */
const PEAK_CAUTION_RADIUS = 115
/** 坝址判定半径（米） */
const DAM_PASS_RADIUS = 80
const DAM_NEAR_RADIUS = 200

/** 该点是否在口袋形洼地（库区）范围内 */
export function inBasin(u: number, v: number): boolean {
  if (v <= GORGE_V + 0.06 || v >= 0.04) return false
  return Math.abs(u - valleyAxisU(v)) <= valleyWidth(v) * 0.9
}

function siteBase(u: number, v: number): Omit<SiteEvaluation, 'verdict' | 'title' | 'reason'> {
  const carve = valleyCarveAt(u, v)
  const relief = reliefAt(u, v)
  const slopeDeg = slopeAt(u, v).degrees
  return {
    elevation: elevationAt(u, v),
    slopeDeg,
    relief,
    inValley: carve >= VALLEY_CARVE_LIMIT,
  }
}

/** 实景题 1：暴雨露营避险 —— 安全 = 不在汇水线、坡度缓、海拔较高 */
export function evaluateCampSite(u: number, v: number): SiteEvaluation {
  const base = siteBase(u, v)
  if (base.inValley) {
    return {
      ...base,
      verdict: 'danger',
      title: '危险：这里在山谷汇水线上',
      reason: '等高线向高处凸出（凸高为谷），暴雨时两侧坡面径流在此汇集，容易暴发山洪。',
    }
  }
  if (base.slopeDeg >= CAMP_STEEP_DEG) {
    return {
      ...base,
      verdict: 'danger',
      title: '危险：这里坡度太陡',
      reason: `坡度 ${base.slopeDeg.toFixed(1)}°，等高线密集，暴雨时容易滑坡、落石。`,
    }
  }
  if (inBasin(u, v)) {
    return {
      ...base,
      verdict: 'danger',
      title: '危险：这里是口袋形洼地',
      reason: '洼地三面高、出口窄，暴雨后水往这里汇，容易积水被淹。',
    }
  }
  const nearPeak =
    distanceM({ u, v }, MAIN_PEAK_POINT) <= PEAK_CAUTION_RADIUS ||
    distanceM({ u, v }, SECOND_PEAK_POINT) <= PEAK_CAUTION_RADIUS
  if (nearPeak && base.relief <= -20) {
    return {
      ...base,
      verdict: 'caution',
      title: '不建议扎营：山顶风大易遭雷击',
      reason: '这里是山顶附近，地势孤立突出、风力大，雷雨天易遭雷击，应避开山顶与孤立高地。',
    }
  }
  const nearSaddle = distanceM({ u, v }, SADDLE_POINT) <= SADDLE_RADIUS
  if (nearSaddle && base.slopeDeg <= CAMP_STEEP_DEG - 8) {
    return {
      ...base,
      verdict: 'safe',
      title: '安全：鞍部',
      reason: '鞍部地势相对平坦、两侧排水通畅，暴雨时不易汇水，是理想的露营点。',
    }
  }
  if (base.elevation < CAMP_SAFE_ELEVATION) {
    return {
      ...base,
      verdict: 'caution',
      title: '勉强可扎营：地势偏低',
      reason: `海拔只有 ${base.elevation.toFixed(0)} m，不是开阔高地，暴雨时仍有积水风险。`,
    }
  }
  const reliefTooLow = base.slopeDeg >= FLAT_SPOT_DEG && base.relief > CAMP_SAFE_RELIEF
  if (base.slopeDeg > CAMP_SAFE_SLOPE_DEG || reliefTooLow) {
    return {
      ...base,
      verdict: 'caution',
      title: '勉强可扎营：条件一般',
      reason:
        base.slopeDeg > CAMP_SAFE_SLOPE_DEG
          ? `坡度 ${base.slopeDeg.toFixed(1)}° 偏陡，帐篷不好搭，安全性不如鞍部或开阔缓坡。`
          : '这里比周边略低，容易汇水，安全性不如鞍部或开阔缓坡。',
    }
  }
  return {
    ...base,
    verdict: 'safe',
    title: '安全：开阔缓坡高地',
    reason: '这里坡度缓、海拔较高、周边不汇水，暴雨时相对安全。',
  }
}

/** 实景题 2：水库坝址选址 —— 正确位置是口袋形洼地出口处的峡口 */
export function evaluateDamSite(u: number, v: number): SiteEvaluation {
  const base = siteBase(u, v)
  const dist = distanceM({ u, v }, GORGE_POINT)
  if (dist <= DAM_PASS_RADIUS) {
    return {
      ...base,
      verdict: 'safe',
      title: '选对了：峡口',
      reason: '这里谷地最窄，坝体短、工程量小；上游是口袋形宽谷，蓄水量大，是理想坝址。',
    }
  }
  if (inBasin(u, v)) {
    return {
      ...base,
      verdict: 'danger',
      title: '不合适：这里是上游宽谷（库区）',
      reason: '库区水面宽、谷地宽，在这里筑坝坝体太长、工程量大。坝应建在出口的峡口。',
    }
  }
  if (dist <= DAM_NEAR_RADIUS) {
    return {
      ...base,
      verdict: 'caution',
      title: '接近了：再往谷底最窄处靠',
      reason: '峡口就在附近，但这里不是谷地最窄的位置，坝体会长得多。',
    }
  }
  if (v > BASIN_V && base.inValley) {
    return {
      ...base,
      verdict: 'danger',
      title: '不合适：这里是山谷上游',
      reason: '上游集水面积小、谷地也窄，蓄水量有限。',
    }
  }
  if (v < GORGE_V && base.inValley) {
    return {
      ...base,
      verdict: 'danger',
      title: '不合适：这里是峡口下游',
      reason: '在峡口下游筑坝，蓄不住上游口袋形洼地里的水。',
    }
  }
  return {
    ...base,
    verdict: 'danger',
    title: '不合适：这里是山坡或山脊',
    reason: '坝要建在谷口最窄处，才能用最短的坝体拦住上游的水。',
  }
}
