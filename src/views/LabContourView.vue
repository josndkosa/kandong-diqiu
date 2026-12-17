<script setup lang="ts">
/**
 * 实验室 2 · 等高线地形
 *
 * 布局：顶部一条紧凑控制栏（水位切片 / 模式切换 / 先猜后揭晓），中间是 2D 等高线图与
 * 3D 山体的双视口对照区，底部是随模式切换的折叠信息区。
 * 所有高程、坡度、等高线与判题都来自 src/composables/useTerrain.ts，这里只做展示与交互。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Contour2DCanvas from '@/components/terrain/Contour2DCanvas.vue'
import ProfileChart from '@/components/terrain/ProfileChart.vue'
import Terrain3DCanvas from '@/components/terrain/Terrain3DCanvas.vue'
import { useProgress } from '@/composables/useProgress'
import {
  PRESET_PROFILES,
  TERRAIN_FEATURES,
  WATER_LEVEL_MAX,
  classifySlope,
  distanceM,
  elevationAt,
  evaluateCampSite,
  evaluateDamSite,
  sampleProfile,
  slopeAt,
  slopeClassLabel,
  splitProfileAtPeak,
  type FeatureId,
  type PresetProfile,
  type ProfileLine,
  type ProfileSplit,
  type SiteEvaluation,
  type SiteMark,
  type TerrainMode,
  type TerrainProfile,
  type UV,
} from '@/composables/useTerrain'

/* ================= 状态 ================= */

const MODES: ReadonlyArray<{ id: TerrainMode; label: string; title: string; hint: string }> = [
  { id: 'explore', label: '自由探索', title: '自由探索', hint: '移动光标读海拔与坡度，对照判读法则' },
  { id: 'profile', label: '画剖面线', title: '画剖面线', hint: '在 2D 图上拖动画出 A → B，或加载预设线' },
  { id: 'challenge', label: '选址挑战', title: '选址挑战', hint: '在 2D 图上点击落点，验证你的判断' },
]

const mode = ref<TerrainMode>('explore')
const waterLevel = ref(0)
const showFeatures = ref(false)
const guessMode = ref(false)
const revealed = ref<Set<string>>(new Set())
const infoCollapsed = ref(false)

/** 2D 光标位置：同时驱动 3D 探针与读数 */
const cursor = ref<UV | null>(null)
const profileLine = ref<ProfileLine | null>(null)

const challengeIndex = ref(0)
const campResult = ref<SiteEvaluation | null>(null)
const damResult = ref<SiteEvaluation | null>(null)
const campMark = ref<SiteMark | null>(null)
const damMark = ref<SiteMark | null>(null)

const terrainRef = ref<InstanceType<typeof Terrain3DCanvas> | null>(null)

/* ================= 水位切片 ================= */

const WATER_QUICK = [200, 300, 400] as const
/** 注水演示：约 9 秒从 0 m 涨到最高水位 */
const FILL_RATE = WATER_LEVEL_MAX / 9
/** 选址挑战的验证水位：山谷 / 洼地 / 峡口都会被淹没，安全高地与坝顶不受影响 */
const DEMO_WATER_LEVEL = 300

const playing = ref(false)
let fillTarget = WATER_LEVEL_MAX
let rafId = 0
let lastFrame = 0

function loop(now: number): void {
  const dt = Math.min(0.25, Math.max(0, (now - lastFrame) / 1000))
  lastFrame = now
  const next = waterLevel.value + dt * FILL_RATE
  if (next >= fillTarget) {
    waterLevel.value = fillTarget
    playing.value = false
    rafId = 0
    return
  }
  waterLevel.value = next
  rafId = requestAnimationFrame(loop)
}

function stopFill(): void {
  playing.value = false
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
}

function startFill(target: number): void {
  fillTarget = target
  if (waterLevel.value >= target) waterLevel.value = 0
  playing.value = true
  lastFrame = performance.now()
  if (!rafId) rafId = requestAnimationFrame(loop)
}

function togglePlay(): void {
  if (playing.value) {
    stopFill()
    return
  }
  markStep('water-slice')
  startFill(WATER_LEVEL_MAX)
}

