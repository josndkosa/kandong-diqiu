<script setup lang="ts">
/**
 * 城市空间实验室（S6 · 多城市可扩展）
 *
 * - MapLibre 底图完全本地构造：支持高清卫星 / 标准街道 / 离线矢量三底图切换，
 *   卫星用 Esri 影像、标准地图用按需加载的 OpenFreeMap 矢量街道（均免 Key）；
 *   外网不可达时静默降级为离线矢量，绝不白屏。
 * - 功能分区为教学示意多边形（WGS-84），点击分区 / 地标胶囊弹出右侧详解卡。
 * - 地租曲线、盛行风向与工业区选址联动，对应高中地理必修二《城乡空间结构》。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Map as MapLibreMap, Marker as MapLibreMarker, setWorkerUrl } from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSourceSpecification,
  LayerSpecification,
  MapGeoJSONFeature,
  StyleSpecification,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import LandRentChart from '@/components/urban/LandRentChart.vue'
import {
  URBAN_CITIES,
  URBAN_ZONE_COLORS,
  URBAN_ZONE_LABELS,
  findUrbanCity,
} from '@/data/urbanCities'
import type { UrbanZoneKind } from '@/data/urbanCities'

type TabId = 'zones' | 'wind'
type WindMode = 'off' | 'summer' | 'winter'
type BasemapMode = 'satellite' | 'street' | 'vector'

// 指定本地打包的 Worker 文件，避免 dev / 生产环境的 worker URL 失效
setWorkerUrl(maplibreWorkerUrl)

const route = useRoute()
const router = useRouter()

const selectedCityId = ref(
  findUrbanCity(typeof route.query.city === 'string' ? route.query.city : '').id,
)
const city = computed(() => findUrbanCity(selectedCityId.value))

/** 地址栏 ?city= 与当前城市双向同步（浏览器前进后退 / 从地球直达） */
watch(
  () => route.query.city,
  (id) => {
    const next = findUrbanCity(typeof id === 'string' ? id : '')
    if (next.id !== selectedCityId.value) selectedCityId.value = next.id
  },
)

function selectCity(id: string): void {
  if (id === city.value.id) return
  selectedCityId.value = id
  if (route.query.city !== id) {
    void router.replace({ query: { ...route.query, city: id } })
  }
}

/* ================= 地图常量 ================= */

const ESRI_SATELLITE_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
// OpenFreeMap 矢量街道底图：免 Key、无水印、WGS-84，含建筑轮廓与中文路名，Z18 仍保持矢量锐利
const OPENFREEMAP_SOURCE_URL = 'https://tiles.openfreemap.org/planet'
const OPENFREEMAP_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'
const MAP_ATTRIBUTION =
  '底图来源 © Esri, Maxar, Earthstar Geographics, OpenFreeMap, OpenStreetMap contributors（WGS-84）；功能分区为基于公开地理坐标整理的教学示意分区，非官方控制性详细规划。'

const ZONE_KINDS: UrbanZoneKind[] = [
  'commercial',
  'residential',
  'industrial',
  'green',
  'education',
]

const ROAD_LAYER_IDS = ['roads-road', 'roads-highway', 'roads-rail', 'roads-river'] as const

/** OpenFreeMap 矢量街道图层（从下到上顺序）：全部插入到 zones-fill 之下 */
const STREET_LAYER_IDS = [
  'ofm-landuse',
  'ofm-park',
  'ofm-landcover',
  'ofm-water',
  'ofm-waterway',
  'ofm-building',
  'ofm-rail',
  'ofm-road-casing',
  'ofm-road-minor',
  'ofm-road-secondary',
  'ofm-road-primary',
  'ofm-road-motorway',
  'ofm-road-label',
  'ofm-water-label',
  'ofm-poi-label',
  'ofm-place-label',
] as const

const zoneColor = (kind: UrbanZoneKind): string => URBAN_ZONE_COLORS[kind]
const zoneLabel = (kind: UrbanZoneKind): string => URBAN_ZONE_LABELS[kind]

/* ================= 面板状态 ================= */

const tab = ref<TabId>('zones')
const basemap = ref<BasemapMode>('satellite')
const tiltOn = ref(false)
const showLabels = ref(true)
const showZones = ref(true)
const zoneOpacity = ref(42)
const kindVisible = ref<Record<UrbanZoneKind, boolean>>({
  commercial: true,
  residential: true,
  industrial: true,
  green: true,
  education: true,
})
const selectedZoneId = ref<string | null>(null)
const chartKind = ref<UrbanZoneKind | null>(null)
const windMode = ref<WindMode>('off')
const basemapNotice = ref(false)
const mapReady = ref(false)
const zoomLevel = ref(city.value.zoom)
const mapError = ref('')

const selectedZone = computed(
  () => city.value.zones.find((zone) => zone.id === selectedZoneId.value) ?? null,
)

const chartActiveKind = computed<UrbanZoneKind | null>(
  () => selectedZone.value?.kind ?? chartKind.value,
)

const kindCounts = computed(() => {
  const counts: Record<UrbanZoneKind, number> = {
    commercial: 0,
    residential: 0,
    industrial: 0,
    green: 0,
    education: 0,
  }
  for (const zone of city.value.zones) counts[zone.kind] += 1
  return counts
})

const quickZones = computed(() =>
  city.value.zones
    .filter((zone) => zone.quickLabel)
    .map((zone) => ({ id: zone.id, label: zone.quickLabel as string })),
)

const windText = computed(() => {
  const wind = city.value.wind
  if (windMode.value === 'off') return wind.offHint
  if (windMode.value === 'summer') return wind.summerText
  return wind.winterText
})

const windBadge = computed(() => {
  const wind = city.value.wind
  return windMode.value === 'summer' ? wind.summerLabel : wind.winterLabel
})

/* ================= 地图运行时 ================= */

const mapEl = ref<HTMLDivElement | null>(null)
let map: MapLibreMap | null = null
let markers: { marker: MapLibreMarker; kind: UrbanZoneKind }[] = []
let basemapDegraded = false

