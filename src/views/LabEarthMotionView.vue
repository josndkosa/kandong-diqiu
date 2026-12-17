<script setup lang="ts">
/**
 * 实验室 1 · 地球运动
 *
 * 布局：中间是全幅 3D 地球，左侧一块三 Tab 悬浮玻璃面板（观测与读数 / 城市对照 /
 * 验证与小测），底部一条悬浮玻璃控制条（公转与自转两个独立模块），右上角是图层微开关。
 * 所有天文量都来自 src/composables/useSolar.ts，这里只做展示与交互。
 */
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import GlobeCanvas from '@/components/GlobeCanvas.vue'
import type { CityClickPayload } from '@/components/globe/types'
import { chinaCities, cities, coreCities, findCity } from '@/data'
import type { City } from '@/data/types'
import { URBAN_CITIES } from '@/data/urbanCities'

/** 俯视高清卫星近景浮层：按需异步加载，maplibre-gl 不进入首屏包 */
const SatelliteDiveOverlay = defineAsyncComponent(
  () => import('@/components/globe/SatelliteDiveOverlay.vue'),
)
import { useProgress } from '@/composables/useProgress'
import {
  DAYS_IN_YEAR,
  OBLIQUITY_DEG,
  dateFromDayOfYear,
  dayOfYear,
  formatAltitude,
  formatClock,
  formatDate,
  formatDayLength,
  formatLatitude,
  subsolarLonFromBeijingHour,
  useSolar,
} from '@/composables/useSolar'

/* ================= 状态 ================= */

type TabId = 'observe' | 'cities' | 'verify'

const tab = ref<TabId>('observe')

/** 年内序号（播放时为小数，显示与计算统一取整） */
const doyFloat = ref(dayOfYear(new Date()))
const doy = computed(() => Math.min(DAYS_IN_YEAR, Math.max(1, Math.round(doyFloat.value))))
const date = computed(() => dateFromDayOfYear(doy.value))

/** 模型时刻（北京时间，小时）。默认 12:00 */
const beijingHour = ref(12)
const subsolarLon = computed(() => subsolarLonFromBeijingHour(beijingHour.value))

/** 黄赤交角假设（度）：默认真实地球 23.44 */
const obliquity = ref(OBLIQUITY_DEG)

const solar = useSolar(date, { subsolarLon, obliquity })

/** 图层微开关：实验室 1 只保留云层与经纬网，黑潮与信风默认关闭 */
const showClouds = ref(true)
const showGraticule = ref(true)

/** 观测纬度与已选城市 */
const observerLat = ref(39.9)
const selectedCityId = ref<string | null>(null)
const selectedCity = computed<City | null>(() =>
  selectedCityId.value ? findCity(selectedCityId.value) ?? null : null,
)
/** 读数卡实际使用的纬度：选了城市就用城市纬度，否则用观测纬度滑杆 */
const observedLat = computed(() => selectedCity.value?.lat ?? observerLat.value)
const observedName = computed(() =>
  selectedCity.value
    ? `${selectedCity.value.name} · ${formatLatitude(selectedCity.value.lat)}`
    : `观测纬度 ${formatLatitude(observerLat.value)}`,
)

/** 地球构图：圆心右移 / 上移量，以及底部控制条占用的像素高度（窄屏回退） */
const viewOffsetX = ref(0)
const viewOffsetY = ref(0)
const fitPaddingBottom = ref(0)

const globeRef = ref<InstanceType<typeof GlobeCanvas> | null>(null)

/* ================= 播放 ================= */

/** 公转播放：约 20 秒走完 365 天，循环 */
const YEAR_PLAY_SECONDS = 20
const playingYear = ref(false)

/** 自转播放：独立于公转 */
const playingSpin = ref(false)
const spinSpeed = ref(1)
/** 自转已播放的累计秒数：用来点亮“观察自转”验证项 */
const spinPlayedSeconds = ref(0)
const SPIN_SPEEDS = [
  { value: 1, label: '慢 1h/s' },
  { value: 2, label: '中 2h/s' },
  { value: 4, label: '快 4h/s' },
] as const

let rafId = 0
let lastFrame = 0

function loop(now: number): void {
  const dt = Math.min(0.25, Math.max(0, (now - lastFrame) / 1000))
  lastFrame = now
  if (playingYear.value) {
    let next = doyFloat.value + (dt * DAYS_IN_YEAR) / YEAR_PLAY_SECONDS
    if (next > DAYS_IN_YEAR) next -= DAYS_IN_YEAR
    doyFloat.value = next
  }
  if (playingSpin.value) {
    beijingHour.value = (beijingHour.value + dt * spinSpeed.value) % 24
    spinPlayedSeconds.value += dt
    if (spinPlayedSeconds.value >= 2.5) markStep('rotation-observe')
  }
  if (playingYear.value || playingSpin.value) {
    rafId = requestAnimationFrame(loop)
  } else {
    rafId = 0
  }
}

function ensureLoop(): void {
  if (rafId) return
  lastFrame = performance.now()
  rafId = requestAnimationFrame(loop)
}

function toggleYear(): void {
  playingYear.value = !playingYear.value
  ensureLoop()
}

function toggleSpin(): void {
  playingSpin.value = !playingSpin.value
  ensureLoop()
}

/* ================= 读数 ================= */

/**
 * 极昼 / 极夜判定的纬度容差（度）。
 * 教材把极圈取整为 66.5°，而模型的黄赤交角取 23.44°（对应极圈 66.56°），
 * 严格按公式 66.5°N 夏至是 23 小时 26 分。容差 0.1° 让“拉到 66.5°N 夏至就是极昼”
 * 与教材口径一致；观测纬度滑杆步长 0.1°，因此只有 66.5° 这一个取值受影响。
 */
const POLAR_TOLERANCE_DEG = 0.1

