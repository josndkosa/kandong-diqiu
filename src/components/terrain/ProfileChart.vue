<script setup lang="ts">
/**
 * 实验室 2 · 2D 海拔剖面图
 *
 * 数据来自 useTerrain 的 sampleProfile（与 2D 等高线、3D 山体同源）。
 * 画出起点 A → 终点 B 的海拔曲线，标出最高点；传入 split 时在最高点处把曲线分成
 * “陡坡段 / 缓坡段”两色，直观验证“同一座山两坡陡缓不同”；水位切片开启时叠加水位线。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { ProfileSplit, TerrainProfile } from '@/composables/useTerrain'

const props = defineProps<{
  profile: TerrainProfile
  /** 水位切片（米）；0 表示未注水 */
  waterLevel: number
  /** 最高点处的分段（陡坡段 / 缓坡段） */
  split: ProfileSplit | null
  steepLabel: string
  gentleLabel: string
}>()

const hostRef = ref<HTMLDivElement | null>(null)
const svgRef = ref<SVGSVGElement | null>(null)
const width = ref(640)
const height = ref(150)

const M = { left: 44, right: 14, top: 36, bottom: 22 }

const domain = computed(() => {
  const lo = Math.floor((props.profile.minElevation - 12) / 50) * 50
  const hi = Math.ceil((props.profile.maxElevation + 12) / 50) * 50
  return { lo, hi, length: Math.max(1, props.profile.length) }
})

const plotW = computed(() => Math.max(40, width.value - M.left - M.right))
const plotH = computed(() => Math.max(40, height.value - M.top - M.bottom))

function sx(distance: number): number {
  return M.left + (distance / domain.value.length) * plotW.value
}

function sy(elevation: number): number {
  return M.top + (1 - (elevation - domain.value.lo) / (domain.value.hi - domain.value.lo)) * plotH.value
}

function linePath(from: number, to: number): string {
  const samples = props.profile.samples
  if (samples.length === 0) return ''
  const first = Math.max(0, from)
  const last = Math.min(samples.length - 1, to)
  let d = ''
  for (let i = first; i <= last; i++) {
    d += `${i === first ? 'M' : 'L'}${sx(samples[i].distance).toFixed(1)},${sy(samples[i].elevation).toFixed(1)}`
  }
  return d
}

const wholePath = computed(() => linePath(0, props.profile.samples.length - 1))
const areaPath = computed(
  () =>
    `${wholePath.value}L${sx(domain.value.length).toFixed(1)},${sy(domain.value.lo).toFixed(1)}L${sx(0).toFixed(1)},${sy(domain.value.lo).toFixed(1)}Z`,
)

/** 最高点在 samples 中的下标 */
const peakIndex = computed(() => {
  const samples = props.profile.samples
  if (samples.length === 0) return 0
  let best = 0
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].elevation > samples[best].elevation) best = i
  }
  return best
})

/** 0..peakIndex 与 peakIndex..end 两段的平均坡度（度） */
const segmentSlopes = computed(() => {
  const samples = props.profile.samples
  if (samples.length === 0) return { before: 0, after: 0 }
  const index = peakIndex.value
  let beforeSum = 0
  for (let i = 0; i <= index; i++) beforeSum += samples[i].slopeDeg
  let afterSum = 0
  for (let i = index; i < samples.length; i++) afterSum += samples[i].slopeDeg
  return {
    before: beforeSum / (index + 1),
    after: afterSum / (samples.length - index),
  }
})

/** 起点一侧是否更陡：更陡的一侧用红色，更缓的一侧用青色（反向手绘也不会颠倒） */
const beforeIsSteeper = computed(() => segmentSlopes.value.before >= segmentSlopes.value.after)

const steepPath = computed(() => (props.split ? linePath(0, peakIndex.value) : ''))
const gentlePath = computed(() =>
  props.split ? linePath(peakIndex.value, props.profile.samples.length - 1) : '',
)

const yTicks = computed(() => {
  const ticks: Array<{ h: number; major: boolean }> = []
  for (let h = domain.value.lo; h <= domain.value.hi + 0.5; h += 50) {
    ticks.push({ h, major: h % 100 === 0 })
  }
  return ticks
})

const xStep = computed(() => (props.profile.length > 1400 ? 250 : 200))
const xTicks = computed(() => {
  const ticks: number[] = []
  for (let d = 0; d <= domain.value.length + 0.5; d += xStep.value) ticks.push(d)
  return ticks
})

const peak = computed(() => props.profile.samples[peakIndex.value])