function setWater(level: number): void {
  stopFill()
  waterLevel.value = level
  markStep('water-slice')
}

function onWaterInput(event: Event): void {
  setWater(Number((event.target as HTMLInputElement).value))
}

const waterLabel = computed(() =>
  waterLevel.value <= 0 ? '0 m（未注水）' : `${Math.round(waterLevel.value)} m`,
)

/* ================= 课堂先猜后揭晓 ================= */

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
  for (const feature of TERRAIN_FEATURES) next.add(feature.id)
  next.add('profile:max')
  revealed.value = next
}

function hideAll(): void {
  revealed.value = new Set()
}

watch(guessMode, () => {
  revealed.value = new Set()
})

const hiddenFeatures = computed<FeatureId[]>(() =>
  guessMode.value ? TERRAIN_FEATURES.filter((item) => !revealed.value.has(item.id)).map((item) => item.id) : [],
)

/* ================= 自由探索读数 ================= */

const cursorReadout = computed(() => {
  const point = cursor.value
  if (!point) return null
  const slope = slopeAt(point.u, point.v)
  return {
    elevation: elevationAt(point.u, point.v),
    degrees: slope.degrees,
    percent: slope.percent,
    kind: classifySlope(slope.degrees),
  }
})

/** 光标附近的地形部位（180 m 内最近的一个） */
const nearFeature = computed(() => {
  const point = cursor.value
  if (!point) return null
  let best: (typeof TERRAIN_FEATURES)[number] | null = null
  let bestDistance = 180
  for (const feature of TERRAIN_FEATURES) {
    const d = distanceM(point, feature)
    if (d < bestDistance) {
      best = feature
      bestDistance = d
    }
  }
  return best
})

const RULES = [
  { key: '密陡疏缓', text: '等高线越密集，坡度越陡；越稀疏，坡度越缓。' },
  { key: '凸高为谷', text: '等高线向高处凸出的是山谷，暴雨时容易汇水。' },
  { key: '凸低为脊', text: '等高线向低处凸出的是山脊，是分水岭。' },
] as const

/* ================= 剖面线 ================= */

const profile = computed<TerrainProfile | null>(() =>
  profileLine.value ? sampleProfile(profileLine.value.from, profileLine.value.to) : null,
)

/** 最高点在剖面内部且两侧都够长时，才把剖面分成前后两段做陡缓对比 */
const split = computed<ProfileSplit | null>(() => {
  const line = profileLine.value
  const current = profile.value
  if (!line || !current) return null
  if (current.maxPoint.distance < 150 || current.length - current.maxPoint.distance < 150) return null
  return splitProfileAtPeak(line.from, line.to)
})

const isSteepPreset = computed(() => profileLine.value?.presetId === 'steep-vs-gentle')

const steepLabel = computed(() => {
  if (!split.value) return ''
  const name = isSteepPreset.value ? '陡坡段' : '起点→最高点'
  return `${name} 平均 ${split.value.before.avgSlopeDeg.toFixed(1)}°`
})

const gentleLabel = computed(() => {
  if (!split.value) return ''
  const name = isSteepPreset.value ? '缓坡段' : '最高点→终点'
  return `${name} 平均 ${split.value.after.avgSlopeDeg.toFixed(1)}°`
})

const slopeRatio = computed(() => {
  if (!split.value) return null
  const gentle = split.value.after.avgSlopeDeg
  return gentle > 0.01 ? split.value.before.avgSlopeDeg / gentle : null
})

function loadPreset(preset: PresetProfile): void {
  profileLine.value = { from: { ...preset.from }, to: { ...preset.to }, presetId: preset.id }
  markStep('profile-draw')
}

function onProfileDrawn(line: ProfileLine): void {
  profileLine.value = line
  markStep('profile-draw')
}

/* ================= 选址挑战 ================= */

interface Challenge {
  id: 'camp' | 'dam'
  index: number
  title: string
  brief: string
  hint: string
  demoLabel: string
}

