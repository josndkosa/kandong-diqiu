<script setup lang="ts">
/**
 * 实验室 1 · 俯视高清卫星近景浮层（按需懒加载）
 *
 * 由实验室 1 的 defineAsyncComponent 懒加载，maplibre-gl 只在真正俯冲进入时才下载，
 * 首页与实验室 1 初始加载体积 0 增重。
 * - 纯俯视（pitch: 0、禁止旋转 / 俯仰），绝非街景全景；
 * - 默认 Esri World Imagery 高清卫星，可切 Esri World Street Map 标准地图；
 * - 本地 Style JSON 零外网 style.json / glyphs 依赖，瓦片不可达时仅展示轻提示，绝不抛异常；
 * - 顶部黑曜石柔雾 HUD：实时经纬度 / 就近城市 / 缩放级 / 底图双切 / 城市空间直达 / 返回太空；
 * - 两种自然退出：Esc 键，或缩放缩小到 Z <= 9.2（入场保护期 1500ms 之后）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { cities } from '@/data'
import { URBAN_CITIES } from '@/data/urbanCities'

type BasemapMode = 'satellite' | 'street'

// 指定本地打包的 Worker 文件，避免 dev / 生产环境的 worker URL 失效
setWorkerUrl(maplibreWorkerUrl)

const props = defineProps<{
  lat: number
  lon: number
}>()

const emit = defineEmits<{
  exit: [payload: { lat: number; lon: number }]
}>()

const ESRI_SATELLITE_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const ESRI_STREET_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'

/** 入场保护期（毫秒）：避开入场 easeTo 期间误触“缩小自动退出” */
const ZOOM_OUT_GUARD_MS = 1500
/** 缩小到该缩放级以下自动返回太空 */
const ZOOM_OUT_EXIT = 9.2
/** 就近城市匹配半径（公里） */
const NEAR_CITY_KM = 60
/** 城市空间直达胶囊匹配半径（公里） */
const NEAR_URBAN_KM = 55

const BASE_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [
    {
      id: 'backdrop',
      type: 'background',
      paint: { 'background-color': '#050914' },
    },
  ],
}

/* ================= 面板状态 ================= */

const mapEl = ref<HTMLDivElement | null>(null)
const basemap = ref<BasemapMode>('satellite')
const tileNotice = ref(false)
const centerLat = ref(props.lat)
const centerLon = ref(props.lon)
const zoomLevel = ref(13.4)

let map: MapLibreMap | null = null
let enteredAt = 0
let exited = false

/* ================= 距离与就近匹配 ================= */

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180
  const dLat = (lat2 - lat1) * toRad
  const dLon = (lon2 - lon1) * toRad
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)))
}

/** 全部城市（cities.json + 城市空间两座城市），用于 HUD 就近城市名 */
const CITY_POINTS = [
  ...cities.map((city) => ({ name: city.name, lat: city.lat, lon: city.lon })),
  ...URBAN_CITIES.map((city) => ({
    name: city.name.replace(/市$/, ''),
    lat: city.center[1],
    lon: city.center[0],
  })),
]

const nearCity = computed(() => {
  let best: { name: string; dist: number } | null = null
  for (const item of CITY_POINTS) {
    const dist = haversineKm(centerLat.value, centerLon.value, item.lat, item.lon)
    if (!best || dist < best.dist) best = { name: item.name, dist }
  }
  return best && best.dist <= NEAR_CITY_KM ? best : null
})

/** 距邯郸 / 成都 <= 55 km 时亮出「进入…功能分区」青色直达胶囊 */
const nearUrban = computed(() => {
  let best: (typeof URBAN_CITIES)[number] | null = null
  let bestDist = Infinity
  for (const city of URBAN_CITIES) {
    const dist = haversineKm(centerLat.value, centerLon.value, city.center[1], city.center[0])
    if (dist < bestDist) {
      bestDist = dist
      best = city
    }
  }
  return best && bestDist <= NEAR_URBAN_KM ? best : null
})

const coordText = computed(() => {
  const latDir = centerLat.value >= 0 ? 'N' : 'S'
  const lonDir = centerLon.value >= 0 ? 'E' : 'W'
  return `${Math.abs(centerLat.value).toFixed(2)}°${latDir} · ${Math.abs(centerLon.value).toFixed(2)}°${lonDir}`
})