const BASE_STYLE: StyleSpecification = {
  version: 8,
  glyphs: OPENFREEMAP_GLYPHS,
  sources: {},
  layers: [
    {
      id: 'backdrop',
      type: 'background',
      paint: { 'background-color': '#050914' },
    },
  ],
}

/** 中文优先的地名表达式：有 name:zh 用中文，否则退回 name */
const OFM_TEXT_FIELD = [
  'coalesce',
  ['get', 'name:zh'],
  ['get', 'name'],
] as unknown as ExpressionSpecification

const OFM_FONT = ['Noto Sans Regular']
const OFM_TEXT_HALO = {
  'text-halo-color': '#ffffff',
  'text-halo-width': 1.5,
} as const

let streetLayersReady = false

/** 按需懒加载 OpenFreeMap 矢量底图：仅首次切到「标准地图」时创建，避免默认模式请求外网矢量瓦片与字体 */
function ensureStreetLayers(): void {
  if (!map || streetLayersReady || map.getSource('openfreemap')) return
  if (!map.getLayer('zones-fill')) return

  map.addSource('openfreemap', { type: 'vector', url: OPENFREEMAP_SOURCE_URL })

  const layers: LayerSpecification[] = [
    // 1. 土地利用底色：住宅 / 商业 / 工业
    {
      id: 'ofm-landuse',
      type: 'fill',
      source: 'openfreemap',
      'source-layer': 'landuse',
      paint: {
        'fill-color': [
          'match',
          ['get', 'class'],
          'residential',
          '#ebe7df',
          'commercial',
          '#f0e7da',
          'industrial',
          '#e2e5ea',
          '#ebe7df',
        ],
        'fill-opacity': 0.9,
      },
    },
    // 2. 公园绿地与林地 / 草地
    {
      id: 'ofm-park',
      type: 'fill',
      source: 'openfreemap',
      'source-layer': 'park',
      paint: { 'fill-color': '#cde6be', 'fill-opacity': 0.9 },
    },
    {
      id: 'ofm-landcover',
      type: 'fill',
      source: 'openfreemap',
      'source-layer': 'landcover',
      filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass']]],
      paint: { 'fill-color': '#cde6be', 'fill-opacity': 0.75 },
    },
    // 3. 河湖水面与河道线
    {
      id: 'ofm-water',
      type: 'fill',
      source: 'openfreemap',
      'source-layer': 'water',
      paint: { 'fill-color': '#a6d4f7' },
    },
    {
      id: 'ofm-waterway',
      type: 'line',
      source: 'openfreemap',
      'source-layer': 'waterway',
      paint: {
        'line-color': '#8cc4f0',
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.2, 16, 4],
      },
    },
    // 4. 建筑轮廓（放大到街区级才出现）
    {
      id: 'ofm-building',
      type: 'fill',
      source: 'openfreemap',
      'source-layer': 'building',
      minzoom: 13.5,
      paint: {
        'fill-color': '#dcd7cc',
        'fill-outline-color': '#c7c0b3',
      },
    },
    // 5. 铁路
    {
      id: 'ofm-rail',
      type: 'line',
      source: 'openfreemap',
      'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'rail'],
      paint: {
        'line-color': '#8b95a5',
        'line-width': 1.4,
        'line-dasharray': [3, 3],
      },
    },
    // 6. 道路分级：主干道浅灰描边 → 支路 → 次干道 → 主干道 → 高速
    {
      id: 'ofm-road-casing',
      type: 'line',
      source: 'openfreemap',
      'source-layer': 'transportation',
      filter: [
        'in',
        ['get', 'class'],
        ['literal', ['secondary', 'tertiary', 'primary', 'trunk', 'motorway']],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#cfc8ba',
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          10,
          3.4,
          13,
          5.6,
          15,
          8,
          17,
          10,
          19,
          11.4,
        ],
      },
    },
    {
      id: 'ofm-road-minor',
      type: 'line',
      source: 'openfreemap',
      'source-layer': 'transportation',
      minzoom: 13,
      filter: [
        'in',
        ['get', 'class'],
        ['literal', ['minor', 'service', 'track', 'path']],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.8, 15, 1.6, 17, 2.8, 19, 4],
      },
    },
    {
      id: 'ofm-road-secondary',
      type: 'line',
      source: 'openfreemap',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.2, 13, 2.4, 15, 4, 17, 5.8, 19, 7],
      },
    },
    {
      id: 'ofm-road-primary',
      type: 'line',
      source: 'openfreemap',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'trunk']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#fce08b',
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 13, 3, 15, 5, 17, 7, 19, 8.5],
      },
    },
    {
      id: 'ofm-road-motorway',
      type: 'line',
      source: 'openfreemap',
      'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'motorway'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#f6be5a',
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          10,
          2,
          13,
          4,
          15,
          6.2,
          17,
          8.2,
          19,
          9.5,
        ],
      },
    },
    // 7. 中文标注：道路 / 水系 / POI / 地名
    {
      id: 'ofm-road-label',
      type: 'symbol',
      source: 'openfreemap',
      'source-layer': 'transportation_name',
      minzoom: 12.5,
      layout: {
        'symbol-placement': 'line',
        'text-field': OFM_TEXT_FIELD,
        'text-font': OFM_FONT,
        'text-size': 11.5,
        ...OFM_TEXT_HALO,
      },
      paint: { 'text-color': '#334155' },
    },
    {
      id: 'ofm-water-label',
      type: 'symbol',
      source: 'openfreemap',
      'source-layer': 'water_name',
      minzoom: 12,
      layout: {
        'text-field': OFM_TEXT_FIELD,
        'text-font': OFM_FONT,
        'text-size': 11.5,
        ...OFM_TEXT_HALO,
      },
      paint: { 'text-color': '#2563eb' },
    },
    {
      id: 'ofm-poi-label',
      type: 'symbol',
      source: 'openfreemap',
      'source-layer': 'poi',
      minzoom: 14.5,
      layout: {
        'text-field': OFM_TEXT_FIELD,
        'text-font': OFM_FONT,
        'text-size': 11,
        ...OFM_TEXT_HALO,
      },
      paint: { 'text-color': '#475569' },
    },
    {
      id: 'ofm-place-label',
      type: 'symbol',
      source: 'openfreemap',
      'source-layer': 'place',
      layout: {
        'text-field': OFM_TEXT_FIELD,
        'text-font': OFM_FONT,
        'text-size': 12.5,
        ...OFM_TEXT_HALO,
      },
      paint: { 'text-color': '#1e293b' },
    },
  ]
  // 按从下到上顺序逐一插到 zones-fill 之前，保证彩色功能分区盖在路网与建筑上方
  for (const layer of layers) map.addLayer(layer, 'zones-fill')
  streetLayersReady = true
}

