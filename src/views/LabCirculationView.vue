<script setup lang="ts">
/**
 * 实验室 3 · 大气环流与气候
 *
 * 布局：左侧方案 B 黑曜石柔雾控制面板（三 Tab），右侧是带气压带 / 6 大风带 / 6 条洋流的 3D 地球，
 * 底部一条可收起的三圈环流垂直剖面条。
 *
 * 物理驱动与实验室 1 同源：日期 → solarDeclination(doy) → 气压带风带平移角
 * beltShiftDeg = δ / 23.44 × 7.5°，所以二分 0°、二至 ±7.5° 与教材完全一致。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import GlobeCanvas from '@/components/GlobeCanvas.vue'
import TriCellCrossSection from '@/components/circulation/TriCellCrossSection.vue'
import type { CurrentClickPayload } from '@/components/globe/types'
import { currents, findCurrent } from '@/data'
import type { OceanCurrent } from '@/data/types'
import { useProgress } from '@/composables/useProgress'
import {
  DAYS_IN_YEAR,
  OBLIQUITY_DEG,
  dateFromDayOfYear,
  formatDate,
  seasonOf,
  solarDeclination,
} from '@/composables/useSolar'

type TabId = 'circulation' | 'currents' | 'verify'

const tab = ref<TabId>('circulation')

/* ================= 季节与气压带移动 ================= */

/** 年内序号（滑杆整数） */
const doyFloat = ref(172)
const doy = computed(() => Math.min(DAYS_IN_YEAR, Math.max(1, Math.round(doyFloat.value))))
const date = computed(() => dateFromDayOfYear(doy.value))
/** 太阳直射点纬度（与实验室 1 同源公式） */
const declination = computed(() => solarDeclination(doy.value, OBLIQUITY_DEG))
/** 气压带风带平移角：δ / 23.44 × 7.5°，二分 0°、二至 ±7.5° */
const shift = computed(() => (declination.value / OBLIQUITY_DEG) * 7.5)
/** 北印度洋季风洋流季节：北半球夏半年顺时针，冬半年逆时针 */
const monsoonSeason = computed<'summer' | 'winter'>(() =>
  declination.value >= 0 ? 'summer' : 'winter',
)
const seasonLabel = computed(() => `北半球${seasonOf(doy.value)}`)
const dateLabel = computed(() => formatDate(date.value))

const shiftLabel = computed(() => {
  const value = shift.value
  if (Math.abs(value) < 0.05) return '居中 0.0°'
  return `${value > 0 ? '北移' : '南移'} ${Math.abs(value).toFixed(1)}°`
})

const monsoonDirection = computed(() => (monsoonSeason.value === 'summer' ? '顺时针' : '逆时针'))
const monsoonWind = computed(() => (monsoonSeason.value === 'summer' ? '西南季风' : '东北季风'))
const monsoonLabel = computed(() => `${monsoonDirection.value} · ${monsoonWind.value}`)

/**
 * 35°N 地中海沿岸受哪个气压带 / 风带控制：
 * 副热带高压中心 30°+shift、盛行西风中心 45°+shift；
 * 距某个中心 4° 以内判为受其控制，否则处于两带交替的过渡区。
 */
const MED_LAT = 35
const medBand = computed<{ belt: string; state: string }>(() => {
  const dSub = Math.abs(MED_LAT - (30 + shift.value))
  const dWest = Math.abs(MED_LAT - (45 + shift.value))
  if (dSub <= 4) return { belt: '副热带高气压带', state: '炎热干燥' }
  if (dWest <= 4) return { belt: '盛行西风带', state: '温和多雨' }
  return { belt: '气压带交替', state: '过渡区' }
})

function isNear(target: number): boolean {
  return Math.abs(doy.value - target) <= 1
}

/** 风带与洋流双开状态下的任意交互观察，都视为达成“因果观察” */
function markWindCurrentIfBothOn(): void {
  if (showWinds.value && showCurrent.value) markStep('wind-current-link')
}

function jumpTo(target: number): void {
  doyFloat.value = target
  markWindCurrentIfBothOn()
}

function onDoyInput(event: Event): void {
  doyFloat.value = Number((event.target as HTMLInputElement).value)
  markWindCurrentIfBothOn()
}