const declination = computed(() => solar.declination.value)
const season = computed(() => solar.season.value)
const readDayLength = computed(() => solar.dayLengthAt(observedLat.value, POLAR_TOLERANCE_DEG))
const readAltitude = computed(() => solar.noonAltitudeAt(observedLat.value))
const clock = computed(() => formatClock(beijingHour.value))
const dateLabel = computed(() => formatDate(date.value))

function lonLabel(lon: number): string {
  if (Math.abs(lon) < 0.05) return '0.0°'
  return `${lon > 0 ? '东经 ' : '西经 '}${Math.abs(lon).toFixed(1)}°`
}

/** 表格里的紧凑昼长：“14:50”，极昼 / 极夜带后缀（读数卡仍用完整写法） */
function formatDayLengthCompact(hours: number): string {
  const minutes = Math.round(hours * 60)
  if (minutes >= 1440) return '24:00 极昼'
  if (minutes <= 0) return '0:00 极夜'
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

interface CityRow {
  city: City
  dayLength: number
  altitude: number
  localTime: number
  isDay: boolean
}

const cityRows = computed<CityRow[]>(() =>
  coreCities.map((city) => ({
    city,
    dayLength: solar.dayLengthAt(city.lat, POLAR_TOLERANCE_DEG),
    altitude: solar.noonAltitudeAt(city.lat),
    localTime: solar.localTimeAt(city.lon),
    isDay: solar.isDaytimeAt(city.lat, city.lon),
  })),
)

const selectedChinaCity = computed<City | null>(() =>
  selectedCity.value && selectedCity.value.group === 'china' ? selectedCity.value : null,
)
const selectedChinaRow = computed<CityRow | null>(() => {
  const city = selectedChinaCity.value
  if (!city) return null
  return {
    city,
    dayLength: solar.dayLengthAt(city.lat, POLAR_TOLERANCE_DEG),
    altitude: solar.noonAltitudeAt(city.lat),
    localTime: solar.localTimeAt(city.lon),
    isDay: solar.isDaytimeAt(city.lat, city.lon),
  }
})

/** 当前中国城市是否已收录到城市空间实验室（支持直达卫星街道近景） */
const selectedHasUrbanCity = computed(() => {
  const city = selectedChinaRow.value?.city
  return !!city && URBAN_CITIES.some((c) => c.id === city.id)
})

/* ================= 日期与节气 ================= */

const SOLSTICES = [
  { name: '春分', label: '3/21', doy: 80 },
  { name: '夏至', label: '6/21', doy: 172 },
  { name: '秋分', label: '9/23', doy: 266 },
  { name: '冬至', label: '12/21', doy: 355 },
] as const

function isNear(target: number): boolean {
  return Math.abs(doy.value - target) <= 1
}

function onDoyInput(event: Event): void {
  // 手动拖动日期滑杆时先暂停公转播放，避免与手动输入打架
  if (playingYear.value) playingYear.value = false
  doyFloat.value = Number((event.target as HTMLInputElement).value)
}

function jumpTo(target: number): void {
  playingYear.value = false
  doyFloat.value = target
}

function resetNoon(): void {
  if (playingSpin.value) playingSpin.value = false
  beijingHour.value = 12
}

/* ================= 观测纬度 ================= */

const LAT_QUICK = [
  { label: '北极圈 66.5°N', lat: 66.5 },
  { label: '北回归线 23.5°N', lat: 23.5 },
  { label: '赤道 0°', lat: 0 },
  { label: '南纬 33.9°', lat: -33.9 },
] as const

function onObserverInput(event: Event): void {
  observerLat.value = Number((event.target as HTMLInputElement).value)
  selectedCityId.value = null
}

function setObserverLat(lat: number): void {
  observerLat.value = lat
  selectedCityId.value = null
}

/* ================= 城市 ================= */

function pickCity(city: City): void {
  // 转向该城市时先停掉自转，否则地球继续转，目标马上又转走了
  playingSpin.value = false
  selectedCityId.value = city.id
  observerLat.value = city.lat
  globeRef.value?.focusLatLon(city.lat, city.lon)
}

function onCityClick(payload: CityClickPayload): void {
  selectedCityId.value = payload.city.id
  observerLat.value = payload.city.lat
}

function onSelectClear(): void {
  selectedCityId.value = null
}

function onDragStart(): void {
  // 拖动地球时自动暂停自转，不与手动观察打架
  playingSpin.value = false
}

function resetView(): void {
  globeRef.value?.resetView()
}

/* ================= 俯冲卫星近景联动 ================= */

/** 相机贴近地表时由 GlobeCanvas 上报的当前中心（用于防误触提示） */
const nearSurface = ref<{ near: boolean; lat: number; lon: number }>({
  near: false,
  lat: 0,
  lon: 0,
})
/** 正在浏览的俯视卫星近景目标点；null 表示仍处于 3D 太空地球视图 */
const diveTarget = ref<{ lat: number; lon: number } | null>(null)

function onZoomNear(payload: { near: boolean; lat: number; lon: number }): void {
  nearSurface.value = payload
}

function enterSatelliteDive(payload: { lat: number; lon: number }): void {
  if (diveTarget.value) return
  // 自动暂停公转与自转播放，避免淡出后台仍在变化
  if (playingSpin.value) playingSpin.value = false
  if (playingYear.value) playingYear.value = false
  diveTarget.value = { lat: payload.lat, lon: payload.lon }
}

function exitSatelliteDive(payload: { lat: number; lon: number }): void {
  diveTarget.value = null
  globeRef.value?.pullBackFromDive(payload.lat, payload.lon)
}

function formatDiveCoord(lat: number, lon: number): string {
  const latDir = lat >= 0 ? 'N' : 'S'
  const lonDir = lon >= 0 ? 'E' : 'W'
  return `${Math.abs(lat).toFixed(2)}°${latDir} · ${Math.abs(lon).toFixed(2)}°${lonDir}`
}

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180
  const dLat = (lat2 - lat1) * toRad
  const dLon = (lon2 - lon1) * toRad
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)))
}