const ZONE_COLOR_EXPR: ExpressionSpecification = [
  'match',
  ['get', 'kind'],
  'commercial',
  URBAN_ZONE_COLORS.commercial,
  'residential',
  URBAN_ZONE_COLORS.residential,
  'industrial',
  URBAN_ZONE_COLORS.industrial,
  'green',
  URBAN_ZONE_COLORS.green,
  'education',
  URBAN_ZONE_COLORS.education,
  URBAN_ZONE_COLORS.industrial,
]

function zonesGeoJson(): GeoJSONSourceSpecification['data'] {
  return {
    type: 'FeatureCollection',
    features: city.value.zones.map((zone) => ({
      type: 'Feature',
      properties: { id: zone.id, name: zone.name, kind: zone.kind },
      geometry: {
        type: 'Polygon',
        coordinates: [[...zone.polygon, zone.polygon[0]]],
      },
    })),
  }
}

function addLayers(): void {
  if (!map) return

  map.addSource('satellite', {
    type: 'raster',
    tiles: [ESRI_SATELLITE_TILES],
    tileSize: 256,
    maxzoom: 18,
  })
  map.addLayer({
    id: 'satellite',
    type: 'raster',
    source: 'satellite',
    paint: { 'raster-opacity': 0.98 },
  })

  map.addSource('zones', { type: 'geojson', data: zonesGeoJson() })
  map.addLayer({
    id: 'zones-fill',
    type: 'fill',
    source: 'zones',
    paint: {
      'fill-color': ZONE_COLOR_EXPR,
      'fill-opacity': zoneOpacity.value / 100,
    },
  })
  map.addLayer({
    id: 'zones-outline',
    type: 'line',
    source: 'zones',
    paint: {
      'line-color': ZONE_COLOR_EXPR,
      'line-width': 1.4,
      'line-opacity': 0.82,
    },
  })

  map.addSource('roads', { type: 'geojson', data: city.value.roads })
  const roadLayers: LayerSpecification[] = [
    {
      id: 'roads-road',
      type: 'line',
      source: 'roads',
      filter: ['==', ['get', 'kind'], 'road'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#b9d8ff',
        'line-width': 1.8,
        'line-opacity': 0.72,
      },
    },
    {
      id: 'roads-highway',
      type: 'line',
      source: 'roads',
      filter: ['==', ['get', 'kind'], 'highway'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#8ff3ff',
        'line-width': 2.4,
        'line-opacity': 0.8,
      },
    },
    {
      id: 'roads-rail',
      type: 'line',
      source: 'roads',
      filter: ['==', ['get', 'kind'], 'rail'],
      paint: {
        'line-color': '#ffd873',
        'line-width': 1.5,
        'line-opacity': 0.75,
        'line-dasharray': [2, 3],
      },
    },
    {
      id: 'roads-river',
      type: 'line',
      source: 'roads',
      filter: ['==', ['get', 'kind'], 'river'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#5cb4ff',
        'line-width': 2.8,
        'line-opacity': 0.8,
      },
    },
  ]
  for (const layer of roadLayers) map.addLayer(layer)

  map.addLayer({
    id: 'zones-active',
    type: 'line',
    source: 'zones',
    filter: ['==', ['get', 'id'], '__none__'],
    paint: {
      'line-color': '#ffffff',
      'line-width': 2.6,
      'line-opacity': 0.95,
    },
  })

  buildMarkers()
  bindMapEvents()
  applyAll()
}

function buildMarkers(): void {
  if (!map) return
  clearMarkers()
  for (const zone of city.value.zones) {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'uz-label'
    el.style.setProperty('--uz-color', zoneColor(zone.kind))
    const dot = document.createElement('span')
    dot.className = 'uz-label__dot'
    const text = document.createElement('span')
    // 地图地标胶囊优先用短名，窄屏下不切边；右侧详情卡仍显示完整全称
    text.textContent = zone.quickLabel ?? zone.name
    el.append(dot, text)
    el.addEventListener('click', (event) => {
      event.stopPropagation()
      selectZone(zone.id, true)
    })
    const marker = new MapLibreMarker({ element: el, anchor: 'bottom' })
      .setLngLat(zone.center)
      .addTo(map)
    markers.push({ marker, kind: zone.kind })
  }
  applyLabelVisibility()
}

function clearMarkers(): void {
  for (const item of markers) item.marker.remove()
  markers = []
}