/* ================= 图层 ================= */

const showPressure = ref(true)
const showWinds = ref(true)
const showCurrent = ref(true)
const showClouds = ref(true)
const showGraticule = ref(false)

/* ================= 洋流 ================= */

/** 海区筛选：重点主干 / 全部 / 太平洋 / 大西洋 / 印度洋与南大洋 */
type BasinFilter = 'primary' | 'all' | 'pacific' | 'atlantic' | 'indian-southern'

const BASIN_FILTERS = [
  { id: 'primary', label: '重点（8）' },
  { id: 'all', label: '全部' },
  { id: 'pacific', label: '太平洋' },
  { id: 'atlantic', label: '大西洋' },
  { id: 'indian-southern', label: '印度洋与南大洋' },
] as const

/** 课堂默认先看 8 条必考主干洋流 */
const basinFilter = ref<BasinFilter>('primary')

const filteredCurrents = computed<OceanCurrent[]>(() => {
  if (basinFilter.value === 'all') return currents
  if (basinFilter.value === 'primary') {
    return currents.filter((current) => (current.tier ?? 'primary') === 'primary')
  }
  if (basinFilter.value === 'indian-southern') {
    return currents.filter((current) => current.basin === 'indian' || current.basin === 'southern')
  }
  return currents.filter((current) => current.basin === basinFilter.value)
})

const selectedCurrentId = ref<string | null>(null)
const selectedCurrent = computed<OceanCurrent | null>(() =>
  selectedCurrentId.value ? findCurrent(selectedCurrentId.value) ?? null : null,
)

const globeRef = ref<InstanceType<typeof GlobeCanvas> | null>(null)

function focusOf(current: OceanCurrent): [number, number] {
  if (current.focus) return current.focus
  const point = current.path[Math.floor(current.path.length / 2)] ?? [0, 0]
  return [point[1], point[0]]
}

function selectCurrent(current: OceanCurrent): void {
  selectedCurrentId.value = current.id
  const [lat, lon] = focusOf(current)
  globeRef.value?.focusLatLon(lat, lon)
}

/** 列表内点击：再次点击已选中的洋流取消选中并关闭右侧浮卡 */
function pickCurrent(current: OceanCurrent): void {
  markWindCurrentIfBothOn()
  if (selectedCurrentId.value === current.id) {
    selectedCurrentId.value = null
    return
  }
  selectCurrent(current)
}

/** 关闭右上角洋流详情浮卡（× / 点击地球空白 / Esc） */
function closeCurrentCard(): void {
  selectedCurrentId.value = null
}

function onCurrentClick(payload: CurrentClickPayload): void {
  // 只在「洋流与气候」Tab 内点到筛选之外的洋流时切回「全部」；不抢占其他 Tab
  if (tab.value === 'currents' && !filteredCurrents.value.includes(payload.current)) {
    basinFilter.value = 'all'
  }
  selectCurrent(payload.current)
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeCurrentCard()
}

/** 北印度洋季风洋流详情里的夏 / 冬快捷对比 */
function setMonsoonSeason(season: 'summer' | 'winter'): void {
  doyFloat.value = season === 'summer' ? 172 : 355
}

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
  next.add('monsoon')
  next.add('med')
  next.add('dock')
  revealed.value = next
}

function hideAll(): void {
  revealed.value = new Set()
}

watch(guessMode, () => {
  revealed.value = new Set()
})

/* ================= 进度与验证清单 ================= */

const { progress, markVisited, completeStep } = useProgress()
const LAB_ID = 'circulation' as const

function isDone(stepId: string): boolean {
  return progress.value.labs[LAB_ID].completedSteps.includes(stepId)
}

function markStep(stepId: string): void {
  if (!isDone(stepId)) completeStep(LAB_ID, stepId)
}

const seenSummer = ref(false)
const seenWinter = ref(false)

function checkSeasonShift(): void {
  if (isNear(172)) seenSummer.value = true
  if (isNear(355)) seenWinter.value = true
  if (seenSummer.value && seenWinter.value) markStep('season-shift')
}

watch(doy, checkSeasonShift)

