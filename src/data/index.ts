/**
 * 内容数据入口
 *
 * 这里把 src/data/*.json 收口成带类型的常量：
 * - JSON 字段缺失 / 类型写错 → 这里的赋值语句在编译期就会报错
 * - 枚举字段（如洋流 kind）JSON 无法表达联合类型，因此加了一层运行时校验
 */
import citiesRaw from './cities.json'
import currentsRaw from './currents.json'
import type { City, CurrentKind, OceanCurrent } from './types'

/** 城市列表（顺序即地球标签的显示顺序） */
export const cities: City[] = citiesRaw.items

function toCurrentKind(value: string): CurrentKind {
  if (value === 'warm' || value === 'cold') return value
  throw new Error(`currents.json 中存在非法洋流性质：${value}（只允许 warm / cold）`)
}

function toCurrent(raw: (typeof currentsRaw.items)[number]): OceanCurrent {
  return { ...raw, kind: toCurrentKind(raw.kind) }
}

/** 洋流列表（目前只有已核准的黑潮） */
export const currents: OceanCurrent[] = currentsRaw.items.map(toCurrent)

/** 按 id 找城市 */
export function findCity(id: string): City | undefined {
  return cities.find((city) => city.id === id)
}

/** 按 id 找洋流 */
export function findCurrent(id: string): OceanCurrent | undefined {
  return currents.find((current) => current.id === id)
}