const CHALLENGES: readonly Challenge[] = [
  {
    id: 'camp',
    index: 1,
    title: '暴雨露营避险',
    brief: '周末暴雨预警，班级要在图上选一处安全露营点。请在 2D 等高线图上点击你认为最安全的位置。',
    hint: '避开山谷汇水线与极陡坡，选在鞍部或开阔缓坡高地。',
    demoLabel: '注水到 300 m，看营地会不会被淹',
  },
  {
    id: 'dam',
    index: 2,
    title: '水库坝址选址',
    brief: '要在图上修一座水库大坝。请在 2D 等高线图上点击最适合建坝的位置。',
    hint: '口袋形洼地出口处的狭窄峡口：坝体短、上游库容大。',
    demoLabel: '注水到 300 m，看峡口蓄水',
  },
]

const currentChallenge = computed(() => CHALLENGES[challengeIndex.value])
const currentResult = computed(() => (challengeIndex.value === 0 ? campResult.value : damResult.value))

const marks = computed<SiteMark[]>(() => {
  const list: SiteMark[] = []
  if (campMark.value) list.push(campMark.value)
  if (damMark.value) list.push(damMark.value)
  return list
})

const campPassed = computed(() => campResult.value?.verdict === 'safe')
const damPassed = computed(() => damResult.value?.verdict === 'safe')

function isChallengePassed(id: Challenge['id']): boolean {
  return id === 'camp' ? campPassed.value : damPassed.value
}

/** 露营点落在山谷汇水线时，3D 山谷线红色闪烁警示（离开挑战模式立即停止） */
const alertValley = computed(
  () =>
    mode.value === 'challenge' &&
    challengeIndex.value === 0 &&
    campResult.value?.verdict === 'danger' &&
    campResult.value.inValley,
)

function onPick(point: UV): void {
  if (challengeIndex.value === 0) {
    const result = evaluateCampSite(point.u, point.v)
    campResult.value = result
    campMark.value = { kind: 'camp', u: point.u, v: point.v, verdict: result.verdict, label: '营地' }
  } else {
    const result = evaluateDamSite(point.u, point.v)
    damResult.value = result
    damMark.value = { kind: 'dam', u: point.u, v: point.v, verdict: result.verdict, label: '坝址' }
  }
}

function floodDemo(): void {
  markStep('water-slice')
  startFill(DEMO_WATER_LEVEL)
}

watch([campPassed, damPassed], ([camp, dam]) => {
  if (camp && dam) markStep('challenge-passed')
})

/* ================= 进度与验证清单 ================= */

const { progress, markVisited, completeStep } = useProgress()
const LAB_ID = 'contour' as const

function isDone(stepId: string): boolean {
  return progress.value.labs[LAB_ID].completedSteps.includes(stepId)
}

function markStep(stepId: string): void {
  if (!isDone(stepId)) completeStep(LAB_ID, stepId)
}

const checklist = computed(() => [
  { id: 'water-slice', label: '拖动水位切片，观察 2D / 3D 同步高亮', done: isDone('water-slice') },
  { id: 'features-explore', label: '开启「部位标注」，找到山顶、鞍部、山脊与山谷', done: isDone('features-explore') },
  { id: 'profile-draw', label: '绘制或加载一条剖面线，验证陡缓判读', done: isDone('profile-draw') },
  { id: 'challenge-passed', label: '完成 2 道选址挑战', done: isDone('challenge-passed') },
])

const doneCount = computed(() => checklist.value.filter((item) => item.done).length)

/* ================= 其他交互 ================= */

function toggleFeatures(): void {
  showFeatures.value = !showFeatures.value
  if (showFeatures.value) markStep('features-explore')
}

function resetView(): void {
  terrainRef.value?.resetView()
}

const modeInfo = computed(() => MODES.find((item) => item.id === mode.value) ?? MODES[0])

onMounted(() => {
  markVisited(LAB_ID)
})

onBeforeUnmount(() => {
  stopFill()
})
</script>

