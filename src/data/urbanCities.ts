/**
 * 城市空间数据（首发邯郸市）
 *
 * 坐标均为 WGS-84：[经度, 纬度]。
 * - 功能分区为「基于公开地理坐标整理的教学示意分区」，不是官方控制性详细规划。
 * - 路网 / 水系为本地离线矢量示意线，用于暗色底图与卫星影像对照。
 * 后续新增城市只需向 URBAN_CITIES 追加一项即可。
 */

/** 城市功能区类型（配色固定，工业区用冷铁灰，禁止紫色） */
export type UrbanZoneKind = 'commercial' | 'residential' | 'industrial' | 'green' | 'education'

/** 五类功能区固定配色 */
export const URBAN_ZONE_COLORS: Record<UrbanZoneKind, string> = {
  commercial: '#ff5a4d',
  residential: '#ffcf5a',
  industrial: '#7d90a6',
  green: '#38b87c',
  education: '#4da6ff',
}

/** 功能区中文名 */
export const URBAN_ZONE_LABELS: Record<UrbanZoneKind, string> = {
  commercial: '商业区',
  residential: '居住区',
  industrial: '工业区',
  green: '绿地与生态区',
  education: '文教科研区',
}

/** 一块功能区 */
export interface UrbanZone {
  id: string
  name: string
  kind: UrbanZoneKind
  /** 多边形顶点 [[lon, lat], ...]，首尾不重复 */
  polygon: [number, number][]
  /** 缩放定位中心 */
  center: [number, number]
  /** 点击地标时的街道级缩放 */
  focusZoom: number
  /** 快捷地标胶囊短名（未配置则不进入快捷直达） */
  quickLabel?: string
  /** 区位特征 */
  locationFeature: string
  /** 地租与交通 */
  rentFeature: string
  /** 高中地理考点 */
  examPoint: string
}

/** 本地离线路网 / 水系要素 */
export interface UrbanLineFeature {
  type: 'Feature'
  properties: {
    name: string
    kind: 'road' | 'rail' | 'highway' | 'river'
  }
  geometry: {
    type: 'LineString'
    coordinates: [number, number][]
  }
}

export interface UrbanLineCollection {
  type: 'FeatureCollection'
  features: UrbanLineFeature[]
}

/** 城市盛行风向检验文案 */
export interface UrbanWindProfile {
  /** 气候类型短标签 */
  climateLabel: string
  /** 未开启风向检验时的引导文案 */
  offHint: string
  /** 夏季风名称 */
  summerLabel: string
  /** 夏季风与工业区选址解说 */
  summerText: string
  /** 冬季风名称 */
  winterLabel: string
  /** 冬季风与工业区选址解说 */
  winterText: string
}

/** 城市 */
export interface UrbanCity {
  id: string
  name: string
  /** 面板副标题 */
  subtitle: string
  center: [number, number]
  zoom: number
  minZoom: number
  maxZoom: number
  zones: UrbanZone[]
  roads: UrbanLineCollection
  wind: UrbanWindProfile
}

