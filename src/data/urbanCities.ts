/**
 * 城市空间数据（邯郸市 + 成都市双城对比）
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

/** 盛行风向箭头方向（风从哪来 → 吹向哪去） */
export type WindDir = 'se-to-nw' | 'nw-to-se' | 'ne-to-sw'

/** 城市盛行风向检验文案 */
export interface UrbanWind {
  /** 气候类型短标签 */
  climateLabel: string
  /** 未开启风向检验时的引导文案 */
  offHint: string
  /** 夏季风名称 */
  summerLabel: string
  /** 夏季风箭头方向 */
  summerDir: WindDir
  /** 夏季风与工业区选址解说 */
  summerText: string
  /** 冬季风名称 */
  winterLabel: string
  /** 冬季风箭头方向 */
  winterDir: WindDir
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
  wind: UrbanWind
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

/** 成都本地离线兜底路网与水系（天府大道、蜀都大道、二环 / 三环 / 绕城、宝成 / 成昆铁路、锦江） */
const CHENGDU_ROADS: UrbanLineCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: '人民南路—天府大道', kind: 'road' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [104.070, 30.72],
          [104.069, 30.69],
          [104.067, 30.66],
          [104.067, 30.63],
          [104.071, 30.6],
          [104.076, 30.57],
          [104.08, 30.54],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '蜀都大道', kind: 'road' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [103.99, 30.665],
          [104.02, 30.661],
          [104.045, 30.658],
          [104.067, 30.657],
          [104.095, 30.655],
          [104.125, 30.652],
          [104.16, 30.648],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '二环路', kind: 'road' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [104.065, 30.706],
          [104.092, 30.698],
          [104.112, 30.68],
          [104.118, 30.655],
          [104.112, 30.63],
          [104.093, 30.614],
          [104.065, 30.608],
          [104.037, 30.614],
          [104.018, 30.63],
          [104.012, 30.655],
          [104.018, 30.68],
          [104.038, 30.698],
          [104.065, 30.706],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '三环路', kind: 'road' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [104.065, 30.745],
          [104.108, 30.735],
          [104.145, 30.712],
          [104.165, 30.675],
          [104.168, 30.64],
          [104.148, 30.602],
          [104.112, 30.58],
          [104.065, 30.575],
          [104.018, 30.582],
          [103.982, 30.605],
          [103.962, 30.64],
          [103.967, 30.678],
          [103.99, 30.712],
          [104.025, 30.735],
          [104.065, 30.745],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '绕城高速', kind: 'highway' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [104.065, 30.8],
          [104.135, 30.79],
          [104.19, 30.755],
          [104.218, 30.7],
          [104.222, 30.64],
          [104.195, 30.58],
          [104.14, 30.535],
          [104.065, 30.52],
          [103.99, 30.535],
          [103.925, 30.58],
          [103.892, 30.64],
          [103.9, 30.705],
          [103.935, 30.758],
          [103.995, 30.79],
          [104.065, 30.8],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '宝成铁路', kind: 'rail' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [104.095, 30.76],
          [104.084, 30.73],
          [104.075, 30.7],
          [104.066, 30.672],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '成昆铁路', kind: 'rail' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [104.066, 30.672],
          [104.055, 30.64],
          [104.048, 30.605],
          [104.04, 30.57],
          [104.03, 30.53],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: '锦江（府南河）', kind: 'river' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [104.035, 30.7],
          [104.04, 30.68],
          [104.05, 30.668],
          [104.06, 30.66],
          [104.068, 30.65],
          [104.075, 30.638],
          [104.082, 30.622],
          [104.086, 30.605],
          [104.088, 30.585],
        ],
      },
    },
  ],
}