<template>
  <div class="lab-page lab2">
    <!-- 顶部：水位切片 / 模式切换 / 先猜后揭晓 -->
    <section class="lab2__bar glass">
      <div class="bar-block bar-block--water">
        <span class="bar-block__title">水位切片</span>
        <input
          class="slider"
          type="range"
          min="0"
          :max="WATER_LEVEL_MAX"
          step="1"
          :value="waterLevel"
          aria-label="水位切片"
          @input="onWaterInput"
        />
        <span class="bar-block__read">当前切片水位：<b>{{ waterLabel }}</b></span>
        <div class="quick">
          <button
            v-for="level in WATER_QUICK"
            :key="level"
            type="button"
            class="chip"
            :class="{ 'is-active': Math.round(waterLevel) === level }"
            @click="setWater(level)"
          >
            {{ level }}m
          </button>
        </div>
        <button type="button" class="btn" :class="{ 'is-on': playing }" @click="togglePlay">
          <svg viewBox="0 0 14 14" aria-hidden="true">
            <path v-if="playing" d="M4.5 2.6v8.8M9.5 2.6v8.8" />
            <path v-else d="M4 2.4v9.2l7.4-4.6z" />
          </svg>
          <span>{{ playing ? '暂停注水' : '注水演示' }}</span>
        </button>
      </div>

      <div class="bar-sep" aria-hidden="true"></div>

      <div class="bar-block">
        <div class="seg" role="tablist" aria-label="交互模式">
          <button
            v-for="item in MODES"
            :key="item.id"
            type="button"
            role="tab"
            class="seg__item"
            :class="{ 'is-active': mode === item.id }"
            :aria-selected="mode === item.id"
            @click="mode = item.id"
          >
            {{ item.label }}
          </button>
        </div>
      </div>

      <div class="bar-sep" aria-hidden="true"></div>

      <div class="bar-block">
        <label class="switch">
          <input v-model="guessMode" type="checkbox" />
          <span class="switch__track"><span class="switch__thumb"></span></span>
          <span class="switch__text">课堂先猜后揭晓</span>
        </label>
        <div v-if="guessMode" class="row__actions">
          <button type="button" class="link" @click="revealAll">一键揭晓</button>
          <button type="button" class="link" @click="hideAll">全部遮住</button>
        </div>
      </div>
    </section>

    <!-- 中部：2D 等高线图 + 3D 山体 -->
    <section class="lab2__stage">
      <div class="viewport glass">
        <header class="viewport__head">
          <span class="viewport__title">2D 等高线图</span>
          <span class="viewport__meta">2000 m × 2000 m · 等高距 25 m</span>
        </header>
        <div class="viewport__body">
          <Contour2DCanvas
            :water-level="waterLevel"
            :show-features="showFeatures"
            :mode="mode"
            :profile-line="profileLine"
            :marks="marks"
            :hidden-features="hiddenFeatures"
            @cursor="cursor = $event"
            @profile="onProfileDrawn"
            @pick="onPick"
          />
        </div>
      </div>

      <div class="viewport glass">
        <header class="viewport__head">
          <span class="viewport__title">3D 山体</span>
          <span class="viewport__meta">与 2D 同源高程 · 垂直夸大 1.55 倍</span>
          <div class="viewport__tools">
            <button type="button" class="micro" @click="resetView">复位 3D 视角</button>
            <button
              type="button"
              class="micro"
              :class="{ 'is-on': showFeatures }"
              :aria-pressed="showFeatures"
              @click="toggleFeatures"
            >
              部位标注
            </button>
          </div>
        </header>
        <div class="viewport__body">
          <Terrain3DCanvas
            ref="terrainRef"
            :water-level="waterLevel"
            :probe="cursor"
            :profile-line="profileLine"
            :marks="marks"
            :show-features="showFeatures"
            :alert-valley="alertValley"
          />
        </div>
      </div>
    </section>

    <!-- 底部：随模式切换的折叠信息区 -->
    <section class="lab2__info glass" :class="{ 'is-collapsed': infoCollapsed }">
      <header class="info__head">
        <span class="info__title">{{ modeInfo.title }}</span>
        <span class="info__sub">{{ modeInfo.hint }}</span>
        <span class="info__progress">验证 {{ doneCount }} / {{ checklist.length }}</span>
        <button type="button" class="link" @click="infoCollapsed = !infoCollapsed">
          {{ infoCollapsed ? '展开信息区' : '收起' }}
        </button>
      </header>

      <div v-if="!infoCollapsed" class="info__body">
        <!-- 自由探索 -->
        <div v-if="mode === 'explore'" class="info__grid info__grid--explore">
          <section class="panel">
            <h2 class="panel__title">光标读数</h2>
            <div v-if="cursorReadout" class="stats">
              <div class="stat">
                <span class="stat__k">海拔</span>
                <span class="stat__v stat__v--gold">{{ Math.round(cursorReadout.elevation) }} m</span>
              </div>
              <div class="stat">
                <span class="stat__k">坡度</span>
                <span class="stat__v">{{ cursorReadout.degrees.toFixed(1) }}°</span>
              </div>
              <div class="stat">
                <span class="stat__k">升高 / 水平距离</span>
                <span class="stat__v">{{ cursorReadout.percent.toFixed(0) }}%</span>
              </div>
              <div class="stat">
                <span class="stat__k">坡度等级</span>
                <span class="stat__v" :class="`is-${cursorReadout.kind}`">
                  {{ slopeClassLabel(cursorReadout.kind) }}
                </span>
              </div>
            </div>
            <p v-else class="hint">把鼠标移到等高线图上，查看海拔与坡度读数。</p>
            <p v-if="nearFeature" class="near">
              附近部位：
              <button v-if="isMasked(nearFeature.id)" type="button" class="mask mask--sm" @click="reveal(nearFeature.id)">
                揭晓
              </button>
              <b v-else>{{ nearFeature.name }}</b>
              <span>{{ nearFeature.rule }}</span>
            </p>
          </section>

          <section class="panel">
            <h2 class="panel__title">判读法则</h2>
            <div class="rules">
              <div v-for="rule in RULES" :key="rule.key" class="rule">
                <b>{{ rule.key }}</b>
                <span>{{ rule.text }}</span>
              </div>
            </div>
          </section>

          <section class="panel">
            <h2 class="panel__title">地形部位</h2>
            <ul class="features">
              <li v-for="feature in TERRAIN_FEATURES" :key="feature.id">
                <button
                  v-if="isMasked(feature.id)"
                  type="button"
                  class="mask mask--sm"
                  @click="reveal(feature.id)"
                >
                  揭晓
                </button>
                <span v-else class="features__name">{{ feature.name }}</span>
                <span class="features__h">{{ Math.round(feature.elevation) }} m</span>
              </li>
            </ul>
          </section>
        </div>

        <!-- 画剖面线 -->
        <div v-else-if="mode === 'profile'" class="info__grid info__grid--profile">
          <section class="panel panel--chart">
            <ProfileChart
              v-if="profile"
              :profile="profile"
              :water-level="waterLevel"
              :split="split"
              :steep-label="steepLabel"
              :gentle-label="gentleLabel"
            />
            <p v-else class="hint hint--center">
              在 2D 等高线图上按住鼠标拖动画出 A → B 剖面线，或点击右侧的预设线。
            </p>
          </section>

          <section class="panel">
            <h2 class="panel__title">剖面线与读数</h2>
            <div class="quick">
              <button
                v-for="preset in PRESET_PROFILES"
                :key="preset.id"
                type="button"
                class="chip"
                :class="{ 'is-active': profileLine?.presetId === preset.id }"
                @click="loadPreset(preset)"
              >
                {{ preset.name }}
              </button>
            </div>
            <div v-if="profile" class="stats stats--profile">
              <div class="stat">
                <span class="stat__k">起点 A 海拔</span>
                <span class="stat__v">{{ Math.round(profile.startElevation) }} m</span>
              </div>
              <div class="stat">
                <span class="stat__k">终点 B 海拔</span>
                <span class="stat__v">{{ Math.round(profile.endElevation) }} m</span>
              </div>
              <div class="stat">
                <span class="stat__k">最高点海拔</span>
                <span class="stat__v stat__v--gold">{{ Math.round(profile.maxElevation) }} m</span>
              </div>
              <div class="stat">
                <span class="stat__k">最高点距 A</span>
                <span class="stat__v">{{ Math.round(profile.maxPoint.distance) }} m</span>
              </div>
              <div class="stat">
                <span class="stat__k">全线平均坡度</span>
                <span class="stat__v">{{ profile.avgSlopeDeg.toFixed(1) }}°</span>
              </div>
              <div class="stat">
                <span class="stat__k">最大坡度</span>
                <button
                  v-if="isMasked('profile:max')"
                  type="button"
                  class="mask mask--sm"
                  @click="reveal('profile:max')"
                >
                  点击揭晓
                </button>
                <span v-else class="stat__v">{{ profile.maxSlopeDeg.toFixed(1) }}°</span>
              </div>
            </div>
            <p v-if="split && slopeRatio !== null" class="compare">
              <template v-if="isSteepPreset">
                陡坡段平均坡度是缓坡段的 <b>{{ slopeRatio.toFixed(1) }}</b> 倍
              </template>
              <template v-else>
                前半段平均 <b>{{ split.before.avgSlopeDeg.toFixed(1) }}°</b>，后半段平均
                <b>{{ split.after.avgSlopeDeg.toFixed(1) }}°</b>
              </template>
            </p>
            <p v-else-if="profile" class="hint">这条线的最高点靠近端点，不再分前后两段比较。</p>
            <p v-else class="hint">剖面线长度不足 60 m 时不会生成。</p>
          </section>
        </div>

        <!-- 选址挑战 -->
        <div v-else class="info__grid info__grid--challenge">
          <section class="panel">
            <div class="qtabs">
              <button
                v-for="(challenge, index) in CHALLENGES"
                :key="challenge.id"
                type="button"
                class="qtab"
                :class="{ 'is-active': challengeIndex === index, 'is-passed': isChallengePassed(challenge.id) }"
                @click="challengeIndex = index"
              >
                <span class="qtab__index">第 {{ challenge.index }} 题</span>
                <span class="qtab__title">{{ challenge.title }}</span>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.4 8.6l3 3 6.2-6.6" /></svg>
              </button>
            </div>
            <p class="quiz__q">{{ currentChallenge.brief }}</p>
            <p class="hint">{{ currentChallenge.hint }}</p>
          </section>

          <section class="panel">
            <h2 class="panel__title">验证反馈</h2>
            <template v-if="currentResult">
              <p class="verdict" :class="`is-${currentResult.verdict}`">{{ currentResult.title }}</p>
              <p class="verdict__reason">{{ currentResult.reason }}</p>
              <p class="verdict__meta">
                海拔 {{ Math.round(currentResult.elevation) }} m · 坡度 {{ currentResult.slopeDeg.toFixed(1) }}°
              </p>
              <button type="button" class="btn btn--gold" @click="floodDemo">{{ currentChallenge.demoLabel }}</button>
            </template>
            <p v-else class="hint">在 2D 等高线图上点击落点，这里会给出判读依据；3D 山体同步立起柱标。</p>
          </section>
        </div>

        <!-- 动手验证清单（三种模式常驻） -->
        <aside class="info__check">
          <h2 class="panel__title">动手验证清单</h2>
          <ul class="checklist">
            <li v-for="item in checklist" :key="item.id" :class="{ 'is-done': item.done }">
              <span class="check">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.4 8.6l3 3 6.2-6.6" /></svg>
              </span>
              <span class="checklist__label">{{ item.label }}</span>
            </li>
          </ul>
        </aside>
      </div>
    </section>
  </div>