/** 邯郸本地离线路网与水系（人民路、中华大街、联纺路、和平路、滏东大街、京广铁路、东环高速、滏阳河、沁河） */
const HANDAN_ROADS: UrbanLineCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: '人民路', kind: 'road' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [114.43, 36.609],
          [114.455, 36.6092],
          [114.48, 36.6094],
          [114.5, 36.6096],
          [114.525, 36.6098],
          [114.55, 36.61],
          [114.585, 36.6104],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '中华大街', kind: 'road' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [114.4812, 36.565],
          [114.4812, 36.59],
          [114.4812, 36.61],
          [114.4812, 36.63],
          [114.4812, 36.65],
          [114.4812, 36.666],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '联纺路', kind: 'road' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [114.44, 36.628],
          [114.465, 36.6284],
          [114.49, 36.6288],
          [114.515, 36.629],
          [114.54, 36.6292],
          [114.56, 36.6294],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '和平路', kind: 'road' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [114.45, 36.6024],
          [114.47, 36.6026],
          [114.49, 36.6028],
          [114.51, 36.603],
          [114.53, 36.6032],
          [114.545, 36.6034],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '滏东大街', kind: 'road' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [114.5168, 36.575],
          [114.5168, 36.595],
          [114.5168, 36.615],
          [114.5168, 36.635],
          [114.5168, 36.645],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '京广铁路', kind: 'rail' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [114.459, 36.55],
          [114.4585, 36.58],
          [114.458, 36.61],
          [114.4575, 36.64],
          [114.457, 36.675],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '东环高速', kind: 'highway' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [114.548, 36.555],
          [114.546, 36.58],
          [114.544, 36.6],
          [114.543, 36.62],
          [114.545, 36.645],
          [114.548, 36.665],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '滏阳河', kind: 'river' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [114.4995, 36.575],
          [114.501, 36.59],
          [114.5025, 36.605],
          [114.503, 36.618],
          [114.504, 36.63],
          [114.5045, 36.64],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '沁河', kind: 'river' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [114.455, 36.642],
          [114.47, 36.633],
          [114.485, 36.622],
          [114.5, 36.612],
          [114.508, 36.606],
        ],
      },
    },
  ],
}

