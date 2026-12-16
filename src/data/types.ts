/**
 * 内容数据接口定义
 *
 * 所有 JSON 数据文件在 src/data/ 下，由 index.ts 导入并断言成这里的类型。
 * JSON 字段名字写错、类型写错（例如把 lat 写成字符串）都会在编译期报错。
 */

/** 城市分组：core = 五城基准（地球常驻标记），china = 国内生活化代表城市 */
export type CityGroup = 'core' | 'china'

/** 城市 */
export interface City {
  /** 稳定 id，用于选中态与进度记录 */
  id: string
  /** 显示名称 */
  name: string
  /** 纬度（度，北正南负） */
  lat: number
  /** 经度（度，东正西负） */
  lon: number
  /** 分组；缺省时按 core 处理 */
  group?: CityGroup
  /** 一句课堂生活化看点 */
  highlight?: string
}

/** 洋流性质：暖流 / 寒流 */
export type CurrentKind = 'warm' | 'cold'

/** 所属海区：太平洋 / 大西洋 / 印度洋 / 南大洋 */
export type OceanBasin = 'pacific' | 'atlantic' | 'indian' | 'southern'

/** 洋流层级：primary 重点主干（发光）/ secondary 辅助洋流（低调细线） */
export type CurrentTier = 'primary' | 'secondary'

/** 洋流 */
export interface OceanCurrent {
  /** 稳定 id */
  id: string
  /** 显示名称 */
  name: string
  /** 别名，例如“日本暖流” */
  alias?: string
  /** 暖流 / 寒流 */
  kind: CurrentKind
  /** 所属海区（缺省时不在海区筛选中归类） */
  basin?: OceanBasin
  /** 层级（缺省视为 primary）：重点主干发光显示，辅助洋流以低调细线呈现 */
  tier?: CurrentTier
  /** 路径点，每项为 [经度, 纬度]，自上游到下游排列 */
  path: number[][]
  /** 一句话描述流向 */
  summary: string
  /** 对沿岸气候的影响 */
  climateEffect: string
  /** 是否首尾闭合的环流（西风漂流为 true，绕南极一圈无接缝） */
  closed?: boolean
  /** 北半球冬季流向路径（北印度洋季风洋流专用，与夏季 path 流向严格相反） */
  winterPath?: number[][]
  /** 所属环流体系说明，例如“北太平洋副热带环流 · 西支（顺时针）” */
  gyre?: string
  /** 最佳观测视角 [纬度, 经度]，点击洋流卡片时地球平滑转到此位置 */
  focus?: [number, number]
}

/** cities.json 文件结构 */
export interface CitiesFile {
  /** 数据说明（JSON 不支持注释，说明写在 _note 字段里） */
  _note: string
  items: City[]
}

/** currents.json 文件结构 */
export interface CurrentsFile {
  /** 数据说明（JSON 不支持注释，说明写在 _note 字段里） */
  _note: string
  items: OceanCurrent[]
}