function bindMapEvents(): void {
  if (!map) return

  map.on('zoom', () => {
    if (map) zoomLevel.value = map.getZoom()
  })

  map.on('click', (event) => {
    // 只要样式加载完成且分区图层已建好即可点击，不等外网瓦片加载完
    if (!map || !mapReady.value || !map.getLayer('zones-fill')) return
    let hits: MapGeoJSONFeature[] = []
    try {
      hits = map.queryRenderedFeatures(event.point, { layers: ['zones-fill'] })
    } catch {
      hits = []
    }
    if (hits.length) {
      const id = String(hits[0].properties?.id ?? '')
      if (id) selectZone(id, false)
    } else {
      closeZoneCard()
    }
  })

  map.on('mouseenter', 'zones-fill', () => {
    if (map) map.getCanvas().style.cursor = 'pointer'
  })
  map.on('mouseleave', 'zones-fill', () => {
    if (map) map.getCanvas().style.cursor = ''
  })

  // 外网瓦片加载失败：仅当前在线底图源报错时静默降级为离线矢量，避免误判非瓦片错误
  map.on('error', (event) => {
    if (basemap.value === 'vector' || basemapDegraded) return
    const sourceId = (event as { sourceId?: string }).sourceId
    const activeSource = basemap.value === 'satellite' ? 'satellite' : 'openfreemap'
    if (sourceId !== activeSource) return
    basemapDegraded = true
    basemap.value = 'vector'
    basemapNotice.value = true
    applyBasemap()
  })
}

function applyBasemap(): void {
  if (!map || !mapReady.value) return
  const mode = basemap.value
  if (mode === 'street') ensureStreetLayers()
  // 标准街道图用浅暖灰底；高清卫星与离线矢量保持深空底
  map.setPaintProperty('backdrop', 'background-color', mode === 'street' ? '#f2efe9' : '#050914')
  map.setLayoutProperty('satellite', 'visibility', mode === 'satellite' ? 'visible' : 'none')
  // 仅离线矢量模式显示本地示意路网；在线卫星 / 标准地图隐藏，避免与真实道路重影
  const roadsVisibility = mode === 'vector' ? 'visible' : 'none'
  for (const id of ROAD_LAYER_IDS) {
    map.setLayoutProperty(id, 'visibility', roadsVisibility)
  }
  // 按需懒加载的 OpenFreeMap 矢量图层：仅「标准地图」模式显示
  const streetVisibility = mode === 'street' ? 'visible' : 'none'
  for (const id of STREET_LAYER_IDS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', streetVisibility)
  }
  // 标准浅色街道图下加强分区边界，保证边界锐利清晰
  const isStreet = mode === 'street'
  map.setPaintProperty('zones-outline', 'line-width', isStreet ? 1.8 : 1.4)
  map.setPaintProperty('zones-outline', 'line-opacity', isStreet ? 0.95 : 0.82)
}

function visibleKindFilter(): FilterSpecification | null {
  const visible = ZONE_KINDS.filter((kind) => kindVisible.value[kind])
  if (visible.length === ZONE_KINDS.length) return null
  if (!visible.length) return ['==', ['get', 'kind'], '__none__']
  return ['in', ['get', 'kind'], ['literal', visible]] as FilterSpecification
}

function applyZoneStyles(): void {
  if (!map || !mapReady.value) return
  const base = zoneOpacity.value / 100
  map.setLayoutProperty('zones-fill', 'visibility', showZones.value ? 'visible' : 'none')
  map.setLayoutProperty('zones-outline', 'visibility', showZones.value ? 'visible' : 'none')
  map.setLayoutProperty('zones-active', 'visibility', showZones.value ? 'visible' : 'none')

  const active = chartActiveKind.value
  if (active) {
    map.setPaintProperty('zones-fill', 'fill-opacity', [
      'case',
      ['==', ['get', 'kind'], active],
      Math.min(0.85, base + 0.2),
      Math.max(0.08, base * 0.55),
    ] as ExpressionSpecification)
  } else {
    map.setPaintProperty('zones-fill', 'fill-opacity', base)
  }

  const kindFilter = visibleKindFilter()
  map.setFilter('zones-fill', kindFilter)
  map.setFilter('zones-outline', kindFilter)
  map.setFilter('zones-active', [
    'all',
    ['==', ['get', 'id'], selectedZoneId.value ?? '__none__'],
    ...(kindFilter ? [kindFilter] : []),
  ] as FilterSpecification)
}

function applyLabelVisibility(): void {
  for (const item of markers) {
    const visible = showLabels.value && kindVisible.value[item.kind]
    item.marker.getElement().style.display = visible ? '' : 'none'
  }
}

function applyAll(): void {
  applyBasemap()
  applyZoneStyles()
  applyLabelVisibility()
}

watch(basemap, (mode) => {
  basemapDegraded = false
  if (mode !== 'vector') basemapNotice.value = false
  applyBasemap()
})
watch(showZones, applyZoneStyles)
watch(showLabels, applyLabelVisibility)
watch(zoneOpacity, applyZoneStyles)
watch(
  kindVisible,
  () => {
    applyZoneStyles()
    applyLabelVisibility()
  },
  { deep: true },
)
watch(tiltOn, () => {
  map?.easeTo({ pitch: tiltOn.value ? 35 : 0, duration: 600 })
})
watch(chartActiveKind, applyZoneStyles)
watch(selectedZoneId, applyZoneStyles)

function updateSourceData(id: string, data: GeoJSONSourceSpecification['data']): void {
  if (!map) return
  const source = map.getSource(id)
  if (!source || !('setData' in source)) return
  ;(source as unknown as { setData: (next: GeoJSONSourceSpecification['data']) => void }).setData(
    data,
  )
}

/** 切换城市：重置选中分区、刷新分区 / 路网数据与地标，并飞到新城市 */
watch(city, () => {
  selectedZoneId.value = null
  chartKind.value = null
  if (!map || !mapReady.value) {
    zoomLevel.value = city.value.zoom
    return
  }
  updateSourceData('zones', zonesGeoJson())
  updateSourceData('roads', city.value.roads)
  map.setMinZoom(city.value.minZoom)
  map.setMaxZoom(city.value.maxZoom)
  buildMarkers()
  applyAll()
  map.flyTo({
    center: city.value.center,
    zoom: city.value.zoom,
    pitch: tiltOn.value ? 35 : 0,
    duration: 800,
  })
})

/* ================= 交互 ================= */

function selectZone(id: string, fly: boolean): void {
  const zone = city.value.zones.find((item) => item.id === id)
  if (!zone) return
  selectedZoneId.value = id
  if (fly && map) {
    map.flyTo({
      center: zone.center,
      zoom: zone.focusZoom,
      pitch: tiltOn.value ? 35 : 0,
      duration: 900,
    })
  }
}