/** 风带与洋流同时开启即视为完成“因果观察” */
function toggleWind(): void {
  showWinds.value = !showWinds.value
  if (showWinds.value && showCurrent.value) markStep('wind-current-link')
}

function toggleCurrent(): void {
  showCurrent.value = !showCurrent.value
  if (showCurrent.value && showWinds.value) markStep('wind-current-link')
}

/** 选中北印度洋季风洋流并看全夏顺冬逆 */
const monsoonSeasonsSeen = ref<Set<'summer' | 'winter'>>(new Set())

watch([selectedCurrentId, monsoonSeason], () => {
  if (selectedCurrentId.value !== 'north-indian-monsoon') return
  const next = new Set(monsoonSeasonsSeen.value)
  next.add(monsoonSeason.value)
  monsoonSeasonsSeen.value = next
  if (next.has('summer') && next.has('winter')) markStep('monsoon-reverse')
})

const checklist = computed(() => [
  {
    id: 'season-shift',
    label: '切换北半球夏 / 冬，验证气压带风带季节移动与 35°N 受控变化',
    done: isDone('season-shift'),
  },
  {
    id: 'wind-current-link',
    label: '同时开启「风带」与「洋流」，观察风向与大洋环流的对应关系',
    done: isDone('wind-current-link'),
  },
  {
    id: 'monsoon-reverse',
    label: '选中北印度洋季风洋流，完成夏顺冬逆的流向对比',
    done: isDone('monsoon-reverse'),
  },
  { id: 'quiz-done', label: '完成下方 2 道大气环流与洋流微测验', done: isDone('quiz-done') },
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
    question: '北半球夏季，位于 30°N–40°N 大陆西岸的地中海沿岸气候炎热干燥，其主要成因是？',
    options: [
      {
        id: 'a',
        text: '气压带风带随太阳直射点北移，该地受副热带高气压带下沉气流控制',
      },
      { id: 'b', text: '赤道低气压带北移，该地盛行上升气流，多对流雨' },
      { id: 'c', text: '盛行西风带南移，该地受海洋暖湿气流影响' },
    ],
    answer: 'a',
    explain:
      '夏季太阳直射点北移，气压带风带随之北移，30°N–40°N 大陆西岸被副热带高气压带控制，下沉气流旺盛、水汽难以凝结，因此炎热干燥。',
  },
  {
    id: 'q2',
    question: '关于全球表层洋流分布与气候影响，下列说法正确的是？',
    options: [
      {
        id: 'a',
        text: '副热带海区大洋环流呈北顺南逆，北印度洋季风洋流呈夏顺冬逆，寒流对沿岸降温减湿',
      },
      { id: 'b', text: '副热带海区大洋环流呈北逆南顺，北印度洋季风洋流呈夏逆冬顺' },
      { id: 'c', text: '暖流对沿岸降温减湿，寒流对沿岸增温增湿' },
    ],
    answer: 'a',
    explain:
      '受地转偏向力与盛行风驱动，副热带海区北半球呈顺时针、南半球呈逆时针；北印度洋随季风夏顺冬逆；暖流增温增湿、寒流降温减湿。',
  },
]

const answers = ref<Record<string, string>>({})

const quizPassed = computed(() => QUIZZES.every((quiz) => answers.value[quiz.id] === quiz.answer))

function choose(quizId: string, optionId: string): void {
  answers.value = { ...answers.value, [quizId]: optionId }
  if (quizPassed.value) markStep('quiz-done')
}

/* ================= 构图与底部剖面条 ================= */

const dockCollapsed = ref(false)
const viewOffsetX = ref(0)
const viewOffsetY = ref(0)
const fitPaddingBottom = ref(0)

function updateViewOffset(): void {
  const width = window.innerWidth
  if (width >= 1180) {
    // 地球略偏左，给右上角洋流详情浮卡多留一点呼吸空间
    viewOffsetX.value = 150
  } else if (width >= 980) {
    viewOffsetX.value = 140
  } else {
    viewOffsetX.value = 0
  }
  // 底部剖面条展开约 250px、收起约 104px；地球圆心再上移一半，落在面板右侧的净空正中
  const bottom = width >= 980 ? (dockCollapsed.value ? 104 : 250) : 0
  fitPaddingBottom.value = bottom
  viewOffsetY.value = bottom / 2
}