const nearSurfaceCoord = computed(() =>
  formatDiveCoord(nearSurface.value.lat, nearSurface.value.lon),
)

/** 贴近地表提示胶囊附带的就近城市名（<= 60 km） */
const nearSurfaceCity = computed(() => {
  if (!nearSurface.value.near) return ''
  let bestName = ''
  let bestDist = Infinity
  for (const city of cities) {
    const dist = distanceKm(nearSurface.value.lat, nearSurface.value.lon, city.lat, city.lon)
    if (dist < bestDist) {
      bestDist = dist
      bestName = city.name
    }
  }
  return bestDist <= 60 ? `${bestName}附近` : ''
})

/* ================= 课堂先猜后揭晓 ================= */

const guessMode = ref(false)
const revealed = ref<Set<string>>(new Set())

function isMasked(key: string): boolean {
  return guessMode.value && !revealed.value.has(key)
}

function reveal(key: string): void {
  const next = new Set(revealed.value)
  next.add(key)
  revealed.value = next
}

function revealAll(): void {
  const next = new Set(revealed.value)
  next.add('daylen:readout')
  next.add('alt:readout')
  for (const city of coreCities) {
    next.add(`daylen:${city.id}`)
    next.add(`alt:${city.id}`)
    next.add(`state:${city.id}`)
  }
  revealed.value = next
}

function hideAll(): void {
  revealed.value = new Set()
}

watch(guessMode, () => {
  revealed.value = new Set()
})

/* ================= 假如黄赤交角变了 ================= */

const OBLIQUITY_OPTIONS = [
  {
    value: 0,
    label: '0° 垂直自转',
    note: '0° 下太阳直射点终年停在赤道，四季与昼夜长短变化消失，全球各地全年昼夜平分。',
  },
  { value: OBLIQUITY_DEG, label: '23.5° 真实地球', note: '' },
  {
    value: 45,
    label: '45° 极端倾斜',
    note: '45° 下太阳直射点南北摆动到 45°，热带与寒带大幅扩张，极昼极夜范围扩大到 45° 纬线以上。',
  },
] as const

const isHypothesis = computed(() => obliquity.value !== OBLIQUITY_DEG)
const hypothesisNote = computed(
  () => OBLIQUITY_OPTIONS.find((option) => option.value === obliquity.value)?.note ?? '',
)

function restoreObliquity(): void {
  obliquity.value = OBLIQUITY_DEG
}

/* ================= 进度与验证清单 ================= */

const { progress, markVisited, completeStep } = useProgress()
const LAB_ID = 'earth-motion' as const

function isDone(stepId: string): boolean {
  return progress.value.labs[LAB_ID].completedSteps.includes(stepId)
}

function markStep(stepId: string): void {
  if (!isDone(stepId)) completeStep(LAB_ID, stepId)
}

const seenSummer = ref(false)
const seenWinter = ref(false)

function checkSolstice(): void {
  if (Math.abs(doy.value - 172) <= 1) seenSummer.value = true
  if (Math.abs(doy.value - 355) <= 1) seenWinter.value = true
  if (seenSummer.value && seenWinter.value) markStep('solstice-compare')
}

watch(doy, checkSolstice)

watch(obliquity, (value) => {
  if (value !== OBLIQUITY_DEG) markStep('obliquity-experiment')
})

const checklist = computed(() => [
  {
    id: 'solstice-compare',
    label: '拖动/切换到夏至与冬至，对比太阳直射点与昼长变化',
    done: isDone('solstice-compare'),
  },
  {
    id: 'rotation-observe',
    label: '开启地球自转，观察城市穿行晨昏线与地方时变化',
    done: isDone('rotation-observe'),
  },
  {
    id: 'obliquity-experiment',
    label: '切换「假如黄赤交角变了」，验证黄赤交角对四季与极昼的影响',
    done: isDone('obliquity-experiment'),
  },
  { id: 'quiz-passed', label: '完成下方 2 道反直觉微测验', done: isDone('quiz-passed') },
])

/* ================= 微测验 ================= */

interface Quiz {
  id: string
  question: string
  options: { id: string; text: string }[]
  answer: string
  explain: string
}

const QUIZZES: readonly Quiz[] = [
  {
    id: 'q1',
    question: '6 月 21 日（夏至），北京（39.9°N）与悉尼（33.9°S）相比，谁的白昼更长？为什么？',
    options: [
      { id: 'a', text: '北京更长：太阳直射北回归线，北半球昼长夜短' },
      { id: 'b', text: '悉尼更长：南半球此时是冬季，昼短夜长' },
      { id: 'c', text: '一样长：两地纬度的数值相同' },
    ],
    answer: 'a',
    explain:
      '夏至太阳直射北回归线，北半球各地昼长达到一年最长；北京在北半球，悉尼在南半球，此时悉尼是冬季，昼长最短。',
  },
  {
    id: 'q2',
    question: '如果地球黄赤交角变为 0°（地轴垂直公转轨道面），夏至日北京的昼长会变成多少？',
    options: [
      { id: 'a', text: '24 小时（极昼）' },
      { id: 'b', text: '12 小时（昼夜平分）' },
      { id: 'c', text: '约 14 小时 50 分' },
    ],
    answer: 'b',
    explain:
      '黄赤交角为 0° 时太阳直射点终年停在赤道，晨昏线与经线重合并过南北两极，全球各地全年昼夜平分。',
  },
]

const answers = ref<Record<string, string>>({})

const quizPassed = computed(() => QUIZZES.every((quiz) => answers.value[quiz.id] === quiz.answer))

function choose(quizId: string, optionId: string): void {
  answers.value = { ...answers.value, [quizId]: optionId }
  if (quizPassed.value) markStep('quiz-passed')
}