</template>

<style scoped>
.lab2 {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 16px 32px;
}

/* ---------- 顶部控制栏 ---------- */
.lab2__bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px var(--space-4);
}

.bar-block {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.bar-block--water {
  flex: 1 1 auto;
  min-width: 0;
}

.bar-block__title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text);
  white-space: nowrap;
}

.bar-block__read {
  font-size: var(--text-sm);
  color: var(--color-text-soft);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.bar-block__read b {
  display: inline-block;
  min-width: 5.4em;
  color: var(--color-gold);
  font-weight: 600;
}

.bar-sep {
  flex: none;
  width: 1px;
  align-self: stretch;
  background: var(--divider-soft);
}

.row__actions {
  display: inline-flex;
  gap: var(--space-2);
  padding-right: 2px;
}

/* ---------- 滑杆：可弹性收缩，保证 400m 等快捷胶囊不换行 ---------- */
.slider {
  flex: 1 1 120px;
  min-width: 90px;
  height: 18px;
  margin: 0;
  background: transparent;
  accent-color: var(--color-cyan);
  cursor: pointer;
}

/* ---------- 胶囊 / 分段按钮 / 按钮 ---------- */
.quick {
  display: flex;
  flex-wrap: nowrap;
  gap: 5px;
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
  padding: 4px 12px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--color-muted);
  font-size: var(--text-sm);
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

.btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border: 1px solid rgba(95, 227, 255, 0.3);
  border-radius: var(--radius-pill);
  background: rgba(95, 227, 255, 0.1);
  color: var(--color-cyan);
  font-size: var(--text-xs);
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.btn:hover {
  background: rgba(95, 227, 255, 0.2);
}

.btn.is-on {
  background: rgba(95, 227, 255, 0.26);
  border-color: rgba(95, 227, 255, 0.55);
}

.btn--gold {
  align-self: flex-start;
  margin-top: 6px;
  border-color: rgba(255, 207, 90, 0.45);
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

.link {
  padding: 0;
  border: none;
  background: transparent;
  color: var(--color-cyan);
  font-size: var(--text-xs);
  white-space: nowrap;
  cursor: pointer;
}

.link:hover {
  text-decoration: underline;
}

/* ---------- 开关 ---------- */
.switch {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  color: var(--color-text-soft);
  white-space: nowrap;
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
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: var(--surface-soft);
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
  border-color: rgba(95, 227, 255, 0.42);
  background: rgba(95, 227, 255, 0.14);
}

.switch input:checked + .switch__track .switch__thumb {
  transform: translateX(16px);
  background: var(--color-cyan);
}

.switch input:focus-visible + .switch__track {
  outline: 2px solid var(--color-cyan-line);
  outline-offset: 3px;
}

/* ---------- 双视口 ---------- */
.lab2__stage {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: 46fr 54fr;
  gap: 10px;
}

.viewport {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  padding: 8px;
}

.viewport__head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 2px 6px;
}

.viewport__title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text);
  white-space: nowrap;
}

