/**
 * useSolar —— 太阳几何相关的全部公式与派生量
 *
 * 公式来源（均为高中地理教材 / 基础天文的标准近似式，非真实历表）：
 *
 * 1) 太阳直射点纬度 δ = arcsin(sin ε · sin λ)
 *    ε 为黄赤交角（本模型取 23.44°，即 23°26′），λ 为太阳黄经。
 *    来源：《天文学教程》太阳赤纬公式；与 NOAA Solar Calculator 中
 *    “solar declination” 的定义一致（此处不含时差等微小修正项）。
 *
 * 2) 昼长：cos H₀ = -tan φ · tan δ，昼长 T = 2H₀ / 15°
 *    φ 为地理纬度，H₀ 为半昼弧时角（度）。当 -tanφ·tanδ ≤ -1 时为极昼（24h），
 *    ≥ 1 时为极夜（0h）。
 *    来源：人教版普通高中教科书《地理》必修第一册 “昼夜长短的变化”。
 *
 * 3) 太阳黄经 λ 与日期的关系：按春分(3/21, λ=0°)、夏至(6/21, λ=90°)、
 *    秋分(9/23, λ=180°)、冬至(12/21, λ=270°) 四个节气锚点做分段线性插值。
 *    这是教材级近似，误差在 1° 量级，足以支撑课堂演示，但不用于专业计算。
 *
 * 4) 晨昏线：地球上昼夜半球的分界线，是过球心、法线方向为太阳方向
 *    （见 sunDirection）的大圆。某地是否白昼，等价于该地表面法线与
 *    太阳方向的点积 > 0。
 *
 * 5) 模型时刻固定为北京时间 12:00，因此太阳直射 120°E 经线
 *    （见 SUBSOLAR_LON_DEG），地方时按经度差 15°/h 推算。
 *    自 S2 起支持传入任意模型时刻的直射经线（见 subsolarLonFromBeijingHour），
 *    默认值仍是 120°E，单参调用与 S0/S1 完全一致。
 *
 * 6) 正午太阳高度角 H = 90° - |φ - δ|（φ 为纬度，δ 为太阳直射点纬度）。
 *    来源：人教版普通高中教科书《地理》必修第一册 “正午太阳高度”。
 */
import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from 'vue'

/** 黄赤交角 ε，用于天文计算（23°26′ ≈ 23.44°） */
export const OBLIQUITY_DEG = 23.44

/** 地轴倾角，用于画面倾斜（教材取 23.5°） */
export const AXIAL_TILT_DEG = 23.5

/** 模型时刻对应的太阳直射经线：北京时间 12:00 → 120°E */
export const SUBSOLAR_LON_DEG = 120

/** 模型使用的回归年长度（天） */
export const DAYS_IN_YEAR = 365

/** 模型的日期年份：固定取非闰年，保证 3/21=doy 80、6/21=doy 172、9/23=doy 266、12/21=doy 355 */
export const MODEL_YEAR = 2026

const DEG = Math.PI / 180

/** 节气锚点：[一年中的第几天, 太阳黄经（度）] */
const SOLSTICE_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [80, 0], // 春分 3/21
  [172, 90], // 夏至 6/21
  [266, 180], // 秋分 9/23
  [355, 270], // 冬至 12/21
  [445, 360], // 次年春分（用于跨年插值）
]

/** 四季名称（北半球） */
export type SeasonName = '春季' | '夏季' | '秋季' | '冬季'

/** 三维向量（与 three.js 世界坐标同构，避免纯计算层依赖 three） */
export interface Vec3 {
  x: number
  y: number
  z: number
}