/* ================= 生命周期 ================= */

function updateViewOffset(): void {
  const width = window.innerWidth
  if (width >= 1180) {
    // 全屏桌面：左侧面板约 396px、底部控制条约 184px（含 bottom: 44px）
    viewOffsetX.value = 198
    viewOffsetY.value = 92
    fitPaddingBottom.value = 184
  } else if (width >= 980) {
    // 中等宽度：左侧面板约 356px、底部控制条约 184px
    viewOffsetX.value = 178
    viewOffsetY.value = 92
    fitPaddingBottom.value = 184
  } else if (width >= 720) {
    // 半屏浏览器 / TRAE 侧边预览：左侧面板仍占约 356px，底部控制条折成两行约占 245px
    viewOffsetX.value = 178
    viewOffsetY.value = 122
    fitPaddingBottom.value = 245
  } else {
    // 手机窄屏：面板与控制条上下堆叠，地球不偏移也不预留底部空间
    viewOffsetX.value = 0
    viewOffsetY.value = 0
    fitPaddingBottom.value = 0
  }
}

onMounted(() => {
  markVisited(LAB_ID)
  checkSolstice()
  updateViewOffset()
  window.addEventListener('resize', updateViewOffset)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateViewOffset)
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
})
</script>

<template>
  <div class="lab-page lab1" :class="{ 'is-diving': !!diveTarget }">
    <div class="lab-globe" :class="{ 'is-diving': !!diveTarget }">
      <GlobeCanvas
        ref="globeRef"
        :date="date"
        :show-clouds="showClouds"
        :show-graticule="showGraticule"
        :show-winds="false"
        :show-current="false"
        :subsolar-lon="subsolarLon"
        :obliquity="obliquity"
        :observer-lat="observedLat"
        :selected-city-id="selectedCityId"
        :view-offset-x="viewOffsetX"
        :view-offset-y="viewOffsetY"
        :fit-padding-bottom="fitPaddingBottom"
        :enable-satellite-dive="true"
        @city-click="onCityClick"
        @select-clear="onSelectClear"
        @drag-start="onDragStart"
        @zoom-near="onZoomNear"
        @satellite-dive="enterSatelliteDive"
      />
    </div>

    <!-- 贴近地表时的防误触轻提示：继续滚轮放大或点击切入俯视高清卫星图 -->
    <button
      v-if="nearSurface.near && !diveTarget"
      type="button"
      class="dive-hint glass"
      @click="enterSatelliteDive(nearSurface)"
    >
      <span class="dive-hint__pulse" aria-hidden="true"></span>
      <span class="dive-hint__body">
        <span class="dive-hint__main">继续滚轮放大，或点击切入俯视高清卫星图</span>
        <span class="dive-hint__meta">
          {{ nearSurfaceCoord }}<template v-if="nearSurfaceCity"> · {{ nearSurfaceCity }}</template>
        </span>
      </span>
      <svg class="dive-hint__icon" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3 8h9M8.6 4.6 12 8l-3.4 3.4" />
      </svg>
    </button>

    <!-- 右上角：图层微开关 -->
    <div class="lab1-layers glass">
      <button
        type="button"
        class="micro"
        :class="{ 'is-on': showClouds }"
        :aria-pressed="showClouds"
        @click="showClouds = !showClouds"
      >
        云层
      </button>
      <button
        type="button"
        class="micro"
        :class="{ 'is-on': showGraticule }"
        :aria-pressed="showGraticule"
        @click="showGraticule = !showGraticule"
      >
        经纬网
      </button>
      <button type="button" class="micro" @click="resetView">复位视角</button>
    </div>

    <!-- 左侧：三 Tab 悬浮面板 -->
    <aside class="lab1-side glass">
      <header class="lab1-head">
        <h1 class="lab1-title">实验室 1 · 地球运动</h1>
        <p class="lab1-sub">太阳直射点 · 昼夜长短 · 地方时 · 黄赤交角</p>
      </header>

      <div class="lab1-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="lab1-tab"
          :class="{ 'is-active': tab === 'observe' }"
          :aria-selected="tab === 'observe'"
          @click="tab = 'observe'"
        >
          观测与读数
        </button>
        <button
          type="button"
          role="tab"
          class="lab1-tab"
          :class="{ 'is-active': tab === 'cities' }"
          :aria-selected="tab === 'cities'"
          @click="tab = 'cities'"
        >
          城市对照
        </button>
        <button
          type="button"
          role="tab"
          class="lab1-tab"
          :class="{ 'is-active': tab === 'verify' }"
          :aria-selected="tab === 'verify'"
          @click="tab = 'verify'"
        >
          验证与小测
        </button>
      </div>

      <!-- Tab 1：观测与读数 -->
      <div v-if="tab === 'observe'" class="lab1-body">
        <section class="card">
          <div class="stats">
            <div class="stat">
              <span class="stat__k">太阳直射点纬度</span>
              <span class="stat__v stat__v--gold">{{ formatLatitude(declination) }}</span>
            </div>
            <div class="stat">
              <span class="stat__k">北半球季节</span>
              <span class="stat__v">{{ season }}</span>
            </div>
            <div class="stat">
              <span class="stat__k">{{ observedName }} 昼长</span>
              <button
                v-if="isMasked('daylen:readout')"
                type="button"
                class="mask"
                @click="reveal('daylen:readout')"
              >
                点击揭晓
              </button>
              <span v-else class="stat__v">{{ formatDayLength(readDayLength) }}</span>
            </div>
            <div class="stat">
              <span class="stat__k">正午太阳高度角</span>
              <button
                v-if="isMasked('alt:readout')"
                type="button"
                class="mask"
                @click="reveal('alt:readout')"
              >
                点击揭晓
              </button>
              <span v-else class="stat__v">{{ formatAltitude(readAltitude, readDayLength) }}</span>
            </div>
          </div>
          <p class="card__foot">
            直射经线 {{ lonLabel(subsolarLon) }} · 北京时间 {{ clock }} · {{ dateLabel }}
          </p>
        </section>

        <section class="row">
          <label class="switch">
            <input v-model="guessMode" type="checkbox" />
            <span class="switch__track"><span class="switch__thumb"></span></span>
            <span class="switch__text">课堂先猜后揭晓</span>
          </label>
          <div v-if="guessMode" class="row__actions">
            <button type="button" class="link" @click="revealAll">一键揭晓</button>
            <button type="button" class="link" @click="hideAll">全部遮住</button>
          </div>
        </section>

        <section class="block">
          <div class="block__head">
            <span>观测纬度</span>
            <b>{{ formatLatitude(observerLat) }}</b>
          </div>
          <input
            class="slider"
            type="range"
            min="-90"
            max="90"
            step="0.1"
            :value="observerLat"
            aria-label="观测纬度"
            @input="onObserverInput"
          />
          <div class="quick">
            <button
              v-for="item in LAT_QUICK"
              :key="item.label"
              type="button"
              class="chip"
              :class="{ 'is-active': Math.abs(observerLat - item.lat) < 0.05 }"
              @click="setObserverLat(item.lat)"
            >
              {{ item.label }}
            </button>
          </div>
        </section>

        <section class="block">
          <div class="block__head">
            <span>假如黄赤交角变了</span>
          </div>
          <div class="seg">
            <button
              v-for="option in OBLIQUITY_OPTIONS"
              :key="option.value"
              type="button"
              class="seg__item"
              :class="{ 'is-active': obliquity === option.value }"
              @click="obliquity = option.value"
            >
              {{ option.label }}
            </button>
          </div>
          <div v-if="isHypothesis" class="hypo">
            <p class="hypo__title">假设实验模式（真实地球为 23°26′）</p>
            <p class="hypo__note">{{ hypothesisNote }}</p>
            <button type="button" class="btn btn--gold" @click="restoreObliquity">
              恢复真实地球
            </button>
          </div>
        </section>
      </div>

      <!-- Tab 2：城市对照 -->
      <div v-else-if="tab === 'cities'" class="lab1-body">
        <section class="block block--tight">
          <div class="block__head">
            <span>五城基准实时对照</span>
            <b>{{ dateLabel }}</b>
          </div>
          <table class="city-table">
            <thead>
              <tr>
                <th>城市</th>
                <th>纬度</th>
                <th title="小时:分钟">昼长</th>
                <th>高度角</th>
                <th>此刻</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in cityRows"
                :key="row.city.id"
                :class="{ 'is-selected': selectedCityId === row.city.id }"
                @click="pickCity(row.city)"
              >
                <td class="city-table__name">{{ row.city.name }}</td>
                <td>{{ row.city.lat.toFixed(1) }}°</td>
                <td>
                  <button
                    v-if="isMasked(`daylen:${row.city.id}`)"
                    type="button"
                    class="mask mask--sm"
                    @click.stop="reveal(`daylen:${row.city.id}`)"
                  >
                    揭晓
                  </button>
                  <template v-else>{{ formatDayLengthCompact(row.dayLength) }}</template>
                </td>
                <td>
                  <button
                    v-if="isMasked(`alt:${row.city.id}`)"
                    type="button"
                    class="mask mask--sm"
                    @click.stop="reveal(`alt:${row.city.id}`)"
                  >
                    揭晓
                  </button>
                  <template v-else>{{ formatAltitude(row.altitude, row.dayLength) }}</template>
                </td>
                <td>
                  <button
                    v-if="isMasked(`state:${row.city.id}`)"
                    type="button"
                    class="mask mask--sm"
                    @click.stop="reveal(`state:${row.city.id}`)"
                  >
                    揭晓
                  </button>
                  <template v-else>
                    <span class="now">
                      <span class="now__time">{{ formatClock(row.localTime) }}</span>
                      <span class="badge" :class="row.isDay ? 'badge--day' : 'badge--night'">
                        {{ row.isDay ? '白天' : '黑夜' }}
                      </span>
                    </span>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
          <p class="hint">点击任意一行：地球同步高亮并转向该城市。</p>
        </section>

        <section class="block">
          <div class="block__head">
            <span>中国生活化城市快捷观察</span>
          </div>
          <div class="quick">
            <button
              v-for="city in chinaCities"
              :key="city.id"
              type="button"
              class="chip"
              :class="{ 'is-active': selectedCityId === city.id }"
              @click="pickCity(city)"
            >
              {{ city.name }}
            </button>
          </div>
          <div v-if="selectedChinaRow" class="china-note">
            <p class="china-note__line">
              <b>{{ selectedChinaRow.city.name }}</b>
              {{ formatLatitude(selectedChinaRow.city.lat) }} · 地方时
              {{ formatClock(selectedChinaRow.localTime) }} · 昼长
              {{ formatDayLength(selectedChinaRow.dayLength) }} · 高度角
              {{ formatAltitude(selectedChinaRow.altitude, selectedChinaRow.dayLength) }}
            </p>
            <p class="china-note__highlight">{{ selectedChinaRow.city.highlight }}</p>
            <RouterLink
              v-if="selectedHasUrbanCity"
              class="urban-jump"
              :to="`/lab/urban?city=${selectedChinaRow.city.id}`"
            >
              进入{{ selectedChinaRow.city.name }}卫星街道近景 →
            </RouterLink>
          </div>
          <p v-else class="hint">点击城市胶囊：读数卡与地球同步高亮，并显示生活化看点。</p>
        </section>
      </div>

      <!-- Tab 3：验证与小测 -->
      <div v-else class="lab1-body">
        <section class="block block--tight">
          <div class="block__head">
            <span>动手验证清单</span>
          </div>
          <ul class="checklist">
            <li v-for="item in checklist" :key="item.id" :class="{ 'is-done': item.done }">
              <span class="check">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.4 8.6l3 3 6.2-6.6" /></svg>
              </span>
              <span class="checklist__label">{{ item.label }}</span>
            </li>
          </ul>
        </section>

        <section v-for="quiz in QUIZZES" :key="quiz.id" class="block quiz">
          <p class="quiz__q">{{ quiz.question }}</p>
          <div class="quiz__options">
            <button
              v-for="option in quiz.options"
              :key="option.id"
              type="button"
              class="quiz__option"
              :class="{
                'is-correct': answers[quiz.id] === option.id && option.id === quiz.answer,
                'is-wrong': answers[quiz.id] === option.id && option.id !== quiz.answer,
              }"
              @click="choose(quiz.id, option.id)"
            >
              {{ option.text }}
            </button>
          </div>
          <p
            v-if="answers[quiz.id]"
            class="quiz__explain"
            :class="answers[quiz.id] === quiz.answer ? 'is-correct' : 'is-wrong'"
          >
            {{ answers[quiz.id] === quiz.answer ? '回答正确。' : '再想想。' }}{{ quiz.explain }}
          </p>
        </section>
      </div>
    </aside>

    <!-- 底部：公转与自转两个独立模块 -->
    <section class="lab1-dock glass">
      <div class="dock-block">
        <div class="dock-block__head">
          <span class="dock-block__title">公转 · 年内变化</span>
          <span class="dock-block__read">{{ dateLabel }} · {{ season }}</span>
        </div>
        <input
          class="slider"
          type="range"
          min="1"
          :max="DAYS_IN_YEAR"
          step="1"
          :value="doy"
          aria-label="日期滑杆"
          @input="onDoyInput"
        />
        <div class="dock-block__row">
          <button
            v-for="item in SOLSTICES"
            :key="item.name"
            type="button"
            class="chip"
            :class="{ 'is-active': isNear(item.doy) }"
            @click="jumpTo(item.doy)"
          >
            {{ item.name }} ({{ item.label }})
          </button>
          <button
            type="button"
            class="btn"
            :class="{ 'is-on': playingYear }"
            @click="toggleYear"
          >
            <svg viewBox="0 0 14 14" aria-hidden="true">
              <path v-if="playingYear" d="M4.5 2.6v8.8M9.5 2.6v8.8" />
              <path v-else d="M4 2.4v9.2l7.4-4.6z" />
            </svg>
            <span>{{ playingYear ? '暂停公转' : '公转播放一年' }}</span>
          </button>
        </div>
      </div>

      <div class="dock-sep" aria-hidden="true"></div>

      <div class="dock-block">
        <div class="dock-block__head">
          <span class="dock-block__title">自转 · 日内昼夜交替</span>
          <span class="dock-block__read">北京时间 {{ clock }}</span>
        </div>
        <div class="dock-block__row dock-block__row--spin">
          <button type="button" class="btn" :class="{ 'is-on': playingSpin }" @click="toggleSpin">
            <svg viewBox="0 0 14 14" aria-hidden="true">
              <path v-if="playingSpin" d="M4.5 2.6v8.8M9.5 2.6v8.8" />
              <path v-else d="M4 2.4v9.2l7.4-4.6z" />
            </svg>
            <span>{{ playingSpin ? '暂停自转' : '自转播放' }}</span>
          </button>
          <div class="seg seg--compact">
            <button
              v-for="speed in SPIN_SPEEDS"
              :key="speed.value"
              type="button"
              class="seg__item"
              :class="{ 'is-active': spinSpeed === speed.value }"
              @click="spinSpeed = speed.value"
            >
              {{ speed.label }}
            </button>
          </div>
          <button type="button" class="btn btn--ghost" @click="resetNoon">回 12:00</button>
        </div>
        <p class="dock-block__hint">拖动地球会自动暂停自转，方便手动观察。</p>
      </div>
    </section>

    <!-- 俯视高清卫星近景浮层（懒加载；淡出 3D 地球与面板后全屏沉浸展现） -->
    <Transition name="dive-fade">
      <SatelliteDiveOverlay
        v-if="diveTarget"
        :lat="diveTarget.lat"
        :lon="diveTarget.lon"
        @exit="exitSatelliteDive"
      />
    </Transition>
  </div>