.viewport__meta {
  font-size: var(--text-xs);
  color: var(--color-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.viewport__tools {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  padding: 2px;
  border-radius: var(--radius-pill);
  background: var(--surface-soft);
}

.viewport__body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
}

.micro {
  padding: 3px 11px;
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

/* ---------- 底部信息区 ---------- */
.lab2__info {
  flex: none;
  display: flex;
  flex-direction: column;
  height: 238px;
  padding: 8px var(--space-4) 10px;
  overflow-y: auto;
}

.lab2__info.is-collapsed {
  height: auto;
}

.info__head {
  flex: none;
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--divider-soft);
}

.info__title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text);
  white-space: nowrap;
}

.info__sub {
  flex: 1 1 auto;
  min-width: 0;
  font-size: var(--text-xs);
  color: var(--color-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.info__progress {
  font-size: var(--text-xs);
  color: var(--color-gold);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.info__body {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 250px;
  gap: var(--space-3);
  padding-top: 8px;
}

.info__grid {
  display: grid;
  gap: var(--space-3);
  min-width: 0;
  min-height: 0;
}

.info__grid--explore {
  grid-template-columns: 232px minmax(0, 1fr) 268px;
}

.info__grid--profile {
  grid-template-columns: minmax(0, 1fr) 330px;
}

.info__grid--challenge {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
}

.info__check {
  min-width: 0;
  padding-left: var(--space-4);
  border-left: 1px solid var(--divider-soft);
}

/* 信息区内部不再套硬框：统一用无边框亮度阶梯面分层 */
.panel {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  min-height: 0;
  padding: 7px 10px;
  border-radius: 12px;
  background: var(--surface-soft);
}

.panel--chart {
  overflow: hidden;
  padding: 6px 8px 2px;
}

.panel__title {
  flex: none;
  font-size: var(--text-xs);
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--color-muted);
}

.hint {
  font-size: var(--text-xs);
  color: var(--color-muted);
  line-height: 1.6;
}

.hint--center {
  margin: auto;
  text-align: center;
}

/* ---------- 读数 ---------- */
.stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px var(--space-3);
}

.stats--profile {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.stat__k {
  font-size: 11px;
  line-height: 1.3;
  color: var(--color-muted);
  white-space: nowrap;
}

.stat__v {
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;
  color: var(--color-text);
  white-space: nowrap;
}

.stat__v--gold {
  color: var(--color-gold);
}

.stat__v.is-steep {
  color: #ff8f86;
}

.stat__v.is-gentle {
  color: var(--color-cyan);
}

.near {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px;
  font-size: var(--text-xs);
  color: var(--color-text-soft);
  line-height: 1.6;
}

.near b {
  color: var(--color-gold);
  font-weight: 600;
}

.near span {
  flex-basis: 100%;
  color: var(--color-muted);
}

/* ---------- 法则卡片 ---------- */
.rules {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.rule {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--surface-hover);
}

.rule b {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-cyan);
  letter-spacing: 0.04em;
}

.rule span {
  font-size: var(--text-xs);
  color: var(--color-text-soft);
  line-height: 1.6;
}

/* ---------- 部位列表 ---------- */
.features {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.features li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
  font-size: var(--text-xs);
  line-height: 20px;
}

.features__name {
  color: var(--color-text-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.features__h {
  color: var(--color-gold);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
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
  line-height: 16px;
}

.mask:hover {
  background: rgba(255, 207, 90, 0.22);
}

/* ---------- 剖面对比 ---------- */
.compare {
  padding: 5px 10px;
  border: 1px solid rgba(255, 207, 90, 0.4);
  border-radius: var(--radius-sm);
  background: var(--color-gold-soft);
  font-size: var(--text-xs);
  line-height: 1.6;
  color: var(--color-text-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.compare b {
  color: var(--color-gold);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

/* ---------- 选址挑战 ---------- */
.qtabs {
  display: flex;
  gap: 6px;
}

.qtab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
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

.qtab:hover {
  background: var(--surface-hover);
  color: var(--color-text);
}

.qtab.is-active {
  background: rgba(95, 227, 255, 0.16);
  color: var(--color-cyan);
}

.qtab__index {
  letter-spacing: 0.06em;
}

.qtab__title {
  font-weight: 600;
}

.qtab svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: transparent;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.qtab.is-passed svg {
  stroke: var(--color-cyan);
}

.quiz__q {
  font-size: var(--text-sm);
  color: var(--color-text);
  line-height: 1.7;
}

.verdict {
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.6;
}

.verdict.is-safe {
  color: var(--color-cyan);
}

.verdict.is-caution {
  color: var(--color-gold);
}

.verdict.is-danger {
  color: #ff8f86;
}

.verdict__reason {
  font-size: var(--text-xs);
  color: var(--color-text-soft);
  line-height: 1.7;
}

.verdict__meta {
  font-size: 11px;
  color: var(--color-muted);
  font-variant-numeric: tabular-nums;
}

/* ---------- 验证清单 ---------- */
.checklist {
  display: flex;
  flex-direction: column;
  gap: 6px;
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
  line-height: 1.55;
}

.checklist li.is-done {
  color: var(--color-text-soft);
}

.check {
  flex: none;
  width: 15px;
  height: 15px;
  margin-top: 1px;
  border: 1px solid var(--color-line-strong);
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.check svg {
  width: 10px;
  height: 10px;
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

/* ---------- 窄屏兜底：上下堆叠并允许页面滚动 ---------- */
@media (max-width: 1100px) {
  .lab2 {
    position: relative;
    inset: auto;
    height: 100%;
    overflow-y: auto;
  }

  .lab2__bar {
    flex-wrap: wrap;
  }

  .bar-sep {
    display: none;
  }

  .lab2__stage {
    flex: none;
    grid-template-columns: 1fr;
    grid-auto-rows: minmax(380px, 52vh);
  }

  .lab2__info {
    height: auto;
  }

  .info__body {
    grid-template-columns: 1fr;
  }

  .info__grid--explore,
  .info__grid--profile,
  .info__grid--challenge {
    grid-template-columns: 1fr;
  }

  .info__check {
    padding-left: 0;
    border-left: none;
    border-top: 1px solid var(--color-line-soft);
    padding-top: 8px;
  }

  .panel--chart {
    height: 170px;
  }
}
</style>