function closeZoneCard(): void {
  selectedZoneId.value = null
}

function showCity(): void {
  map?.flyTo({
    center: city.value.center,
    zoom: city.value.zoom,
    pitch: tiltOn.value ? 35 : 0,
    duration: 800,
  })
}

function zoomToStreet(): void {
  if (!selectedZone.value || !map) return
  zoneOpacity.value = 22
  map.flyTo({
    center: selectedZone.value.center,
    zoom: Math.max(16.5, selectedZone.value.focusZoom),
    pitch: tiltOn.value ? 35 : 0,
    duration: 900,
  })
}

function toggleKind(kind: UrbanZoneKind): void {
  kindVisible.value = { ...kindVisible.value, [kind]: !kindVisible.value[kind] }
}

function onSelectKind(kind: UrbanZoneKind): void {
  // 关闭分区详情卡，确保地租图点选能立即主导地图高亮
  selectedZoneId.value = null
  chartKind.value = chartKind.value === kind ? null : kind
}

function setWind(mode: WindMode): void {
  windMode.value = mode
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeZoneCard()
}

/* ================= 生命周期 ================= */

onMounted(() => {
  if (!mapEl.value) return
  let instance: MapLibreMap
  try {
    instance = new MapLibreMap({
      container: mapEl.value,
      style: BASE_STYLE,
      center: city.value.center,
      zoom: city.value.zoom,
      minZoom: city.value.minZoom,
      maxZoom: city.value.maxZoom,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
    })
    map = instance
  } catch {
    mapError.value = '当前浏览器无法初始化 MapLibre 地图（可能不支持 WebGL）。'
    return
  }

  instance.on('load', () => {
    mapReady.value = true
    addLayers()
    zoomLevel.value = instance.getZoom()
  })

  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  clearMarkers()
  if (map) {
    map.remove()
    map = null
  }
  mapReady.value = false
})
</script>