</template>

<style scoped>
.lab1 {
  --side-width: 380px;
  --gap: var(--space-4);
}

/* ---------- 俯冲切入俯视卫星近景：3D 地球与面板 450ms 平滑淡出 ---------- */
.lab-globe {
  transition:
    opacity 450ms var(--ease-out),
    transform 450ms var(--ease-out);
}

.lab-globe.is-diving {
  opacity: 0;
  transform: scale(1.06);
  pointer-events: none;
}

.lab1-side,
.lab1-dock,
.lab1-layers {
  transition: opacity 450ms var(--ease-out);
}

.lab1.is-diving .lab1-side,
.lab1.is-diving .lab1-dock,
.lab1.is-diving .lab1-layers {
  opacity: 0;
  pointer-events: none;
}

/* ---------- 贴近地表：防误触提示胶囊 ---------- */
.dive-hint {
  position: absolute;
  z-index: var(--z-header);
  top: var(--gap);
  left: 50%;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 10px;
  max-width: calc(100% - 32px);
  padding: 8px 14px 8px 12px;
  border-radius: var(--radius-pill);
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
  animation: dive-hint-in 0.28s var(--ease-out);
  transition:
    border-color var(--dur-fast) var(--ease-out),
    background var(--dur-fast) var(--ease-out);
}