const zoomText = computed(() => {
  const z = zoomLevel.value
  const label =
    z >= 15 ? '街道与建筑级' : z >= 12.5 ? '街区级' : z >= 10 ? '城区级' : '城市群级'
  return `Z ${z.toFixed(1)} · ${label}`
})

/* ================= 地图运行时 ================= */

function syncReadout(): void {
  if (!map) return
  const center = map.getCenter()
  centerLat.value = center.lat
  centerLon.value = center.lng
  zoomLevel.value = map.getZoom()
}

function applyBasemap(): void {
  if (!map || !map.getLayer('satellite')) return
  map.setLayoutProperty('satellite', 'visibility', basemap.value === 'satellite' ? 'visible' : 'none')
  map.setLayoutProperty('street', 'visibility', basemap.value === 'street' ? 'visible' : 'none')
}

function setBasemap(mode: BasemapMode): void {
  basemap.value = mode
  applyBasemap()
}

function requestExit(): void {
  if (exited) return
  exited = true
  const center = map?.getCenter()
  const lat = center ? center.lat : centerLat.value
  const lon = center ? center.lng : centerLon.value
  emit('exit', { lat, lon })
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') requestExit()
}

onMounted(() => {
  enteredAt = performance.now()
  if (!mapEl.value) return

  let instance: MapLibreMap
  try {
    instance = new MapLibreMap({
      container: mapEl.value,
      style: BASE_STYLE,
      center: [props.lon, props.lat],
      zoom: 13.4,
      pitch: 0,
      bearing: 0,
      minZoom: 8.5,
      maxZoom: 18,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    })
    map = instance
  } catch {
    tileNotice.value = true
    return
  }

  instance.on('load', () => {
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
    map.addSource('street', {
      type: 'raster',
      tiles: [ESRI_STREET_TILES],
      tileSize: 256,
      // 最高只取 Z13：高倍时由 MapLibre 平滑放大真实 Z13 路网，避免 Esri 返回 "Map data not yet available" 占位图
      maxzoom: 13,
    })
    map.addLayer({
      id: 'street',
      type: 'raster',
      source: 'street',
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 0.98 },
    })
    applyBasemap()
    syncReadout()
    // 从 Z13.4 启动后平滑推进到能看清街道、建筑与河流的尺度（减少跨级瓦片风暴）
    map.easeTo({ center: [props.lon, props.lat], zoom: 15.2, duration: 850 })
  })

  instance.on('move', syncReadout)

  // 外网瓦片报错：静默展示轻提示，绝不抛未捕获异常
  instance.on('error', (event) => {
    const sourceId = (event as { sourceId?: string }).sourceId
    if (sourceId === 'satellite' || sourceId === 'street') tileNotice.value = true
  })

  // 连续缩小滚轮至 Z <= 9.2：自动退出返回 3D 太空地球（入场保护期内忽略）
  instance.on('zoomend', () => {
    if (performance.now() - enteredAt < ZOOM_OUT_GUARD_MS) return
    if (map && map.getZoom() <= ZOOM_OUT_EXIT) requestExit()
  })

  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  if (map) {
    map.remove()
    map = null
  }
})
</script>

<template>
  <div class="dive-overlay" aria-label="俯视高清卫星近景">
    <div ref="mapEl" class="dive-map"></div>

    <!-- 顶部中央：方案 B 黑曜石柔雾 HUD -->
    <header class="dive-hud glass">
      <div class="dive-hud__info">
        <span class="dive-hud__coord">{{ coordText }}</span>
        <span v-if="nearCity" class="dive-hud__near">{{ nearCity.name }}附近</span>
        <span class="dive-hud__zoom">{{ zoomText }}</span>
      </div>

      <div class="dive-hud__seg" role="group" aria-label="底图切换">
        <button
          type="button"
          class="seg-item"
          :class="{ 'is-active': basemap === 'satellite' }"
          @click="setBasemap('satellite')"
        >
          高清卫星
        </button>
        <button
          type="button"
          class="seg-item"
          :class="{ 'is-active': basemap === 'street' }"
          @click="setBasemap('street')"
        >
          标准地图
        </button>
      </div>

      <RouterLink
        v-if="nearUrban"
        class="dive-hud__urban"
        :to="`/lab/urban?city=${nearUrban.id}`"
      >
        进入{{ nearUrban.name }}功能分区 →
      </RouterLink>

      <button type="button" class="dive-hud__exit" @click="requestExit">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M5 11 11 5M11 5H6.5M11 5v4.5" />
        </svg>
        <span>返回太空地球</span>
      </button>
    </header>

    <p v-if="tileNotice" class="dive-notice">
      外网卫星影像暂不可达，请检查网络或返回太空地球
    </p>

    <p class="dive-credit">
      俯视卫星影像 © Esri, Maxar, Earthstar Geographics（WGS-84）· 滚轮继续缩小或按 Esc 返回太空
    </p>
  </div>
