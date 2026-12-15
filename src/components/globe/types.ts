/**
 * GlobeCanvas 对外抛出的事件载荷类型
 * 父组件（实验室页面）据此渲染信息面板，组件内部不关心面板长什么样。
 */
import type { City, OceanCurrent } from '@/data/types'

/** 点击城市标记时抛出 */
export interface CityClickPayload {
  city: City
  /** 该城市在当天日期下的昼长（小时） */
  dayLengthHours: number
  /** 模型时刻（默认北京时间 12:00，可由 subsolarLon 改变）该城市是否白昼 */
  isDaytime: boolean
  /** 该城市的地方时（小时，0..24） */
  localTimeHours: number
  /** 当天太阳直射点纬度（度） */
  declination: number
  /** 当天该城市的正午太阳高度角（度，极夜为 0） */
  noonAltitude: number
}

/** 点击洋流时抛出 */
export interface CurrentClickPayload {
  current: OceanCurrent
}