<template>
  <div class="urban-page">
    <div ref="mapEl" class="urban-map"></div>

    <!-- 动态风向流线（不拦截指针） -->
    <div
      v-if="windMode !== 'off'"
      class="wind-layer"
      :class="windMode === 'summer' ? 'is-summer' : 'is-winter'"
      aria-hidden="true"
    >
      <svg viewBox="0 0 1200 720" preserveAspectRatio="xMidYMid slice">
        <defs>
          <marker
            id="wind-arrow-summer"
            viewBox="0 0 10 10"
            refX="7.5"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto"
          >
            <path d="M1 1.5 L8.5 5 L1 8.5 Z" fill="rgba(124, 238, 255, 0.9)" />
          </marker>
          <marker
            id="wind-arrow-winter"
            viewBox="0 0 10 10"
            refX="7.5"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto"
          >
            <path d="M1 1.5 L8.5 5 L1 8.5 Z" fill="rgba(255, 207, 90, 0.92)" />
          </marker>
        </defs>

        <!-- 夏季东南风：由东南（右下）吹向西北（左上），虚线从起点流向终点 -->
        <g v-if="windMode === 'summer'" class="wind-arrows">
          <path class="wind-arrow-path" d="M1150 620 L850 320" marker-end="url(#wind-arrow-summer)" />
          <path class="wind-arrow-path" d="M1000 620 L700 320" marker-end="url(#wind-arrow-summer)" />
          <path class="wind-arrow-path" d="M850 620 L550 320" marker-end="url(#wind-arrow-summer)" />
          <path class="wind-arrow-path" d="M700 620 L400 320" marker-end="url(#wind-arrow-summer)" />
          <path class="wind-arrow-path" d="M550 620 L250 320" marker-end="url(#wind-arrow-summer)" />
          <path class="wind-arrow-path" d="M400 620 L100 320" marker-end="url(#wind-arrow-summer)" />
        </g>

        <!-- 冬季西北风：由西北（左上）吹向东南（右下），虚线从起点流向终点 -->
        <g v-else-if="windMode === 'winter'" class="wind-arrows">
          <path class="wind-arrow-path" d="M50 100 L350 400" marker-end="url(#wind-arrow-winter)" />
          <path class="wind-arrow-path" d="M200 100 L500 400" marker-end="url(#wind-arrow-winter)" />
          <path class="wind-arrow-path" d="M350 100 L650 400" marker-end="url(#wind-arrow-winter)" />
          <path class="wind-arrow-path" d="M500 100 L800 400" marker-end="url(#wind-arrow-winter)" />
          <path class="wind-arrow-path" d="M650 100 L950 400" marker-end="url(#wind-arrow-winter)" />
          <path class="wind-arrow-path" d="M800 100 L1100 400" marker-end="url(#wind-arrow-winter)" />
        </g>
      </svg>
      <span class="wind-badge">{{ windBadge }}</span>
    </div>

    <!-- 左侧控制面板 -->
    <aside class="urban-side glass">
      <header class="urban-head">
        <h1 class="urban-title">城市空间 · 卫星近景与功能分区</h1>
        <p class="urban-sub">{{ city.subtitle }}</p>
        <div class="city-row">
          <div class="city-pills">
            <button
              v-for="item in URBAN_CITIES"
              :key="item.id"
              type="button"
              class="city-pill"
              :class="{ 'is-active': item.id === city.id }"
              @click="selectCity(item.id)"
            >
              {{ item.name }}
            </button>
          </div>
          <div class="city-actions">
            <button type="button" class="mini-btn" @click="showCity">全城视角</button>
            <RouterLink class="mini-btn" to="/lab/earth-motion">返回太空地球</RouterLink>
          </div>
        </div>
      </header>

      <div class="urban-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="urban-tab"
          :class="{ 'is-active': tab === 'zones' }"
          :aria-selected="tab === 'zones'"
          @click="tab = 'zones'"
        >
          功能分区
        </button>
        <button
          type="button"
          role="tab"
          class="urban-tab"
          :class="{ 'is-active': tab === 'wind' }"
          :aria-selected="tab === 'wind'"
          @click="tab = 'wind'"
        >
          地租与风向
        </button>
      </div>

      <div class="urban-body">
        <p v-if="mapError" class="satellite-note">{{ mapError }}</p>

        <!-- Tab 1：功能分区 -->
        <template v-if="tab === 'zones'">
          <section class="block block--tight">
            <div class="block__head"><span>底图与视角</span></div>
            <div class="seg">
              <button
                type="button"
                class="seg__item"
                :class="{ 'is-active': basemap === 'satellite' }"
                @click="basemap = 'satellite'"
              >
                高清卫星
              </button>
              <button
                type="button"
                class="seg__item"
                :class="{ 'is-active': basemap === 'street' }"
                @click="basemap = 'street'"
              >
                标准地图
              </button>
              <button
                type="button"
                class="seg__item"
                :class="{ 'is-active': basemap === 'vector' }"
                @click="basemap = 'vector'"
              >
                离线矢量
              </button>
            </div>
            <div class="seg">
              <button
                type="button"
                class="seg__item"
                :class="{ 'is-active': !tiltOn }"
                @click="tiltOn = false"
              >
                2D 俯视
              </button>
              <button
                type="button"
                class="seg__item"
                :class="{ 'is-active': tiltOn }"
                @click="tiltOn = true"
              >
                斜视 35°
              </button>
            </div>
            <p v-if="basemapNotice" class="satellite-note">
              外网底图暂不可达，已切离线矢量底图
            </p>
          </section>

          <section class="block">
            <div class="row">
              <label class="switch">
                <input v-model="showLabels" type="checkbox" />
                <span class="switch__track"><span class="switch__thumb"></span></span>
                <span class="switch__text">地标标签</span>
              </label>
              <label class="switch">
                <input v-model="showZones" type="checkbox" />
                <span class="switch__track"><span class="switch__thumb"></span></span>
                <span class="switch__text">功能分区着色</span>
              </label>
            </div>
            <div class="block__head">
              <span>分区透明度</span>
              <b>{{ zoneOpacity }}%</b>
            </div>
            <input
              v-model.number="zoneOpacity"
              class="slider"
              type="range"
              min="0"
              max="85"
              step="1"
              aria-label="功能分区透明度"
            />
            <p class="hint">拉低透明度即可对照下方真实卫星街道与屋顶。</p>
          </section>

          <section class="block">
            <div class="block__head"><span>功能类型（点击显隐）</span></div>
            <div class="legend">
              <button
                v-for="kind in ZONE_KINDS"
                :key="kind"
                type="button"
                class="legend__item"
                :class="{ 'is-off': !kindVisible[kind] }"
                @click="toggleKind(kind)"
              >
                <span class="legend__dot" :style="{ background: zoneColor(kind) }"></span>
                <span class="legend__label">{{ zoneLabel(kind) }}</span>
                <span class="legend__count">{{ kindCounts[kind] }}</span>
              </button>
            </div>
          </section>

          <section class="block">
            <div class="block__head"><span>快捷直达地标</span></div>
            <div class="quick">
              <button
                v-for="item in quickZones"
                :key="item.id"
                type="button"
                class="chip"
                :class="{ 'is-active': selectedZoneId === item.id }"
                @click="selectZone(item.id, true)"
              >
                {{ item.label }}
              </button>
            </div>
          </section>
        </template>

        <!-- Tab 2：地租与风向 -->
        <template v-else>
          <section class="block block--tight">
            <div class="block__head">
              <span>城市地租与付租能力</span>
              <b>距市中心距离</b>
            </div>
            <div class="rent-wrap">
              <LandRentChart :active-kind="chartActiveKind" @select-kind="onSelectKind" />
            </div>
            <p class="hint">点击曲线或底部区段：地图上对应类型的功能分区同步提亮。</p>
          </section>

          <section class="block">
            <div class="block__head">
              <span>盛行风向检验</span>
              <b>{{ city.wind.climateLabel }}</b>
            </div>
            <div class="seg">
              <button
                type="button"
                class="seg__item"
                :class="{ 'is-active': windMode === 'off' }"
                @click="setWind('off')"
              >
                关闭
              </button>
              <button
                type="button"
                class="seg__item"
                :class="{ 'is-active': windMode === 'summer' }"
                @click="setWind('summer')"
              >
                {{ city.wind.summerLabel }}
              </button>
              <button
                type="button"
                class="seg__item"
                :class="{ 'is-active': windMode === 'winter' }"
                @click="setWind('winter')"
              >
                {{ city.wind.winterLabel }}
              </button>
            </div>
            <p class="wind-text">{{ windText }}</p>
          </section>
        </template>

        <p class="urban-note">{{ MAP_ATTRIBUTION }}</p>
      </div>
    </aside>

    <!-- 右上角分区详解浮卡 -->
    <Transition name="card-pop">
      <aside v-if="selectedZone" class="zone-card glass" aria-label="分区详解">
        <header class="zc-head">
          <div class="zc-titles">
            <h2 class="zc-name">{{ selectedZone.name }}</h2>
            <span class="zc-badge" :style="{ color: zoneColor(selectedZone.kind), borderColor: zoneColor(selectedZone.kind) }">
              {{ zoneLabel(selectedZone.kind) }}
            </span>
          </div>
          <button type="button" class="zc-close" aria-label="关闭分区详解" @click="closeZoneCard">
            <svg viewBox="0 0 14 14" aria-hidden="true">
              <path d="M3.6 3.6l6.8 6.8M10.4 3.6l-6.8 6.8" />
            </svg>
          </button>
        </header>

        <div class="zc-body">
          <div class="zc-line">
            <span class="zc-k">区位特征</span>
            <span class="zc-v">{{ selectedZone.locationFeature }}</span>
          </div>
          <div class="zc-line">
            <span class="zc-k">地租与交通</span>
            <span class="zc-v">{{ selectedZone.rentFeature }}</span>
          </div>
          <div class="zc-line">
            <span class="zc-k">高中地理考点</span>
            <span class="zc-v">{{ selectedZone.examPoint }}</span>
          </div>
        </div>

        <div class="zc-actions">
          <button type="button" class="zc-btn" @click="zoomToStreet">拉近看街道（16.5×）</button>
          <button type="button" class="zc-btn zc-btn--ghost" @click="showCity">恢复全城</button>
        </div>

        <p class="zc-hint">按 Esc 或点击地图空白处关闭</p>
      </aside>
    </Transition>

    <!-- 缩放指示 -->
    <div class="zoom-pill glass" aria-live="polite">
      <span class="zoom-pill__z">Z {{ zoomLevel.toFixed(1) }}</span>
      <span class="zoom-pill__hint">
        {{ zoomLevel >= 16 ? '街道级近景' : zoomLevel >= 14 ? '街区级' : '全城视角' }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.urban-page {
  position: relative;
  height: 100%;
  overflow: hidden;
  background: #050914;
}

.urban-map {
  position: absolute;
  inset: 0;
}

/* ---------- 风向流线层 ---------- */
.wind-layer {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
  overflow: hidden;
}

.wind-layer svg {
  width: 100%;
  height: 100%;
  display: block;
}

.wind-layer .wind-arrow-path {
  fill: none;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-dasharray: 10 12;
  animation: wind-flow 2.2s linear infinite;
}

.wind-layer.is-summer .wind-arrow-path {
  stroke: rgba(124, 238, 255, 0.62);
}

.wind-layer.is-winter .wind-arrow-path {
  stroke: rgba(255, 207, 90, 0.62);
}

@keyframes wind-flow {
  to {
    stroke-dashoffset: -44;
  }
}

.wind-badge {
  position: absolute;
  left: 50%;
  top: 18px;
  transform: translateX(-50%);
  padding: 3px 12px;
  border-radius: var(--radius-pill);
  background: rgba(5, 9, 20, 0.68);
  border: 1px solid rgba(150, 195, 255, 0.24);
  color: var(--color-text-soft);
  font-size: var(--text-xs);
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .wind-layer .wind-arrow-path {
    animation: none;
  }
}

/* ---------- 左侧面板 ---------- */
.urban-side {
  position: absolute;
  z-index: var(--z-header);
  top: var(--space-4);
  left: var(--space-4);
  width: 360px;
  max-height: calc(100% - var(--space-4) * 2);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.urban-head {
  padding: var(--space-4) var(--space-4) var(--space-2);
}

.urban-title {
  font-size: var(--text-lg);
  font-weight: 600;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.urban-sub {
  margin-top: 2px;
  font-size: var(--text-xs);
  color: var(--color-muted);
}

.city-row {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
}

.city-pills {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.city-pill {
  padding: 3px 10px;
  border: none;
  border-radius: var(--radius-pill);
  background: var(--surface-soft);
  color: var(--color-muted);
  font-size: var(--text-xs);
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.city-pill:hover {
  background: var(--surface-hover);
  color: var(--color-text);
}

.city-pill.is-active {
  background: rgba(95, 227, 255, 0.16);
  color: var(--color-cyan);
}

.city-actions {
  display: flex;
  gap: 6px;
}

.mini-btn {
  padding: 3px 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-pill);
  background: var(--surface-soft);
  color: var(--color-muted);
  font-size: var(--text-xs);
  white-space: nowrap;
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.mini-btn:hover {
  background: var(--surface-hover);
  color: var(--color-text);
}

.urban-tabs {
  display: flex;
  gap: 2px;
  margin: 0 var(--space-4) var(--space-1);
  padding: 3px;
  border-radius: 12px;
  background: var(--surface-soft);
}

.urban-tab {
  flex: 1 1 0;
  padding: 6px 4px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--color-muted);
  font-size: var(--text-sm);
  white-space: nowrap;
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.urban-tab:hover {
  color: var(--color-text);
}

.urban-tab.is-active {
  background: var(--surface-active);
  color: var(--color-cyan);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.28);
}

.urban-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px var(--space-4) var(--space-4);
  overflow-y: auto;
}

.block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding-top: 10px;
  border-top: 1px solid var(--divider-soft);
}

.block--tight {
  padding-top: 0;
  border-top: none;
}

.block__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: var(--text-sm);
  color: var(--color-text-soft);
}

.block__head b {
  color: var(--color-gold);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.seg {
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: 10px;
  background: var(--surface-soft);
}

.seg__item {
  flex: 1 1 0;
  padding: 4px 4px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--color-muted);
  font-size: var(--text-xs);
  white-space: nowrap;
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.seg__item:hover {
  color: var(--color-text);
}

.seg__item.is-active {
  background: var(--surface-active);
  color: var(--color-cyan);
}

.satellite-note {
  padding: 6px 10px;
  border-radius: 9px;
  background: var(--color-gold-soft);
  color: #ffe1a3;
  font-size: var(--text-xs);
  line-height: 1.6;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  flex-wrap: wrap;
}

.switch {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: var(--text-xs);
  color: var(--color-text-soft);
  cursor: pointer;
}

.switch input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.switch__track {
  position: relative;
  width: 34px;
  height: 18px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--color-line-strong);
  background: rgba(8, 15, 32, 0.6);
  transition:
    border-color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.switch__thumb {
  position: absolute;
  left: 2px;
  top: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--color-muted);
  transition:
    transform var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.switch input:checked + .switch__track {
  border-color: var(--color-cyan-line);
  background: var(--color-cyan-soft);
}

.switch input:checked + .switch__track .switch__thumb {
  transform: translateX(16px);
  background: var(--color-cyan);
}

.slider {
  width: 100%;
  height: 18px;
  margin: 0;
  background: transparent;
  accent-color: var(--color-cyan);
  cursor: pointer;
}

.hint {
  font-size: var(--text-xs);
  color: var(--color-muted);
  line-height: 1.65;
}

.legend {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.legend__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border: none;
  border-radius: 9px;
  background: var(--surface-soft);
  color: var(--color-text-soft);
  font-size: var(--text-xs);
  cursor: pointer;
  transition:
    opacity var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.legend__item:hover {
  background: var(--surface-hover);
}

.legend__item.is-off {
  opacity: 0.45;
}

.legend__dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  box-shadow: 0 0 8px rgba(0, 0, 0, 0.4);
}

.legend__label {
  flex: 1 1 auto;
  text-align: left;
}

.legend__count {
  color: var(--color-muted);
  font-variant-numeric: tabular-nums;
}

.quick {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.chip {
  padding: 3px 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-pill);
  background: var(--surface-soft);
  color: var(--color-text-soft);
  font-size: var(--text-xs);
  white-space: nowrap;
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.chip:hover {
  background: var(--surface-hover);
  color: var(--color-text);
}

.chip.is-active {
  background: rgba(95, 227, 255, 0.16);
  color: var(--color-cyan);
}

.rent-wrap {
  padding: 6px 8px 2px;
  border-radius: 12px;
  background: var(--surface-soft);
}

.wind-text {
  padding: 8px 10px;
  border-radius: 9px;
  background: var(--surface-soft);
  color: var(--color-text-soft);
  font-size: var(--text-xs);
  line-height: 1.7;
}

.urban-note {
  margin-top: 2px;
  padding-top: 10px;
  border-top: 1px solid var(--divider-soft);
  font-size: 10.5px;
  line-height: 1.55;
  color: rgba(142, 164, 200, 0.66);
}

/* ---------- 分区详解浮卡 ---------- */
.zone-card {
  position: absolute;
  z-index: calc(var(--z-header) + 1);
  top: var(--space-4);
  right: var(--space-4);
  width: 320px;
  min-height: min(360px, calc(100% - 96px));
  max-height: calc(100% - 96px);
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px 22px 18px;
  overflow-y: auto;
}

.zc-head {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
}

.zc-titles {
  flex: 1 1 auto;
  min-width: 0;
}

.zc-name {
  font-size: 20px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.01em;
  color: #f2f8ff;
}

.zc-badge {
  display: inline-block;
  margin-top: 6px;
  padding: 1px 9px;
  border: 1px solid currentColor;
  border-radius: var(--radius-pill);
  font-size: 12px;
  line-height: 18px;
}

.zc-close {
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 50%;
  background: var(--surface-soft);
  color: var(--color-muted);
  cursor: pointer;
}

.zc-close:hover {
  background: var(--surface-hover);
  color: var(--color-text);
}

.zc-close svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
}

.zc-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.zc-line {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.zc-line + .zc-line {
  padding-top: 12px;
  border-top: 1px solid var(--divider-soft);
}

.zc-k {
  font-size: 13px;
  font-weight: 500;
  color: rgba(164, 192, 232, 0.85);
}

.zc-v {
  font-size: 15px;
  line-height: 1.72;
  color: var(--color-text);
}

.zc-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.zc-btn {
  padding: 6px 11px;
  border: 1px solid var(--color-cyan-line);
  border-radius: var(--radius-pill);
  background: var(--color-cyan-soft);
  color: var(--color-cyan);
  font-size: var(--text-xs);
  white-space: nowrap;
  cursor: pointer;
}

.zc-btn:hover {
  background: rgba(95, 227, 255, 0.22);
}

.zc-btn--ghost {
  border-color: var(--color-line);
  background: transparent;
  color: var(--color-muted);
}

.zc-btn--ghost:hover {
  border-color: var(--color-line-strong);
  background: var(--surface-soft);
  color: var(--color-text);
}

.zc-hint {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--divider-soft);
  font-size: 12px;
  color: rgba(142, 164, 200, 0.66);
}

/* 浮卡进出场 */
.card-pop-enter-active,
.card-pop-leave-active {
  transition:
    opacity 180ms var(--ease-out),
    transform 180ms var(--ease-out);
}

.card-pop-enter-from,
.card-pop-leave-to {
  opacity: 0;
  transform: translateX(8px);
}

@media (prefers-reduced-motion: reduce) {
  .card-pop-enter-active,
  .card-pop-leave-active {
    transition: opacity 180ms var(--ease-out);
  }

  .card-pop-enter-from,
  .card-pop-leave-to {
    transform: none;
  }
}

/* ---------- 缩放指示 ---------- */
.zoom-pill {
  position: absolute;
  z-index: var(--z-header);
  right: var(--space-4);
  bottom: 46px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  border-radius: var(--radius-pill);
  pointer-events: none;
}

.zoom-pill__z {
  font-size: var(--text-xs);
  color: var(--color-cyan);
  font-variant-numeric: tabular-nums;
}

.zoom-pill__hint {
  font-size: 10.5px;
  color: var(--color-muted);
}

/* ---------- 响应式 ---------- */
@media (max-width: 1180px) {
  .urban-side {
    width: 340px;
  }

  .zone-card {
    width: 292px;
  }
}

@media (max-width: 980px) {
  .urban-side {
    width: min(360px, calc(100% - var(--space-4) * 2));
    max-height: calc(100% - 236px);
  }

  .zone-card {
    width: min(320px, calc(100% - var(--space-4) * 2));
    min-height: auto;
    max-height: calc(100% - 236px);
  }
}
</style>

<style>
/* 地图内 Marker 标签（不在 Vue 模板内，需用全局样式） */
.uz-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(5, 9, 20, 0.86);
  border: 1px solid rgba(150, 195, 255, 0.4);
  color: #f2f8ff;
  font-family: var(--font-sans);
  font-size: 11px;
  line-height: 17px;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
}

.uz-label:hover {
  border-color: rgba(95, 227, 255, 0.6);
  background: rgba(8, 18, 34, 0.9);
}

.uz-label__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--uz-color, #4da6ff);
  box-shadow: 0 0 8px var(--uz-color, #4da6ff);
}
</style>