@keyframes dive-hint-in {
  from {
    opacity: 0;
    translate: 0 -8px;
  }

  to {
    opacity: 1;
    translate: 0 0;
  }
}

.dive-hint:hover,
.dive-hint:focus-visible {
  border-color: rgba(95, 227, 255, 0.45);
  background: linear-gradient(180deg, rgba(18, 33, 56, 0.78), rgba(8, 15, 28, 0.86));
}

.dive-hint__pulse {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-cyan);
  box-shadow: 0 0 8px rgba(95, 227, 255, 0.9);
  animation: dive-hint-pulse 1.8s ease-in-out infinite;
}

@keyframes dive-hint-pulse {
  0%,
  100% {
    opacity: 0.55;
    transform: scale(0.85);
  }

  50% {
    opacity: 1;
    transform: scale(1.2);
  }
}

.dive-hint__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dive-hint__main {
  font-size: var(--text-sm);
  font-weight: 600;
  color: #f2f8ff;
  white-space: nowrap;
}

.dive-hint__meta {
  font-size: var(--text-xs);
  color: var(--color-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dive-hint__icon {
  flex: none;
  width: 15px;
  height: 15px;
  fill: none;
  stroke: var(--color-cyan);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* 俯视卫星近景浮层：450ms 淡入 / 淡出 */
.dive-fade-enter-active,
.dive-fade-leave-active {
  transition: opacity 450ms var(--ease-out);
}

.dive-fade-enter-from,
.dive-fade-leave-to {
  opacity: 0;
}

/* ---------- 右上角图层微开关 ---------- */
.lab1-layers {
  position: absolute;
  z-index: var(--z-header);
  top: var(--gap);
  right: var(--gap);
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 4px;
  border-radius: var(--radius-pill);
}

.micro {
  padding: 4px 11px;
  border: 1px solid transparent;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--color-muted);
  font-size: var(--text-xs);
  white-space: nowrap;
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.micro:hover {
  color: var(--color-text);
}

.micro.is-on {
  background: rgba(95, 227, 255, 0.16);
  color: var(--color-cyan);
}

/* ---------- 左侧面板 ---------- */
.lab1-side {
  position: absolute;
  z-index: var(--z-header);
  top: var(--gap);
  left: var(--gap);
  width: var(--side-width);
  max-height: calc(100% - var(--gap) * 2);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.lab1-head {
  padding: var(--space-4) var(--space-4) var(--space-2);
}

.lab1-title {
  font-size: var(--text-lg);
  font-weight: 600;
  letter-spacing: 0.04em;
}

.lab1-sub {
  margin-top: 2px;
  font-size: var(--text-xs);
  color: var(--color-muted);
}

.lab1-tabs {
  display: flex;
  gap: 2px;
  margin: 0 var(--space-4) var(--space-1);
  padding: 3px;
  border-radius: 12px;
  background: var(--surface-soft);
}

.lab1-tab {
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
    background-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out);
}

.lab1-tab:hover {
  color: var(--color-text);
}

.lab1-tab.is-active {
  background: var(--surface-active);
  color: var(--color-cyan);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.28);
}

.lab1-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4) var(--space-4);
  overflow-y: auto;
}