const waterY = computed(() => {
  if (props.waterLevel <= 0) return null
  const { lo, hi } = domain.value
  if (props.waterLevel < lo || props.waterLevel > hi) return null
  return sy(props.waterLevel)
})

/** 分段均值文字距图幅左右边界的安全留白（像素），防止越界裁切 */
const TEXT_PAD = 44

function clampTextX(x: number): number {
  return Math.min(width.value - M.right - TEXT_PAD, Math.max(M.left + TEXT_PAD, x))
}

const steepTextX = computed(() => clampTextX(sx((peak.value?.distance ?? 0) / 2)))
const gentleTextX = computed(() =>
  clampTextX(sx(((peak.value?.distance ?? 0) + domain.value.length) / 2)),
)

/* ---- 悬停读数 ---- */
const hoverIndex = ref<number | null>(null)

function onPointerMove(event: PointerEvent): void {
  const svg = svgRef.value
  if (!svg) return
  const rect = svg.getBoundingClientRect()
  const x = event.clientX - rect.left
  const ratio = Math.min(1, Math.max(0, (x - M.left) / plotW.value))
  const samples = props.profile.samples
  hoverIndex.value = Math.round(ratio * (samples.length - 1))
}

function onPointerLeave(): void {
  hoverIndex.value = null
}

const hover = computed(() => {
  if (hoverIndex.value === null) return null
  const sample = props.profile.samples[hoverIndex.value]
  if (!sample) return null
  return {
    x: sx(sample.distance),
    y: sy(sample.elevation),
    text: `${Math.round(sample.distance)} m · 海拔 ${Math.round(sample.elevation)} m · 坡度 ${sample.slopeDeg.toFixed(1)}°`,
    flip: sx(sample.distance) > width.value - 190,
  }
})

let observer: ResizeObserver | null = null

function measure(): void {
  const host = hostRef.value
  if (!host) return
  const w = host.clientWidth
  const h = host.clientHeight
  if (w > 0) width.value = w
  if (h > 0) height.value = h
}