watch(dockCollapsed, updateViewOffset)

function resetView(): void {
  globeRef.value?.resetView()
}

onMounted(() => {
  markVisited(LAB_ID)
  checkSeasonShift()
  updateViewOffset()
  window.addEventListener('resize', updateViewOffset)
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateViewOffset)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="lab-page lab3">
    <div class="lab-globe">
      <GlobeCanvas
        ref="globeRef"
        :date="date"
        :show-clouds="showClouds"
        :show-graticule="showGraticule"
        :show-winds="showWinds"
        :show-current="showCurrent"
        :show-cities="false"
        :show-subsolar-marker="false"
        wind-mode="global"
        :show-pressure-belts="showPressure"
        :belt-shift-deg="shift"
        :monsoon-season="monsoonSeason"
        :selected-current-id="selectedCurrentId"
        :view-offset-x="viewOffsetX"
        :view-offset-y="viewOffsetY"
        :fit-padding-bottom="fitPaddingBottom"
        @current-click="onCurrentClick"
        @select-clear="closeCurrentCard"
      />
    </div>

    <!-- 左侧：方案 B 黑曜石柔雾面板 -->
    <aside class="lab3-side glass">
      <header class="lab3-head">
        <div class="lab3-head__text">
          <h1 class="lab3-title">实验室 3 · 大气环流与气候</h1>
          <p class="lab3-sub">气压带风带季节移动 · 洋流与沿岸气候</p>
        </div>
        <button type="button" class="reset" @click="resetView">复位视角</button>
      </header>

      <div class="lab3-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="lab3-tab"
          :class="{ 'is-active': tab === 'circulation' }"
          :aria-selected="tab === 'circulation'"
          @click="tab = 'circulation'"
        >
          环流与图层
        </button>
        <button
          type="button"
          role="tab"
          class="lab3-tab"
          :class="{ 'is-active': tab === 'currents' }"
          :aria-selected="tab === 'currents'"
          @click="tab = 'currents'"
        >
          洋流与气候
        </button>
        <button
          type="button"
          role="tab"
          class="lab3-tab"
          :class="{ 'is-active': tab === 'verify' }"
          :aria-selected="tab === 'verify'"
          @click="tab = 'verify'"
        >
          验证与小测
        </button>
      </div>

      <!-- Tab 1：环流与图层 -->
      <div v-if="tab === 'circulation'" class="lab3-body">
        <section class="block block--tight">
          <div class="block__head">
            <span>季节与气压带移动</span>
            <b>{{ dateLabel }}</b>
          </div>
          <div class="quick">
            <button
              type="button"
              class="chip"
              :class="{ 'is-active': isNear(80) || isNear(266) }"
              @click="jumpTo(80)"
            >
              春分 / 秋分
            </button>
            <button
              type="button"
              class="chip"
              :class="{ 'is-active': isNear(172) }"
              @click="jumpTo(172)"
            >
              北半球夏
            </button>
            <button
              type="button"
              class="chip"
              :class="{ 'is-active': isNear(355) }"
              @click="jumpTo(355)"
            >
              北半球冬
            </button>
          </div>
          <input
            class="slider"
            type="range"
            min="1"
            :max="DAYS_IN_YEAR"
            step="1"
            :value="doy"
            aria-label="全年日期滑杆"
            @input="onDoyInput"
          />
        </section>

        <section class="card">
          <div class="stats">
            <div class="stat">
              <span class="stat__k">当前季节与日期</span>
              <span class="stat__v">{{ seasonLabel }}</span>
              <span class="stat__sub">{{ dateLabel }}</span>
            </div>
            <div class="stat">
              <span class="stat__k">气压带风带偏移</span>
              <span class="stat__v stat__v--gold">{{ shiftLabel }}</span>
            </div>
            <div class="stat">
              <span class="stat__k">北印度洋洋流</span>
              <button
                v-if="isMasked('monsoon')"
                type="button"
                class="mask"
                @click="reveal('monsoon')"
              >
                点击揭晓
              </button>
              <span v-else class="stat__v">{{ monsoonDirection }}</span>
              <span v-if="!isMasked('monsoon')" class="stat__sub">{{ monsoonWind }}</span>
            </div>
            <div class="stat">
              <span class="stat__k">35°N 地中海沿岸</span>
              <button v-if="isMasked('med')" type="button" class="mask" @click="reveal('med')">
                点击揭晓
              </button>
              <span v-else class="stat__v stat__v--gold">{{ medBand.belt }}</span>
              <span v-if="!isMasked('med')" class="stat__sub">{{ medBand.state }}</span>
            </div>
          </div>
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
            <span>核心图层</span>
          </div>
          <div class="layers">
            <button
              type="button"
              class="layer"
              :class="{ 'is-on': showPressure }"
              :aria-pressed="showPressure"
              @click="showPressure = !showPressure"
            >
              气压带（7 带）
            </button>
            <button
              type="button"
              class="layer"
              :class="{ 'is-on': showWinds }"
              :aria-pressed="showWinds"
              @click="toggleWind"
            >
              风带（6 带全风场）
            </button>
            <button
              type="button"
              class="layer"
              :class="{ 'is-on': showCurrent }"
              :aria-pressed="showCurrent"
              @click="toggleCurrent"
            >
              表层洋流（{{ currents.length }} 条）
            </button>
          </div>
          <div class="quick quick--dense">
            <button
              type="button"
              class="chip"
              :class="{ 'is-active': showClouds }"
              @click="showClouds = !showClouds"
            >
              云层
            </button>
            <button
              type="button"
              class="chip"
              :class="{ 'is-active': showGraticule }"
              @click="showGraticule = !showGraticule"
            >
              经纬网
            </button>
          </div>
        </section>

        <p v-if="showWinds && showCurrent" class="link-hint">
          因果提示：信风与盛行西风驱动表层洋流，形成「北顺南逆」大洋环流与西风漂流。
        </p>
      </div>

      <!-- Tab 2：洋流与气候 -->
      <div v-else-if="tab === 'currents'" class="lab3-body">
        <section class="block block--tight">
          <div class="block__head">
            <span>教材核准洋流（{{ currents.length }} 条）</span>
            <b>{{ seasonLabel }}</b>
          </div>
          <div class="basin-seg" role="group" aria-label="海区筛选">
            <button
              v-for="item in BASIN_FILTERS"
              :key="item.id"
              type="button"
              class="basin-seg__item"
              :class="{ 'is-active': basinFilter === item.id }"
              :aria-pressed="basinFilter === item.id"
              @click="basinFilter = item.id"
            >
              {{ item.label }}
            </button>
          </div>
          <div class="cur-list">
            <button
              v-for="current in filteredCurrents"
              :key="current.id"
              type="button"
              class="cur"
              :class="{ 'is-selected': selectedCurrentId === current.id }"
              @click="pickCurrent(current)"
            >
              <span class="cur__name">{{ current.name }}</span>
              <span class="cur__badge" :class="current.kind === 'warm' ? 'is-warm' : 'is-cold'">
                {{ current.kind === 'warm' ? '暖流' : '寒流' }}
              </span>
              <span v-if="current.alias" class="cur__alias">{{ current.alias }}</span>
            </button>
          </div>
          <p class="hint">点击列表中任意洋流，或在 3D 地球上直接点击洋流线，右侧将弹出详解卡。</p>
        </section>
      </div>

      <!-- Tab 3：验证与小测 -->
      <div v-else class="lab3-body">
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

      <p class="lab3-note">
        气压带风带为理想化均匀地表三圈环流示意模型；洋流路径据高中地理教材核准。
      </p>
    </aside>

    <!-- 右上角：独立洋流详情浮卡 -->
    <Transition name="card-pop">
      <aside
        v-if="selectedCurrent"
        class="current-card glass"
        :class="{ 'is-dock-collapsed': dockCollapsed }"
        aria-label="洋流详情"
      >
        <header class="cc-head">
          <div class="cc-titles">
            <h2 class="cc-name">{{ selectedCurrent.name }}</h2>
            <p v-if="selectedCurrent.alias" class="cc-alias">{{ selectedCurrent.alias }}</p>
          </div>
          <span
            class="cur__badge cc-badge"
            :class="selectedCurrent.kind === 'warm' ? 'is-warm' : 'is-cold'"
          >
            {{ selectedCurrent.kind === 'warm' ? '暖流' : '寒流' }}
          </span>
          <button
            type="button"
            class="cc-close"
            aria-label="关闭洋流详情"
            @click="closeCurrentCard"
          >
            <svg viewBox="0 0 14 14" aria-hidden="true">
              <path d="M3.6 3.6l6.8 6.8M10.4 3.6l-6.8 6.8" />
            </svg>
          </button>
        </header>

        <div class="cc-body">
          <div class="detail__line">
            <span class="detail__k">所属环流</span>
            <span class="detail__v">{{ selectedCurrent.gyre ?? '—' }}</span>
          </div>
          <div class="detail__line">
            <span class="detail__k">流向概述</span>
            <span class="detail__v">{{ selectedCurrent.summary }}</span>
          </div>
          <div class="detail__line">
            <span class="detail__k">沿岸气候影响</span>
            <span class="detail__v">{{ selectedCurrent.climateEffect }}</span>
          </div>
        </div>

        <div v-if="selectedCurrent.id === 'north-indian-monsoon'" class="monsoon">
          <p class="monsoon__title">季风反转演示（夏顺冬逆）</p>
          <div class="monsoon__actions">
            <button
              type="button"
              class="btn"
              :class="{ 'is-on': monsoonSeason === 'summer' }"
              @click="setMonsoonSeason('summer')"
            >
              切到北半球夏（顺时针）
            </button>
            <button
              type="button"
              class="btn btn--gold"
              :class="{ 'is-on': monsoonSeason === 'winter' }"
              @click="setMonsoonSeason('winter')"
            >
              切到北半球冬（逆时针）
            </button>
          </div>
          <p class="monsoon__now">当前：{{ monsoonLabel }}</p>
        </div>

        <p class="cc-hint">按 Esc 或点击地球空白处关闭</p>
      </aside>
    </Transition>

    <!-- 底部：三圈环流垂直剖面条 -->
    <section class="lab3-dock glass" :class="{ 'is-collapsed': dockCollapsed }">
      <header class="dock-head">
        <span class="dock-title">三圈环流垂直剖面（90°S — 90°N）</span>
        <span class="dock-read">{{ shiftLabel }}</span>
        <button
          v-if="guessMode && !revealed.has('dock')"
          type="button"
          class="mask mask--sm"
          @click="reveal('dock')"
        >
          揭晓剖面
        </button>
        <button type="button" class="dock-toggle" @click="dockCollapsed = !dockCollapsed">
          <svg viewBox="0 0 14 14" aria-hidden="true">
            <path v-if="dockCollapsed" d="M3.2 9.2 7 5.4l3.8 3.8" />
            <path v-else d="M3.2 4.8 7 8.6l3.8-3.8" />
          </svg>
          <span>{{ dockCollapsed ? '展开' : '收起' }}</span>
        </button>
      </header>
      <TriCellCrossSection
        v-if="!dockCollapsed"
        :shift-deg="shift"
        :season-label="seasonLabel"
        :hide-answer="guessMode && !revealed.has('dock')"
      />
    </section>
  </div>
</template>

<style scoped>
.lab3 {
  --side-width: 360px;
  --gap: var(--space-4);
}

/* ---------- 左侧面板 ---------- */
.lab3-side {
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

.lab3-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-4) var(--space-2);
}