/** 邯郸市 10 块功能分区（互不重叠） */
const HANDAN_ZONES: UrbanZone[] = [
  {
    id: 'handan-dao',
    name: '邯郸道历史文化街区',
    kind: 'commercial',
    polygon: [
      [114.4752, 36.6052],
      [114.4798, 36.605],
      [114.48, 36.611],
      [114.4804, 36.6152],
      [114.4806, 36.6206],
      [114.4756, 36.6208],
      [114.475, 36.615],
      [114.4748, 36.6098],
    ],
    center: [114.4778, 36.6128],
    focusZoom: 16.2,
    quickLabel: '邯郸道',
    locationFeature:
      '南起和平路回车巷、北至学步桥，纵贯人民路的老城历史文化街区，是邯郸老城商业与文旅复兴的核心载体。',
    rentFeature:
      '老城核心地段，更新改造后沿街商铺租金明显抬升，商业付租能力高于外围居住区。',
    examPoint:
      '考点：历史文化因素是老城商业复兴的重要区位条件；城市有机更新让老街区重新获得商业活力。',
  },
  {
    id: 'renmin-zhonghua-cbd',
    name: '人民路 · 中华大街核心商圈',
    kind: 'commercial',
    polygon: [
      [114.4812, 36.6058],
      [114.492, 36.6055],
      [114.4995, 36.6062],
      [114.499, 36.6132],
      [114.49, 36.6138],
      [114.4816, 36.613],
      [114.4814, 36.6095],
    ],
    center: [114.489, 36.6098],
    focusZoom: 15.8,
    quickLabel: '人民路商圈',
    locationFeature:
      '人民路与中华大街十字交汇处，新世纪、美乐城等大型商业体集中，是全市交通通达度最高的核心商圈。',
    rentFeature:
      '全市地租峰值所在，商业付租能力最强；由路口向四周，地租随距离增加迅速递减。',
    examPoint:
      '考点：城市主干道十字路口交通通达度最高、商业付租能力最强，因而形成城市地租峰值与核心商业区。',
  },
  {
    id: 'congtai-park',
    name: '丛台公园（邯郸城市原点）',
    kind: 'green',
    polygon: [
      [114.4822, 36.6146],
      [114.4888, 36.6144],
      [114.4892, 36.617],
      [114.4884, 36.6195],
      [114.4832, 36.6193],
      [114.4818, 36.617],
    ],
    center: [114.4848, 36.6162],
    focusZoom: 16,
    quickLabel: '丛台公园',
    locationFeature:
      '中华大街东侧、紧邻老城核心的市级综合公园，园内丛台是邯郸城市原点与历史地标。',
    rentFeature:
      '公共绿地不参与商业竞价，周边住宅与商业因环境品质获得一定溢价。',
    examPoint:
      '考点：城市公园属于公共绿地，承担生态、休闲与文化功能，是城市空间结构的重要组成部分。',
  },
  {
    id: 'fuyang-longhu-green',
    name: '滏阳河生态廊道与龙湖公园',
    kind: 'green',
    polygon: [
      [114.502, 36.5822],
      [114.5066, 36.582],
      [114.5066, 36.6094],
      [114.516, 36.6096],
      [114.5162, 36.6178],
      [114.505, 36.618],
      [114.5018, 36.62],
      [114.5016, 36.6378],
    ],
    center: [114.5105, 36.6135],
    focusZoom: 15.4,
    quickLabel: '龙湖·滏阳河',
    locationFeature:
      '滏阳河自南向北穿城而过，东岸龙湖公园与滨河绿带连通成网，是主城东部的生态廊道。',
    rentFeature:
      '滨水生态空间提升周边居住环境品质，沿河住宅与休闲商业获得景观溢价。',
    examPoint:
      '考点：河流与绿地对城市环境、居住品质具有综合效益，体现城市空间结构中的生态廊道作用。',
  },
  {
    id: 'east-new-residential',
    name: '东区现代居住片区',
    kind: 'residential',
    polygon: [
      [114.518, 36.6014],
      [114.54, 36.601],
      [114.5516, 36.6018],
      [114.5518, 36.624],
      [114.54, 36.6336],
      [114.522, 36.6338],
      [114.5178, 36.624],
    ],
    center: [114.534, 36.6165],
    focusZoom: 14.4,
    locationFeature:
      '滏东大街以东的新城片区，路网规整、居住小区成片分布，是主城人口疏解的主要承接地。',
    rentFeature:
      '距市中心有一定距离，居住付租能力占优，地租整体处于中等偏低水平。',
    examPoint:
      '考点：住宅区是城市中最广泛的土地利用方式，多分布在地租中等、环境较好的新城或城市外围。',
  },
  {
    id: 'north-residential',
    name: '北部生活居住片区',
    kind: 'residential',
    polygon: [
      [114.4644, 36.624],
      [114.482, 36.6236],
      [114.5, 36.6242],
      [114.5002, 36.64],
      [114.488, 36.6466],
      [114.47, 36.6468],
      [114.4642, 36.638],
    ],
    center: [114.482, 36.6345],
    focusZoom: 14.4,
    locationFeature:
      '联纺路、北仓路一带的成熟生活区，紧邻老城北部，商业与公共服务配套完善。',
    rentFeature:
      '以居住付租能力主导，靠近联纺路等主干道的地块地租略高，内部街坊较低。',
    examPoint:
      '考点：居住区需配套商业与公共服务设施，主干道沿线往往形成次级商业带与地租小高点。',
  },
  {
    id: 'south-residential',
    name: '南部传统居住片区',
    kind: 'residential',
    polygon: [
      [114.4664, 36.5764],
      [114.49, 36.576],
      [114.4996, 36.5768],
      [114.4998, 36.593],
      [114.492, 36.6016],
      [114.474, 36.6018],
      [114.4662, 36.594],
    ],
    center: [114.483, 36.5895],
    focusZoom: 14.4,
    locationFeature:
      '和平路以南的邯山区传统居住片区，街巷密集、生活气息浓厚，是典型的老城居住区。',
    rentFeature:
      '传统居住区地租总体偏低，沿和平路商业带与主干道交叉口处略高。',
    examPoint:
      '考点：老城区居住密度高、街巷狭窄，交通拥堵与设施老化是城市更新需要解决的主要问题。',
  },
  {
    id: 'fuxing-legacy-industrial',
    name: '复兴区老工业转型区（原邯钢片区）',
    kind: 'industrial',
    polygon: [
      [114.4224, 36.5884],
      [114.44, 36.588],
      [114.4554, 36.589],
      [114.4558, 36.604],
      [114.448, 36.6136],
      [114.43, 36.6138],
      [114.4222, 36.603],
    ],
    center: [114.44, 36.601],
    focusZoom: 14.2,
    quickLabel: '原邯钢转型区',
    locationFeature:
      '京广铁路以西、主城西侧的老工业区，原邯钢等重化企业曾长期紧邻城区布局。',
    rentFeature:
      '工业付租能力低，老厂区占地大、单位面积产值与地租均明显低于商业和居住用地。',
    examPoint:
      '考点：老重工业距主城过近且位于冬季西北风上风向，污染物易输入主城；「工业退城进园」与环保搬迁是必然选择。',
  },
  {
    id: 'handan-etdz-industrial',
    name: '邯郸经济技术开发区',
    kind: 'industrial',
    polygon: [
      [114.5604, 36.5724],
      [114.59, 36.572],
      [114.6136, 36.5728],
      [114.6138, 36.592],
      [114.6, 36.6076],
      [114.575, 36.6078],
      [114.5602, 36.596],
    ],
    center: [114.586, 36.5905],
    focusZoom: 13.8,
    quickLabel: '东郊经开区',
    locationFeature:
      '东郊外围、临近东环高速的现代产业园区，与主城之间保留卫生防护与生态缓冲空间。',
    rentFeature:
      '外围园区地租较低，以土地成本与交通干线优势承接产业转移与新建项目。',
    examPoint:
      '考点：工业区向城市外围、交通干线附近集聚，可降低地租与污染影响，并形成规模效益。',
  },
  {
    id: 'hebeu-education',
    name: '河北工程大学新校区与东北部科教片区',
    kind: 'education',
    polygon: [
      [114.5664, 36.6414],
      [114.584, 36.641],
      [114.6016, 36.642],
      [114.6018, 36.656],
      [114.592, 36.6636],
      [114.574, 36.6638],
      [114.5662, 36.654],
    ],
    center: [114.584, 36.6525],
    focusZoom: 14.8,
    quickLabel: '河北工程大学',
    locationFeature:
      '东北部科教片区，以河北工程大学新校区为核心，集聚高校、科研与配套居住空间。',
    rentFeature:
      '文教用地以公共服务为主，高校周边形成配套商业与居住的次级地租高点。',
    examPoint:
      '考点：文教科研区依托高校与科研机构集聚，带动周边产业、居住与交通空间结构变化。',
  },
]