onMounted(() => {
  measure()
  observer = new ResizeObserver(() => measure())
  if (hostRef.value) observer.observe(hostRef.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
})
</script>

<template>
  <div ref="hostRef" class="pchart">
    <svg
      ref="svgRef"
      class="pchart__svg"
      :width="width"
      :height="height"
      :viewBox="`0 0 ${width} ${height}`"
      role="img"
      aria-label="海拔剖面图"
      @pointermove="onPointerMove"
      @pointerleave="onPointerLeave"
      @pointercancel="onPointerLeave"
    >
      <defs>
        <linearGradient id="pchart-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#5fe3ff" stop-opacity="0.34" />
          <stop offset="1" stop-color="#5fe3ff" stop-opacity="0.03" />
        </linearGradient>
      </defs>

      <!-- 网格与刻度 -->
      <g v-for="tick in yTicks" :key="`y${tick.h}`">
        <line
          :x1="M.left"
          :x2="width - M.right"
          :y1="sy(tick.h)"
          :y2="sy(tick.h)"
          :class="tick.major ? 'pchart__grid' : 'pchart__grid pchart__grid--minor'"
        />
        <text v-if="tick.major" :x="M.left - 6" :y="sy(tick.h) + 3.5" class="pchart__tick pchart__tick--y">
          {{ tick.h }}
        </text>
      </g>
      <g v-for="d in xTicks" :key="`x${d}`">
        <line :x1="sx(d)" :x2="sx(d)" :y1="height - M.bottom" :y2="height - M.bottom + 4" class="pchart__axis" />
        <text :x="sx(d)" :y="height - 6" class="pchart__tick">{{ d }}</text>
      </g>
      <line :x1="M.left" :x2="width - M.right" :y1="height - M.bottom" :y2="height - M.bottom" class="pchart__axis" />

      <!-- 曲线与填充 -->
      <path :d="areaPath" fill="url(#pchart-fill)" />
      <path :d="wholePath" class="pchart__line" />
      <template v-if="split && peak">
        <path
          :d="steepPath"
          class="pchart__line"
          :class="beforeIsSteeper ? 'pchart__line--steep' : 'pchart__line--gentle'"
        />
        <path
          :d="gentlePath"
          class="pchart__line"
          :class="beforeIsSteeper ? 'pchart__line--gentle' : 'pchart__line--steep'"
        />
        <line :x1="sx(peak.distance)" :x2="sx(peak.distance)" :y1="M.top" :y2="height - M.bottom" class="pchart__split" />
        <text
          :x="steepTextX"
          :y="13"
          class="pchart__seg"
          :class="beforeIsSteeper ? 'pchart__seg--steep' : 'pchart__seg--gentle'"
        >{{ steepLabel }}</text>
        <text
          :x="gentleTextX"
          :y="13"
          class="pchart__seg"
          :class="beforeIsSteeper ? 'pchart__seg--gentle' : 'pchart__seg--steep'"
        >{{ gentleLabel }}</text>
      </template>

      <!-- 水位线 -->
      <template v-if="waterY !== null">
        <line :x1="M.left" :x2="width - M.right" :y1="waterY" :y2="waterY" class="pchart__water" />
        <text :x="width - M.right - 2" :y="waterY - 4" class="pchart__water-text">水位 {{ Math.round(waterLevel) }} m</text>
      </template>

      <!-- 最高点与端点 -->
      <template v-if="peak">
        <circle :cx="sx(peak.distance)" :cy="sy(peak.elevation)" r="3.6" class="pchart__peak" />
        <text
          :x="Math.min(width - M.right - 34, Math.max(M.left + 34, sx(peak.distance)))"
          :y="Math.max(26, sy(peak.elevation) - 10)"
          class="pchart__peak-text"
        >
          最高 {{ Math.round(peak.elevation) }} m
        </text>
      </template>
      <text :x="M.left + 2" :y="height - M.bottom - 5" class="pchart__end">A</text>
      <text :x="width - M.right - 2" :y="height - M.bottom - 5" class="pchart__end pchart__end--b">B</text>

      <!-- 悬停读数 -->
      <template v-if="hover">
        <line :x1="hover.x" :x2="hover.x" :y1="M.top" :y2="height - M.bottom" class="pchart__hover-line" />
        <circle :cx="hover.x" :cy="hover.y" r="3.2" class="pchart__hover-dot" />
        <text :x="hover.flip ? hover.x - 8 : hover.x + 8" :y="M.top + 12" :text-anchor="hover.flip ? 'end' : 'start'" class="pchart__hover-text">
          {{ hover.text }}
        </text>
      </template>
    </svg>
  </div>
</template>

<style scoped>
.pchart {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 120px;
}

.pchart__svg {
  display: block;
  overflow: visible;
}

.pchart__grid {
  stroke: var(--color-line-soft);
  stroke-width: 1;
}

.pchart__grid--minor {
  stroke: rgba(150, 195, 255, 0.06);
}

.pchart__axis {
  stroke: var(--color-line);
  stroke-width: 1;
}

.pchart__tick {
  font-size: 10px;
  fill: var(--color-muted);
  text-anchor: middle;
  font-variant-numeric: tabular-nums;
}

.pchart__tick--y {
  text-anchor: end;
}

.pchart__tick--unit {
  text-anchor: end;
  fill: rgba(142, 164, 200, 0.7);
}

.pchart__line {
  fill: none;
  stroke: var(--color-cyan);
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.pchart__line--steep {
  stroke: var(--color-red);
}

.pchart__line--gentle {
  stroke: var(--color-cyan);
}

.pchart__split {
  stroke: rgba(255, 207, 90, 0.55);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.pchart__seg {
  font-size: 11px;
  text-anchor: middle;
  font-variant-numeric: tabular-nums;
}

.pchart__seg--steep {
  fill: #ff8f86;
}

.pchart__seg--gentle {
  fill: var(--color-cyan);
}

.pchart__water {
  stroke: var(--color-cyan);
  stroke-width: 1.4;
  stroke-dasharray: 6 4;
  opacity: 0.9;
}

.pchart__water-text {
  font-size: 10px;
  fill: var(--color-cyan);
  text-anchor: end;
}

.pchart__peak {
  fill: var(--color-gold);
}

.pchart__peak-text {
  font-size: 11px;
  fill: var(--color-gold);
  text-anchor: middle;
  font-variant-numeric: tabular-nums;
}

.pchart__end {
  font-size: 11px;
  font-weight: 600;
  fill: var(--color-gold);
  text-anchor: start;
}

.pchart__end--b {
  text-anchor: end;
}

.pchart__hover-line {
  stroke: rgba(233, 241, 255, 0.45);
  stroke-width: 1;
}

.pchart__hover-dot {
  fill: #e9f1ff;
}

.pchart__hover-text {
  font-size: 11px;
  fill: var(--color-text);
  font-variant-numeric: tabular-nums;
}
</style>