.lab3-head__text {
  min-width: 0;
}

.lab3-title {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.lab3-sub {
  margin-top: 2px;
  font-size: var(--text-xs);
  color: var(--color-muted);
}

.reset {
  flex: none;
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

.reset:hover {
  background: var(--surface-hover);
  color: var(--color-text);
}

.lab3-tabs {
  display: flex;
  gap: 2px;
  margin: 0 var(--space-4) var(--space-1);
  padding: 3px;
  border-radius: 12px;
  background: var(--surface-soft);
}

.lab3-tab {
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

.lab3-tab:hover {
  color: var(--color-text);
}

.lab3-tab.is-active {
  background: var(--surface-active);
  color: var(--color-cyan);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.28);
}

.lab3-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px var(--space-4) 12px;
  overflow-y: auto;
}

.lab3-note {
  flex: none;
  margin: 0 var(--space-4) 12px;
  padding-top: var(--space-2);
  border-top: 1px solid var(--divider-soft);
  font-size: 11px;
  line-height: 1.55;
  color: rgba(142, 164, 200, 0.72);
}

/* ---------- 区块与读数卡 ---------- */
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

.card {
  padding: 10px 14px;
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
  font-size: var(--text-base);
  font-weight: 600;
  line-height: 1.4;
  color: #f2f8ff;
}

.stat__v--gold {
  color: var(--color-gold);
}

.stat__sub {
  font-size: 11px;
  line-height: 1.45;
  color: var(--color-muted);
}

/* ---------- 遮罩 ---------- */
.mask {
  align-self: flex-start;
  padding: 1px 10px;
  border: 1px dashed var(--color-gold);
  border-radius: var(--radius-pill);
  background: var(--color-gold-soft);
  color: var(--color-gold);
  font-size: var(--text-xs);
  cursor: pointer;
  white-space: nowrap;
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

/* ---------- 滑杆 / 胶囊 / 按钮 ---------- */
.slider {
  width: 100%;
  height: 18px;
  margin: 0;
  background: transparent;
  accent-color: var(--color-cyan);
  cursor: pointer;
}

.quick {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.quick--dense {
  margin-top: 2px;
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

.layers {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.layer {
  display: flex;
  align-items: center;
  padding: 6px 11px;
  border: none;
  border-radius: 10px;
  background: var(--surface-soft);
  color: var(--color-muted);
  font-size: var(--text-xs);
  text-align: left;
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.layer::before {
  content: "";
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-right: 8px;
  border-radius: 50%;
  background: rgba(150, 195, 255, 0.35);
  transition: background-color var(--dur-fast) var(--ease-out);
}

.layer:hover {
  background: var(--surface-hover);
  color: var(--color-text);
}

.layer.is-on {
  background: rgba(95, 227, 255, 0.12);
  color: var(--color-cyan);
}

.layer.is-on::before {
  background: var(--color-cyan);
  box-shadow: 0 0 8px rgba(95, 227, 255, 0.8);
}

.link-hint {
  padding: 6px 10px;
  border-radius: 10px;
  background: var(--color-gold-soft);
  color: #ffe1a3;
  font-size: var(--text-xs);
  line-height: 1.62;
}

.btn {
  padding: 5px 10px;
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

.btn:hover {
  background: var(--surface-hover);
  color: var(--color-text);
}

.btn.is-on {
  border-color: currentColor;
  background: rgba(95, 227, 255, 0.16);
  color: var(--color-cyan);
}

.btn--gold.is-on {
  background: var(--color-gold-soft);
  color: var(--color-gold);
}

.hint {
  font-size: var(--text-xs);
  color: var(--color-muted);
  line-height: 1.7;
}

/* ---------- 洋流列表 ---------- */
/* ---------- 海区筛选分段胶囊 ---------- */
.basin-seg {
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: 10px;
  background: var(--surface-soft);
}

.basin-seg__item {
  flex: 1 1 auto;
  padding: 4px 6px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--color-muted);
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.basin-seg__item:hover {
  color: var(--color-text);
}

.basin-seg__item.is-active {
  background: var(--surface-active);
  color: var(--color-cyan);
}

.cur-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.cur {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  padding: 7px 11px;
  border: none;
  border-radius: 10px;
  background: var(--surface-soft);
  color: var(--color-text-soft);
  font-size: var(--text-sm);
  text-align: left;
  cursor: pointer;
  transition:
    background-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out);
}

.cur:hover {
  background: var(--surface-hover);
}

.cur.is-selected {
  background: rgba(95, 227, 255, 0.1);
  color: var(--color-text);
  box-shadow: inset 2px 0 0 var(--color-cyan);
}

.cur__name {
  font-weight: 500;
  white-space: nowrap;
}

.cur__badge {
  flex: none;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  line-height: 17px;
  font-weight: 500;
}

.cur__badge.is-warm {
  background: var(--color-red-soft);
  color: #ff9a91;
}

.cur__badge.is-cold {
  background: rgba(77, 166, 255, 0.14);
  color: #8fc4ff;
}

.cur__alias {
  margin-left: auto;
  font-size: 11px;
  color: var(--color-muted);
  white-space: nowrap;
}

.detail__line {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

/* 从第二条起用细分隔线拉开模块呼吸感 */
.detail__line + .detail__line {
  padding-top: 12px;
  border-top: 1px solid var(--divider-soft);
}

.detail__k {
  font-size: 13px;
  font-weight: 500;
  color: rgba(164, 192, 232, 0.85);
}

.detail__v {
  font-size: 15px;
  line-height: 1.72;
  color: var(--color-text);
}

/* ---------- 右上角独立洋流详情浮卡 ---------- */
.current-card {
  position: absolute;
  z-index: calc(var(--z-header) + 1);
  top: var(--gap);
  right: var(--gap);
  width: 320px;
  min-height: min(390px, calc(100% - 268px));
  max-height: calc(100% - 268px);
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px 22px 18px;
  overflow-y: auto;
}

.current-card.is-dock-collapsed {
  min-height: min(390px, calc(100% - 116px));
  max-height: calc(100% - 116px);
}

.cc-head {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
}

.cc-titles {
  flex: 1 1 auto;
  min-width: 0;
}

.cc-name {
  font-size: 20px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.01em;
  color: #f2f8ff;
}

.cc-alias {
  margin-top: 3px;
  font-size: 13px;
  color: var(--color-muted);
}

.cc-badge {
  margin-top: 3px;
  padding: 2px 9px;
  font-size: 12px;
  line-height: 18px;
}

.cc-close {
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
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.cc-close:hover {
  background: var(--surface-hover);
  color: var(--color-text);
}

.cc-close svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
}

.cc-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.cc-hint {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--divider-soft);
  font-size: 12px;
  letter-spacing: 0.02em;
  color: rgba(142, 164, 200, 0.66);
}

/* 浮卡进出场：180ms 轻量淡入 + 右移复位 */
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

.monsoon {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 2px;
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(95, 227, 255, 0.06);
}

.monsoon__title {
  font-size: 13px;
  color: var(--color-cyan);
}

.monsoon__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

/* 季风对比按钮在展板上放大一档 */
.monsoon .btn {
  padding: 6px 12px;
  font-size: 13px;
}

.monsoon__now {
  font-size: 12px;
  color: var(--color-muted);
}

/* ---------- 验证清单与测验 ---------- */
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

/* ---------- 底部剖面条 ---------- */
.lab3-dock {
  position: absolute;
  z-index: var(--z-header);
  left: calc(var(--side-width) + var(--gap) * 2);
  right: var(--gap);
  bottom: 40px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 14px 12px;
}

.dock-head {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.dock-title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text);
  white-space: nowrap;
}

.dock-read {
  font-size: var(--text-sm);
  color: var(--color-gold);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dock-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: auto;
  padding: 3px 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-pill);
  background: var(--surface-soft);
  color: var(--color-muted);
  font-size: var(--text-xs);
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.dock-toggle:hover {
  background: var(--surface-hover);
  color: var(--color-text);
}

.dock-toggle svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.lab3-dock.is-collapsed {
  padding-bottom: 10px;
}

/* ---------- 窄屏兜底 ---------- */
@media (max-width: 1180px) {
  .lab3 {
    --side-width: 340px;
  }

  .current-card {
    width: 292px;
  }
}

@media (max-width: 980px) {
  .lab3-side {
    width: min(360px, calc(100% - var(--gap) * 2));
    max-height: calc(100% - 236px);
  }

  .lab3-dock {
    left: var(--gap);
    bottom: 36px;
  }

  .current-card {
    width: min(320px, calc(100% - var(--gap) * 2));
    min-height: auto;
    max-height: calc(100% - 236px);
  }
}

@media (max-width: 720px) {
  .lab3-side {
    max-height: calc(100% - 210px);
  }

  .dock-title {
    font-size: var(--text-xs);
    white-space: normal;
  }

  .dock-read {
    font-size: var(--text-xs);
  }
}
</style>