</template>

<style scoped>
.dive-overlay {
  position: absolute;
  inset: 0;
  z-index: calc(var(--z-header) + 2);
  overflow: hidden;
  background: #050914;
}

.dive-map {
  position: absolute;
  inset: 0;
}

/* ---------- 顶部 HUD ---------- */
.dive-hud {
  position: absolute;
  top: var(--space-4);
  left: 50%;
  transform: translateX(-50%);
  z-index: 2;
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  justify-content: center;
  gap: 10px;
  width: max-content;
  max-width: calc(100% - 32px);
  padding: 8px 10px 8px 16px;
  border-radius: var(--radius-pill);
  animation: dive-hud-in 0.4s var(--ease-out) 0.15s backwards;
}

/* 窄屏（<= 960px）：HUD 空间不足时允许折行 */
@media (max-width: 960px) {
  .dive-hud {
    flex-wrap: wrap;
    width: auto;
  }
}

@keyframes dive-hud-in {
  from {
    opacity: 0;
    translate: 0 -10px;
  }

  to {
    opacity: 1;
    translate: 0 0;
  }
}

.dive-hud__info {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  white-space: nowrap;
}

.dive-hud__coord {
  font-size: var(--text-sm);
  font-weight: 600;
  color: #f2f8ff;
  font-variant-numeric: tabular-nums;
}

.dive-hud__near {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-cyan);
}

.dive-hud__zoom {
  font-size: var(--text-xs);
  color: var(--color-muted);
  font-variant-numeric: tabular-nums;
}

.dive-hud__seg {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: var(--radius-pill);
  background: var(--surface-soft);
}

.seg-item {
  padding: 4px 11px;
  border: none;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--color-muted);
  font-size: var(--text-xs);
  white-space: nowrap;
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.seg-item:hover {
  color: var(--color-text);
}

.seg-item.is-active {
  background: var(--surface-active);
  color: var(--color-cyan);
}

.dive-hud__urban {
  padding: 4px 11px;
  border: 1px solid rgba(95, 227, 255, 0.42);
  border-radius: var(--radius-pill);
  background: var(--color-cyan-soft);
  color: var(--color-cyan);
  font-size: var(--text-xs);
  font-weight: 600;
  white-space: nowrap;
  transition: background-color var(--dur-fast) var(--ease-out);
}

.dive-hud__urban:hover {
  background: rgba(95, 227, 255, 0.24);
}

.dive-hud__exit {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.08);
  color: var(--color-text);
  font-size: var(--text-xs);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition:
    border-color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.dive-hud__exit:hover,
.dive-hud__exit:focus-visible {
  border-color: rgba(95, 227, 255, 0.5);
  background: rgba(95, 227, 255, 0.16);
}

.dive-hud__exit svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* ---------- 轻提示 ---------- */
.dive-notice {
  position: absolute;
  top: 76px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2;
  padding: 5px 14px;
  border: 1px solid rgba(255, 207, 90, 0.32);
  border-radius: var(--radius-pill);
  background: rgba(5, 9, 20, 0.82);
  color: #ffe1a3;
  font-size: var(--text-xs);
  white-space: nowrap;
  pointer-events: none;
}

/* ---------- 右下署名 ---------- */
.dive-credit {
  position: absolute;
  right: 16px;
  bottom: 12px;
  z-index: 2;
  max-width: calc(100% - 32px);
  padding: 4px 10px;
  border: 1px solid rgba(150, 195, 255, 0.16);
  border-radius: var(--radius-pill);
  background: rgba(5, 9, 20, 0.66);
  color: rgba(233, 241, 255, 0.78);
  font-size: 11px;
  line-height: 1.5;
  text-align: right;
  pointer-events: none;
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
}

@media (max-width: 720px) {
  .dive-hud {
    left: var(--space-3);
    right: var(--space-3);
    transform: none;
    border-radius: var(--radius-lg);
    padding: 8px 10px;
  }

  .dive-notice {
    top: 112px;
    white-space: normal;
    text-align: center;
  }
}

@media (prefers-reduced-motion: reduce) {
  .dive-hud {
    animation: none;
  }
}
</style>