/* ---------- 读数卡：无边框亮度阶梯面，关键数字放大供教室大屏远看 ---------- */
.card {
  padding: var(--space-3) var(--space-4);
  border-radius: 14px;
  background: var(--surface-soft);
}

.stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-2) var(--space-3);
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.stat__k {
  font-size: var(--text-xs);
  color: var(--color-muted);
}

.stat__v {
  font-size: var(--text-lg);
  font-weight: 600;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;
  color: #f2f8ff;
}

.stat__v--gold {
  color: var(--color-gold);
}

.card__foot {
  margin-top: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--divider-soft);
  font-size: var(--text-xs);
  color: var(--color-muted);
  font-variant-numeric: tabular-nums;
}

/* ---------- 遮罩（先猜后揭晓） ---------- */
.mask {
  align-self: flex-start;
  padding: 1px 10px;
  border: 1px dashed var(--color-gold);
  border-radius: var(--radius-pill);
  background: var(--color-gold-soft);
  color: var(--color-gold);
  font-size: var(--text-xs);
  cursor: pointer;
}

.mask--sm {
  padding: 0 8px;
}

.mask:hover {
  background: rgba(255, 207, 90, 0.22);
}

/* ---------- 开关行 ---------- */
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.row__actions {
  display: inline-flex;
  gap: var(--space-3);
}

.switch {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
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

.switch input:focus-visible + .switch__track {
  outline: 2px solid var(--color-cyan-line);
  outline-offset: 3px;
}

.link {
  padding: 0;
  border: none;
  background: transparent;
  color: var(--color-cyan);
  font-size: var(--text-xs);
  cursor: pointer;
}

.link:hover {
  text-decoration: underline;
}

/* ---------- 区块 ---------- */
.block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding-top: var(--space-3);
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

.hint {
  font-size: var(--text-xs);
  color: var(--color-muted);
}

/* ---------- 滑杆 ---------- */
.slider {
  width: 100%;
  height: 18px;
  margin: 0;
  background: transparent;
  accent-color: var(--color-cyan);
  cursor: pointer;
}

/* ---------- 胶囊 / 分段按钮 ---------- */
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

.seg {
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: 10px;
  background: var(--surface-soft);
}

.seg__item {
  flex: 1 1 0;
  padding: 4px 6px;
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

.seg--compact {
  flex: 0 0 auto;
}

.btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border: 1px solid var(--color-cyan-line);
  border-radius: var(--radius-pill);
  background: var(--color-cyan-soft);
  color: var(--color-cyan);
  font-size: var(--text-xs);
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.btn:hover {
  background: rgba(95, 227, 255, 0.24);
}

.btn.is-on {
  background: rgba(95, 227, 255, 0.28);
  border-color: var(--color-cyan);
}

.btn--ghost {
  border-color: var(--color-line);
  background: transparent;
  color: var(--color-text-soft);
}

.btn--ghost:hover {
  border-color: var(--color-line-strong);
  background: rgba(8, 15, 32, 0.5);
}

.btn--gold {
  align-self: flex-start;
  border-color: rgba(255, 207, 90, 0.6);
  background: var(--color-gold-soft);
  color: var(--color-gold);
}

.btn--gold:hover {
  background: rgba(255, 207, 90, 0.22);
}

.btn svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* ---------- 假设实验提示条 ---------- */
.hypo {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: var(--space-2) var(--space-3);
  border: 1px solid rgba(255, 207, 90, 0.55);
  border-radius: var(--radius-sm);
  background: var(--color-gold-soft);
}

.hypo__title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-gold);
}