/** 多城市列表（后续可追加成都等城市） */
export const URBAN_CITIES: UrbanCity[] = [
  {
    id: 'handan',
    name: '邯郸市',
    subtitle: '华北温带季风历史名城 · 老城—新区—外围园区的典型空间结构',
    center: [114.476, 36.612],
    zoom: 11.6,
    minZoom: 11,
    maxZoom: 18,
    zones: HANDAN_ZONES,
    roads: HANDAN_ROADS,
    wind: {
      climateLabel: '温带季风气候',
      offHint: '开启风向检验：对比冬夏两季盛行风向下，主城与两处工业区的相对位置。',
      summerLabel: '夏季东南风',
      summerText:
        '夏季盛行东南风：东郊经开区位于主城上风向（东南侧），重污染企业若布局于此易把污染物带入主城；复兴区老厂区位于下风向。',
      winterLabel: '冬季西北风',
      winterText:
        '冬季盛行西北风：复兴区老厂区位于主城上风向（西北侧），污染物直接输入主城，因此必须「工业退城进园」与环保搬迁；东郊经开区位于下风向且远离主城。',
    },
  },
]

/** 按 id 取城市 */
export function findUrbanCity(id: string | null | undefined): UrbanCity {
  return URBAN_CITIES.find((city) => city.id === id) ?? URBAN_CITIES[0]
}