/** 成都市 10 块功能分区（WGS-84，互不重叠，涵盖五大功能区） */
const CHENGDU_ZONES: UrbanZone[] = [
  {
    id: 'chunxi-taikooli',
    name: '春熙路 · 太古里核心商圈',
    kind: 'commercial',
    polygon: [
      [104.0675, 30.649],
      [104.086, 30.649],
      [104.0875, 30.655],
      [104.085, 30.662],
      [104.069, 30.662],
      [104.0665, 30.6555],
    ],
    center: [104.077, 30.656],
    focusZoom: 16.0,
    quickLabel: '春熙路·太古里',
    locationFeature:
      '成都老城中心、春熙路与太古里交汇处，多条地铁与主干道在此汇聚，是全市客流与商业活力最集中的核心地段。',
    rentFeature:
      '全市商业地租峰值所在，商业付租能力远高于居住与工业；由核心向外围，地租随距离增加迅速递减。',
    examPoint:
      '考点：城市中心十字路口交通通达度最高、消费人群最密集，商业付租能力最强，形成地租峰值与核心商业区。',
  },
  {
    id: 'jiaozi-financial-cbd',
    name: '交子公园金融商务区（城南新 CBD）',
    kind: 'commercial',
    polygon: [
      [104.0565, 30.5695],
      [104.0805, 30.5695],
      [104.0815, 30.58],
      [104.078, 30.5905],
      [104.0585, 30.5905],
      [104.0555, 30.58],
    ],
    center: [104.068, 30.58],
    focusZoom: 15.5,
    quickLabel: '交子金融城',
    locationFeature:
      '天府大道南段、交子公园两侧的城南新 CBD，是特大城市沿主轴南拓形成的新金融商务中心。',
    rentFeature:
      '作为多中心体系的商务副中心，地租仅次于老城核心商圈，高端办公与商业付租能力突出。',
    examPoint:
      '考点：特大城市通过建设副中心疏解老城功能，交通主轴与规划政策共同塑造新的地租高值区。',
  },
  {
    id: 'huanhuaxi-park',
    name: '浣花溪公园与杜甫草堂生态区',
    kind: 'green',
    polygon: [
      [104.0195, 30.6535],
      [104.0405, 30.6535],
      [104.041, 30.662],
      [104.038, 30.6705],
      [104.021, 30.6705],
      [104.0185, 30.662],
    ],
    center: [104.029, 30.662],
    focusZoom: 15.6,
    quickLabel: '浣花溪·草堂',
    locationFeature:
      '城西锦江畔的滨水公园与杜甫草堂历史文化区，是主城西部重要的城市绿肺与文化地标。',
    rentFeature:
      '公共绿地与文化景观提升周边居住环境品质，带动邻近住宅与文旅商业获得环境溢价。',
    examPoint:
      '考点：公园绿地与历史文化资源兼具生态、休憩与文化功能，是影响居住区品质与地租的重要环境因素。',
  },
  {
    id: 'qinglong-lake-wetland',
    name: '青龙湖湿地公园（环城生态带）',
    kind: 'green',
    polygon: [
      [104.1735, 30.6265],
      [104.21, 30.6265],
      [104.2105, 30.64],
      [104.207, 30.6545],
      [104.176, 30.6545],
      [104.1725, 30.64],
    ],
    center: [104.192, 30.64],
    focusZoom: 14.4,
    quickLabel: '青龙湖湿地',
    locationFeature:
      '位于主城东南部、环城生态带上的大型湿地公园，介于中心城区与龙泉驿经开区之间。',
    rentFeature:
      '生态用地本身不参与地租竞价，但作为卫生防护与生态隔离带，有效降低东郊工业对主城的环境影响。',
    examPoint:
      '考点：城市生态廊道与卫生防护林带可隔离工业污染，体现城市功能分区中「环境隔离与生态优先」的布局原则。',
  },
  {
    id: 'west-residential',
    name: '城西（青羊 · 浣花溪外侧）宜居片区',
    kind: 'residential',
    polygon: [
      [103.979, 30.649],
      [104.0125, 30.647],
      [104.013, 30.672],
      [104.006, 30.6895],
      [103.99, 30.6905],
      [103.9795, 30.681],
      [103.9785, 30.662],
    ],
    center: [103.996, 30.668],
    focusZoom: 14.2,
    quickLabel: '城西宜居片区',
    locationFeature:
      '城西（青羊区）浣花溪外侧的成熟宜居片区，上风上水、紧邻历史文化绿地，文教与生活配套完善。',
    rentFeature:
      '依托良好环境与历史文脉，居住付租能力较强，地租处于主城中等偏上水平。',
    examPoint:
      '考点：环境质量、文化氛围与公共服务影响居住区分化，高环境品质片区更易形成中高端居住区。',
  },
  {
    id: 'south-high-tech-residential',
    name: '城南（高新 · 大源）现代居住片区',
    kind: 'residential',
    polygon: [
      [104.0165, 30.5605],
      [104.0485, 30.5595],
      [104.049, 30.593],
      [104.045, 30.6065],
      [104.025, 30.607],
      [104.0155, 30.596],
      [104.016, 30.575],
    ],
    center: [104.033, 30.583],
    focusZoom: 14.2,
    quickLabel: '城南高新居住',
    locationFeature:
      '城南高新片区、紧邻交子金融城与软件园的大源现代居住板块，就业岗位密集、职住联系紧密。',
    rentFeature:
      '靠近就业中心但远离重工业污染，居住付租能力稳定，地租处于中等偏高水平。',
    examPoint:
      '考点：产业与居住就近布局可缩短通勤、实现职住平衡，是现代特大城市多中心空间结构的典型做法。',
  },
  {
    id: 'east-panchenggang-residential',
    name: '城东（攀成钢 · 东二环外）更新居住片区',
    kind: 'residential',
    polygon: [
      [104.1035, 30.62],
      [104.1405, 30.6195],
      [104.141, 30.638],
      [104.136, 30.6525],
      [104.116, 30.653],
      [104.104, 30.646],
      [104.1025, 30.63],
    ],
    center: [104.122, 30.636],
    focusZoom: 14.4,
    quickLabel: '城东更新居住',
    locationFeature:
      '东二环外原攀成钢等老工业用地「退二进三」更新形成的高密度现代商住片区。',
    rentFeature:
      '工业搬迁释放的存量土地转为商住用途后地租显著抬升，更新区依托主干道交通获得较高居住付租能力。',
    examPoint:
      '考点：城市老工业区「退二进三」优化土地利用结构，改善中心城区环境并提升土地价值。',
  },
  {
    id: 'longquanyi-etdz-industrial',
    name: '成都经开区（龙泉驿汽车制造基地）',
    kind: 'industrial',
    polygon: [
      [104.2235, 30.5465],
      [104.2835, 30.546],
      [104.284, 30.573],
      [104.276, 30.593],
      [104.238, 30.5935],
      [104.223, 30.58],
      [104.2225, 30.56],
    ],
    center: [104.254, 30.57],
    focusZoom: 13.6,
    quickLabel: '龙泉驿经开区',
    locationFeature:
      '成都东南外围、临近高速干线的汽车制造产业基地，与主城之间以青龙湖环城生态带隔离缓冲。',
    rentFeature:
      '外围园区地租较低，依托高速交通与土地成本优势承接现代制造业项目。',
    examPoint:
      '考点：重工业布局在城市外围下风向、交通干线附近并有生态隔离带，可降低地租成本与污染影响。',
  },
  {
    id: 'gaoxin-west-industrial',
    name: '高新西区（电子信息产业园）',
    kind: 'industrial',
    polygon: [
      [103.9035, 30.7215],
      [103.9505, 30.721],
      [103.9515, 30.743],
      [103.946, 30.7665],
      [103.911, 30.767],
      [103.9025, 30.752],
    ],
    center: [103.927, 30.744],
    focusZoom: 13.8,
    quickLabel: '高新西区产业园',
    locationFeature:
      '城西高新西区电子信息产业园，依托高校科研资源集聚集成电路、软件与智能制造等高新技术产业。',
    rentFeature:
      '高新技术产业单位面积产值高、地租承受力较强，园区以洁净生产为主，不布局重污染工序。',
    examPoint:
      '考点：高新技术园区依托高校与科研机构与洁净环境布局，对城市大气与水体污染影响小。',
  },
  {
    id: 'scu-wangjiang-education',
    name: '四川大学望江校区与科华文教片区',
    kind: 'education',
    polygon: [
      [104.0655, 30.6235],
      [104.0905, 30.6235],
      [104.091, 30.632],
      [104.088, 30.6405],
      [104.069, 30.641],
      [104.0645, 30.633],
    ],
    center: [104.078, 30.632],
    focusZoom: 15.4,
    quickLabel: '川大望江片区',
    locationFeature:
      '锦江畔的四川大学望江校区与科华文教片区，高校与科研机构密集，是成都历史最悠久的高教集聚区。',
    rentFeature:
      '文教用地以公共服务为主，高校周边依托师生消费形成配套商业与居住的次级地租高点。',
    examPoint:
      '考点：文教科研区依托高校与科研机构集聚，提升城市创新能力并带动周边产业与居住空间发展。',
  },
]