/** 经纬度（单位：度，纬度北正南负，经度东正西负） */
export interface LatLon {
  lat: number
  lon: number
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

/**
 * 取日期在一年中的序号（1..365），按本地日历日计算，不受时区偏移影响。
 */
export function dayOfYear(date: Date): number {
  const start = Date.UTC(date.getFullYear(), 0, 1)
  const current = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  return clamp(Math.floor((current - start) / 86400000) + 1, 1, DAYS_IN_YEAR)
}

/**
 * 太阳黄经 λ（度，0..360）。
 * 公式来源见文件头第 3 条：四节气锚点分段线性插值。
 */
export function eclipticLongitude(doy: number): number {
  const d = doy < SOLSTICE_ANCHORS[0][0] ? doy + DAYS_IN_YEAR : doy
  for (let i = 0; i < SOLSTICE_ANCHORS.length - 1; i++) {
    const [d0, l0] = SOLSTICE_ANCHORS[i]
    const [d1, l1] = SOLSTICE_ANCHORS[i + 1]
    if (d <= d1) return l0 + ((l1 - l0) * (d - d0)) / (d1 - d0)
  }
  return 360
}

/**
 * 太阳直射点纬度 δ（度，北正南负），δ = arcsin(sin ε · sin λ)。
 * 公式来源见文件头第 1 条。
 *
 * @param doy 一年中的第几天
 * @param obliquityDeg 黄赤交角 ε，默认 OBLIQUITY_DEG（真实地球）。
 *   “假如黄赤交角变了”假设实验可传入 0 / 45 等数值，其余口径不变。
 */
export function solarDeclination(doy: number, obliquityDeg: number = OBLIQUITY_DEG): number {
  return Math.asin(Math.sin(obliquityDeg * DEG) * Math.sin(eclipticLongitude(doy) * DEG)) / DEG
}

/**
 * 由年内序号构造模型日期（本地时间零点，固定取非闰年 MODEL_YEAR）。
 * 这样 3/21、6/21、9/23、12/21 与 doy 80 / 172 / 266 / 355 精确对齐，
 * 不受当前年份是否为闰年影响。
 */
export function dateFromDayOfYear(doy: number): Date {
  return new Date(MODEL_YEAR, 0, clamp(Math.round(doy), 1, DAYS_IN_YEAR))
}

/**
 * 指定纬度的昼长（小时，0..24）。
 * 公式来源见文件头第 2 条：cos H₀ = -tan φ · tan δ，T = 2H₀ / 15°。
 */
export function dayLengthHours(latDeg: number, declDeg: number, polarToleranceDeg = 0): number {
  // 太阳直射赤道（二分日 / 黄赤交角 0°）：晨昏线过南北极点，全球严格昼夜平分 12 小时
  if (Math.abs(declDeg) < 1e-6) return 12
  const cosH = -Math.tan(latDeg * DEG) * Math.tan(declDeg * DEG)
  if (cosH <= -1) return 24 // 极昼
  if (cosH >= 1) return 0 // 极夜
  if (polarToleranceDeg > 0) {
    // 教材把极圈取整为 66.5°，而模型的黄赤交角取 23.44°（对应极圈 66.56°），
    // 因此 66.5°N 在夏至严格算出来是 23 小时 26 分。课堂演示需要“拉到 66.5°N 就是极昼”时，
    // 由调用方传入容差：与极圈（90° - |δ|）相差不到容差的纬度按极昼 / 极夜处理。
    const circle = 90 - Math.abs(declDeg)
    if (Math.abs(Math.abs(latDeg) - circle) <= polarToleranceDeg) {
      return latDeg * declDeg >= 0 ? 24 : 0
    }
  }
  return (2 * Math.acos(cosH)) / DEG / 15
}

/**
 * 正午太阳高度角 H（度）：H = 90° - |φ - δ|。
 * 公式来源见文件头第 6 条。结果小于 0（极夜，正午看不到太阳）时返回 0。
 */
export function noonSolarAltitude(latDeg: number, declDeg: number): number {
  const altitude = 90 - Math.abs(latDeg - declDeg)
  return altitude < 0 ? 0 : altitude
}

/**
 * 经纬度 → 球面单位向量（半径为 r）。
 *
 * 坐标约定：与 three.js SphereGeometry 的等距圆柱贴图 UV 对齐，
 * 经度 0° 指向 +X，经度 90°E 指向 -Z，北极指向 +Y。
 */
export function latLonToVector(latDeg: number, lonDeg: number, r = 1): Vec3 {
  const phi = (lonDeg + 180) * DEG
  const theta = (90 - latDeg) * DEG
  const sinTheta = Math.sin(theta)
  return {
    x: -r * Math.cos(phi) * sinTheta,
    y: r * Math.cos(theta),
    z: r * Math.sin(phi) * sinTheta,
  }
}

/**
 * 太阳方向单位向量（地球本地坐标）。
 * 该向量就是晨昏线所在大圆的法线：法线与太阳方向点积 > 0 的一侧为昼半球。
 * 公式来源见文件头第 4 条。
 */
export function sunDirection(declDeg: number, subsolarLonDeg: number = SUBSOLAR_LON_DEG): Vec3 {
  return latLonToVector(declDeg, subsolarLonDeg, 1)
}

/**
 * 太阳方向与某地表面法线的点积（> 0 即白昼），用于判断昼夜。
 *
 * @param subsolarLonDeg 当前太阳直射经线，默认 120°E（北京时间 12:00）
 */
export function sunDot(
  latDeg: number,
  lonDeg: number,
  declDeg: number,
  subsolarLonDeg: number = SUBSOLAR_LON_DEG,
): number {
  const sun = sunDirection(declDeg, subsolarLonDeg)
  const p = latLonToVector(latDeg, lonDeg, 1)
  return p.x * sun.x + p.y * sun.y + p.z * sun.z
}

/** 某地在该日期、该模型时刻是否处于白昼 */
export function isDaytime(
  latDeg: number,
  lonDeg: number,
  declDeg: number,
  subsolarLonDeg: number = SUBSOLAR_LON_DEG,
): boolean {
  return sunDot(latDeg, lonDeg, declDeg, subsolarLonDeg) > 0
}

/**
 * 北京时间 → 太阳直射经线（度，(-180, 180]）。
 * 北京时间 12:00 对应 120°E；地球自西向东每小时转 15°，
 * 因此北京时间往后走，直射经线向西移动 15°/h：120 - (h - 12) × 15。
 */
export function subsolarLonFromBeijingHour(beijingHour: number): number {
  const raw = SUBSOLAR_LON_DEG - (beijingHour - 12) * 15
  let lon = ((((raw + 180) % 360) + 360) % 360) - 180
  if (lon === -180) lon = 180
  return lon
}

/**
 * 地方时（小时，0..24）。模型时刻为北京时间 12:00，太阳直射 120°E，
 * 经度每差 15° 相差 1 小时。见文件头第 5 条。
 */
export function localSolarTimeHours(lonDeg: number, subsolarLonDeg: number = SUBSOLAR_LON_DEG): number {
  const t = 12 + (lonDeg - subsolarLonDeg) / 15
  return ((t % 24) + 24) % 24
}

/** 由太阳黄经判断北半球季节 */
export function seasonOf(doy: number): SeasonName {
  const lambda = eclipticLongitude(doy)
  if (lambda < 90) return '春季'
  if (lambda < 180) return '夏季'
  if (lambda < 270) return '秋季'
  return '冬季'
}

/* ================= 显示格式化（纯展示，不含新公式） ================= */

/** 日期 → “6月21日” */
export function formatDate(date: Date): string {
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

/** 纬度 → “北纬 39.9°” / “赤道 0.0°” */
export function formatLatitude(latDeg: number): string {
  if (Math.abs(latDeg) < 0.05) return '赤道 0.0°'
  return `${latDeg > 0 ? '北纬 ' : '南纬 '}${Math.abs(latDeg).toFixed(1)}°`
}

/** 昼长小时数 → “13小时05分（极昼/极夜）” */
export function formatDayLength(hours: number): string {
  const minutes = Math.round(hours * 60)
  if (minutes >= 1440) return '24小时00分（极昼）'
  if (minutes <= 0) return '0小时00分（极夜）'
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${h}小时${String(m).padStart(2, '0')}分`
}

/** 小时数 → “08:30” */
export function formatClock(hours: number): string {
  const minutes = Math.round((((hours % 24) + 24) % 24) * 60) % 1440
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/**
 * 正午太阳高度角 → “73.5°”。
 * 传入当天昼长（小时）且为极夜时显示 “0.0°（极夜）”，
 * 因为极夜时正午太阳在地平线以下，公式结果没有展示意义。
 */
export function formatAltitude(deg: number, dayLenHours?: number): string {
  if (dayLenHours !== undefined && dayLenHours <= 0) return '0.0°（极夜）'
  if (deg <= 0) return '0.0°'
  return `${deg.toFixed(1)}°`
}

/* ================= 响应式封装 ================= */

export interface SolarState {
  /** 一年中的第几天 */
  doy: ComputedRef<number>
  /** 太阳直射点纬度（度） */
  declination: ComputedRef<number>
  /** 北半球季节 */
  season: ComputedRef<SeasonName>
  /** 太阳方向（晨昏线法线） */
  sun: ComputedRef<Vec3>
  /** 当前模型时刻的太阳直射经线（度） */
  subsolarLon: ComputedRef<number>
  /** 当前使用的黄赤交角（度） */
  obliquity: ComputedRef<number>
  /** 指定纬度在该日期的昼长（小时）；可选极昼 / 极夜判定容差（度），默认 0 */
  dayLengthAt: (latDeg: number, polarToleranceDeg?: number) => number
  /** 指定纬度在该日期的正午太阳高度角（度） */
  noonAltitudeAt: (latDeg: number) => number
  /** 指定经纬度在该日期、该模型时刻是否白昼 */
  isDaytimeAt: (latDeg: number, lonDeg: number) => boolean
  /** 指定经度的地方时（小时） */
  localTimeAt: (lonDeg: number) => number
}

/** useSolar 的可选参数：都不传时行为与 S0/S1 完全一致 */
export interface SolarOptions {
  /** 当前模型时刻的太阳直射经线（度），默认 120°E */
  subsolarLon?: MaybeRefOrGetter<number>
  /** 黄赤交角（度），默认 OBLIQUITY_DEG */
  obliquity?: MaybeRefOrGetter<number>
}

/**
 * 把当前日期包装成一组响应式派生量，供页面与地球组件共用。
 * 单参调用 useSolar(date) 与 S0/S1 完全兼容。
 */
export function useSolar(date: MaybeRefOrGetter<Date>, options: SolarOptions = {}): SolarState {
  const doy = computed(() => dayOfYear(toValue(date)))
  const obliquity = computed(() => {
    const value = options.obliquity === undefined ? undefined : toValue(options.obliquity)
    return value ?? OBLIQUITY_DEG
  })
  const subsolarLon = computed(() => {
    const value = options.subsolarLon === undefined ? undefined : toValue(options.subsolarLon)
    return value ?? SUBSOLAR_LON_DEG
  })
  const declination = computed(() => solarDeclination(doy.value, obliquity.value))
  const season = computed(() => seasonOf(doy.value))
  const sun = computed(() => sunDirection(declination.value, subsolarLon.value))

  return {
    doy,
    declination,
    season,
    sun,
    subsolarLon,
    obliquity,
    dayLengthAt: (latDeg: number, polarToleranceDeg = 0) =>
      dayLengthHours(latDeg, declination.value, polarToleranceDeg),
    noonAltitudeAt: (latDeg: number) => noonSolarAltitude(latDeg, declination.value),
    isDaytimeAt: (latDeg: number, lonDeg: number) =>
      isDaytime(latDeg, lonDeg, declination.value, subsolarLon.value),
    localTimeAt: (lonDeg: number) => localSolarTimeHours(lonDeg, subsolarLon.value),
  }
}
