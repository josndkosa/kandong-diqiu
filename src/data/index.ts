/**
 * 内容数据入口
 *
 * 这里把 src/data/*.json 收口成带类型的常量：
 * - JSON 字段缺失 / 类型写错 → 这里的赋值语句在编译期就会报错
 * - 枚举字段（如洋流 kind）JSON 无法表达联合类型，因此加了一层运行时校验
 */
import citiesRaw from './cities.json'
import currentsRaw from './currents.json'
import type {
  City,
  CityGroup,
  CurrentKind,
  CurrentTier,
  OceanBasin,
  OceanCurrent,
} from './types'

function toCityGroup(value: string | undefined): CityGroup | undefined {
  if (value === undefined || value === 'core' || value === 'china') return value
  throw new Error(`cities.json 中存在非法城市分组：${value}（只允许 core / china）`)
}

function toCity(raw: (typeof citiesRaw.items)[number]): City {
  return { ...raw, group: toCityGroup(raw.group) }
}

/** 城市列表（顺序即地球标签的显示顺序） */
export const cities: City[] = citiesRaw.items.map(toCity)

/** 五城基准（原 5 城，顺序不变）：地球默认常驻标记与五城基准表使用 */
export const coreCities: City[] = cities.filter((city) => city.group !== 'china')

/** 国内生活化代表城市：实验室 1 快捷切换观测用，不在地球上常驻堆叠标签 */
export const chinaCities: City[] = cities.filter((city) => city.group === 'china')

function toCurrentKind(value: string): CurrentKind {
  if (value === 'warm' || value === 'cold') return value
  throw new Error(`currents.json 中存在非法洋流性质：${value}（只允许 warm / cold）`)
}

function toOceanBasin(value: string | undefined): OceanBasin | undefined {
  if (
    value === undefined ||
    value === 'pacific' ||
    value === 'atlantic' ||
    value === 'indian' ||
    value === 'southern'
  ) {
    return value
  }
  throw new Error(
    `currents.json 中存在非法海区：${value}（只允许 pacific / atlantic / indian / southern）`,
  )
}

/** 层级校验：缺省视为 primary（延续旧数据的发光主干表现） */
function toCurrentTier(value: string | undefined): CurrentTier {
  if (value === undefined || value === 'primary') return 'primary'
  if (value === 'secondary') return 'secondary'
  throw new Error(`currents.json 中存在非法洋流层级：${value}（只允许 primary / secondary）`)
}

function toCurrent(raw: (typeof currentsRaw.items)[number]): OceanCurrent {
  const { kind, focus, basin, tier, ...rest } = raw
  // JSON 无法表达元组类型，focus 在这里收窄成 [纬度, 经度]
  const anchor: [number, number] | null =
    Array.isArray(focus) && focus.length >= 2 ? [focus[0], focus[1]] : null
  return {
    ...rest,
    kind: toCurrentKind(kind),
    basin: toOceanBasin(basin),
    tier: toCurrentTier(tier),
    ...(anchor ? { focus: anchor } : {}),
  }
}

/** 洋流列表（21 条教材核准洋流，顺序即面板卡片顺序） */
export const currents: OceanCurrent[] = currentsRaw.items.map(toCurrent)

/** 按 id 找城市 */
export function findCity(id: string): City | undefined {
  return cities.find((city) => city.id === id)
}

/** 按 id 找洋流 */
export function findCurrent(id: string): OceanCurrent | undefined {
  return currents.find((current) => current.id === id)
}