/** 多城市列表：邯郸市 / 成都市双城对比 */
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
      summerDir: 'se-to-nw',
      summerText:
        '夏季盛行东南风：东郊经开区位于主城上风向（东南侧），重污染企业若布局于此易把污染物带入主城；复兴区老厂区位于下风向。',
      winterLabel: '冬季西北风',
      winterDir: 'nw-to-se',
      winterText:
        '冬季盛行西北风：复兴区老厂区位于主城上风向（西北侧），污染物直接输入主城，因此必须「工业退城进园」与环保搬迁；东郊经开区位于下风向且远离主城。',
    },
  },
  {
    id: 'chengdu',
    name: '成都市',
    subtitle: '西南盆地多中心特大城市 · 环形放射路网与「退二进三」演化',
    center: [104.045, 30.635],
    zoom: 10.6,
    minZoom: 10,
    maxZoom: 18,
    zones: CHENGDU_ZONES,
    roads: CHENGDU_ROADS,
    wind: {
      climateLabel: '亚热带季风（盆地地形）',
      offHint:
        '开启风向检验：观察成都常年偏北/东北主导风与盆地高静风率下，主城与东郊/西区产业园的空间布局。',
      summerLabel: '夏季偏东南风',
      summerDir: 'se-to-nw',
      summerText:
        '夏季受偏东南风影响且盆地静风率高：主城与龙泉驿经开区之间依托青龙湖环城生态绿带隔离缓冲，同时严格限制重污染高排放工业。',
      winterLabel: '常年/冬东北风',
      winterDir: 'ne-to-sw',
      winterText:
        '受龙门山脉与盆地地形影响，成都常年及冬季主导风向为偏北/东北风：龙泉驿经开区位于东南外围避开正上风向，高新西区以洁净电子信息产业为主减少大气影响。',
    },
  },
]

/** 按 id 取城市 */
export function findUrbanCity(id: string | null | undefined): UrbanCity {
  return URBAN_CITIES.find((city) => city.id === id) ?? URBAN_CITIES[0]
}