.hypo__note {
  font-size: var(--text-xs);
  color: var(--color-text-soft);
  line-height: 1.65;
}

/* ---------- 五城基准表 ---------- */
.city-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
}

.city-table th {
  padding: 4px 4px;
  border-bottom: 1px solid var(--divider-soft);
  color: var(--color-muted);
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}

.city-table td {
  padding: 6px 4px;
  border-bottom: 1px solid var(--divider-soft);
  color: var(--color-text-soft);
  white-space: nowrap;
}

.city-table tbody tr {
  cursor: pointer;
  transition: background-color var(--dur-fast) var(--ease-out);
}

.city-table tbody tr:hover {
  background: rgba(95, 227, 255, 0.08);
}

.city-table tbody tr.is-selected {
  background: var(--color-cyan-soft);
}

.city-table__name {
  color: var(--color-text);
  font-weight: 500;
}

.now {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.now__time {
  color: var(--color-text);
}

.badge {
  padding: 0 6px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--color-line);
  font-size: 11px;
  line-height: 16px;
}

.badge--day {
  border-color: rgba(255, 207, 90, 0.55);
  color: var(--color-gold);
}

.badge--night {
  border-color: rgba(150, 195, 255, 0.35);
  color: var(--color-muted);
}

/* ---------- 国内城市看点 ---------- */
.china-note {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--surface-soft);
}

.china-note__line {
  font-size: var(--text-xs);
  color: var(--color-text-soft);
  font-variant-numeric: tabular-nums;
}

.china-note__line b {
  color: var(--color-gold);
  font-weight: 600;
}

.china-note__highlight {
  font-size: var(--text-xs);
  color: var(--color-muted);
  line-height: 1.65;
}

/* 城市空间：直达对应城市卫星街道近景 */
.urban-jump {
  align-self: flex-start;
  margin-top: 2px;
  color: var(--color-cyan);
  font-size: var(--text-xs);
}

.urban-jump:hover {
  text-decoration: underline;
}

/* ---------- 验证清单 ---------- */
.checklist {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.checklist li {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  font-size: var(--text-xs);
  color: var(--color-muted);
  line-height: 1.6;
}

.checklist li.is-done {
  color: var(--color-text-soft);
}

.check {
  flex: none;
  width: 16px;
  height: 16px;
  margin-top: 1px;
  border: 1px solid var(--color-line-strong);
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.check svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: transparent;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.checklist li.is-done .check {
  border-color: var(--color-cyan-line);
  background: var(--color-cyan-soft);
}

.checklist li.is-done .check svg {
  stroke: var(--color-cyan);
}

/* ---------- 微测验 ---------- */
.quiz__q {
  font-size: var(--text-sm);
  color: var(--color-text);
  line-height: 1.65;
}

.quiz__options {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.quiz__option {
  padding: 7px 11px;
  border: none;
  border-radius: 10px;
  background: var(--surface-soft);
  color: var(--color-text-soft);
  font-size: var(--text-xs);
  text-align: left;
  line-height: 1.55;
  cursor: pointer;
  transition:
    background-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out);
}

.quiz__option:hover {
  background: var(--surface-hover);
}

.quiz__option.is-correct {
  background: rgba(95, 227, 255, 0.16);
  color: var(--color-cyan);
}

.quiz__option.is-wrong {
  background: rgba(255, 90, 77, 0.16);
  color: #ff8f86;
}

.quiz__explain {
  font-size: var(--text-xs);
  line-height: 1.65;
  color: var(--color-text-soft);
}

.quiz__explain.is-correct {
  color: var(--color-cyan);
}

.quiz__explain.is-wrong {
  color: #ff8f86;
}

/* ---------- 底部控制条 ---------- */
.lab1-dock {
  position: absolute;
  z-index: var(--z-header);
  left: calc(var(--side-width) + var(--gap) * 2);
  right: var(--gap);
  bottom: 44px;
  display: flex;
  align-items: stretch;
  gap: var(--space-4);
  padding: var(--space-3) var(--space-4);
}

.dock-block {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.dock-block__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
}

.dock-block__title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text);
  white-space: nowrap;
}

.dock-block__read {
  font-size: var(--text-sm);
  color: var(--color-gold);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dock-block__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.dock-block__row--spin {
  flex-wrap: wrap;
}

.dock-block__hint {
  font-size: var(--text-xs);
  color: var(--color-muted);
}

.dock-sep {
  flex: none;
  width: 1px;
  background: var(--color-line-soft);
}

/* ---------- 窄屏兜底：面板收窄，控制条独占底部 ---------- */
@media (max-width: 1180px) {
  .lab1 {
    --side-width: 340px;
  }
}

@media (max-width: 980px) {
  .lab1-side {
    width: min(360px, calc(100% - var(--gap) * 2));
    max-height: calc(100% - 230px);
  }

  .lab1-dock {
    left: var(--gap);
    bottom: 44px;
    flex-direction: column;
    gap: var(--space-3);
  }

  .dock-sep {
    width: auto;
    height: 1px;
  }

  .dock-block__row--spin {
    flex-wrap: wrap;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lab-globe,
  .lab1-side,
  .lab1-dock,
  .lab1-layers,
  .dive-fade-enter-active,
  .dive-fade-leave-active {
    transition: none;
  }

  .dive-hint,
  .dive-hint__pulse {
    animation: none;
  }
}
</style>
