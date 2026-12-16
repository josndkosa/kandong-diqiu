<script setup lang="ts">
/**
 * 三圈环流垂直剖面（90°S — 90°N）
 *
 * 纯 SVG、宽自适应、高约 145px 的紧凑小窗：
 * - 6 个闭合环流圈（低纬哈德来 / 中纬费雷尔 / 高纬极地，南北半球各 3 个）
 * - 7 条气压带的上升 / 下沉气流箭头（随 shiftDeg 南北平移）
 * - 近地面风带简名、纬度标尺与底部柔和地表弧线
 * - 35°N 地中海固定参照虚线：副热带高压带与盛行西风带随季节交替滑过它
 * 所有文字都在设计阶段按行距排开，零重叠、零裁切。
 */
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    /** 气压带风带南北移动角度（-7.5..+7.5，正值北移） */
    shiftDeg?: number
    /** 季节标签，例如“北半球夏季” */
    seasonLabel?: string
    /** 课堂先猜后揭晓：隐藏气压带 / 风带名称（保留环流结构与箭头） */
    hideAnswer?: boolean
  }>(),
  {
    shiftDeg: 0,
    seasonLabel: '',
    hideAnswer: false,
  },
)

const VIEW_W = 760
const VIEW_H = 150
const L = 50
const R = 710
/** 环流圈的上下边 */
const LOOP_TOP = 56
const LOOP_BOTTOM = 100
/** 地表弧线的基准高度 */
const SURFACE_Y = 106

const shift = computed(() => Math.min(7.5, Math.max(-7.5, props.shiftDeg)))

/** 纬度 → 横坐标（-90°S 在左，+90°N 在右） */
function xOf(lat: number): number {
  const t = (Math.min(90, Math.max(-90, lat)) + 90) / 180
  return L + t * (R - L)
}

interface Cell {
  key: string
  xa: number
  xb: number
  /** 环流圈顶部气流方向：+1 向东（向右），-1 向西（向左） */
  topDir: 1 | -1
}

/**
 * 6 个闭合环流圈。顶部气流方向决定整圈旋转方向：
 * 低纬环流在高空向极地流、中纬环流在高空向赤道流、高纬环流在高空向极地流。
 */
const cells = computed<Cell[]>(() => {
  const s = shift.value
  const list: Array<{ key: string; latA: number; latB: number; topDir: 1 | -1 }> = [
    { key: 'nh-hadley', latA: 0 + s, latB: 30 + s, topDir: 1 },
    { key: 'nh-ferrel', latA: 30 + s, latB: 60 + s, topDir: -1 },
    { key: 'nh-polar', latA: 60 + s, latB: 90, topDir: 1 },
    { key: 'sh-hadley', latA: -30 + s, latB: 0 + s, topDir: -1 },
    { key: 'sh-ferrel', latA: -60 + s, latB: -30 + s, topDir: 1 },
    { key: 'sh-polar', latA: -90, latB: -60 + s, topDir: -1 },
  ]
  return list.map((item) => ({
    key: item.key,
    xa: xOf(item.latA),
    xb: xOf(item.latB),
    topDir: item.topDir,
  }))
})

interface HorizontalArrow {
  key: string
  x: number
  y: number
  dir: 1 | -1
}

/** 每个环流圈上下边各一枚小箭头，标明绕流方向 */
const horizontalArrows = computed<HorizontalArrow[]>(() => {
  const list: HorizontalArrow[] = []
  for (const cell of cells.value) {
    const mid = (cell.xa + cell.xb) / 2
    list.push({ key: `${cell.key}-top`, x: mid, y: LOOP_TOP, dir: cell.topDir })
    list.push({ key: `${cell.key}-bottom`, x: mid, y: LOOP_BOTTOM, dir: (cell.topDir * -1) as 1 | -1 })
  }
  return list
})

interface VerticalArrow {
  key: string
  x: number
  color: string
  /** 上升箭头顶点在上、下沉箭头顶点在下；这里给出线段两端与箭头多边形 */
  y1: number
  y2: number
  head: string
}

/** 7 条气压带上的上升 / 下沉气流箭头 */
const verticalArrows = computed<VerticalArrow[]>(() => {
  const s = shift.value
  const specs: Array<{ key: string; lat: number; rising: boolean; color: string }> = [
    { key: 'eq', lat: 0 + s, rising: true, color: '#ff9a8e' },
    { key: 'stn', lat: 30 + s, rising: false, color: '#ffcf5a' },
    { key: 'sts', lat: -30 + s, rising: false, color: '#ffcf5a' },
    { key: 'spn', lat: 60 + s, rising: true, color: '#8fe9ff' },
    { key: 'sps', lat: -60 + s, rising: true, color: '#8fe9ff' },
    { key: 'pn', lat: 90, rising: false, color: '#7fb6ff' },
    { key: 'ps', lat: -90, rising: false, color: '#7fb6ff' },
  ]
  return specs.map((spec) => {
    const x = xOf(spec.lat)
    if (spec.rising) {
      const yBottom = LOOP_BOTTOM - 1
      const yTop = LOOP_TOP + 2
      return {
        key: spec.key,
        x,
        color: spec.color,
        y1: yBottom,
        y2: yTop,
        head: `${x - 3.2},${yTop + 5.4} ${x + 3.2},${yTop + 5.4} ${x},${yTop - 1.2}`,
      }
    }
    const yTop = LOOP_TOP + 2
    const yBottom = LOOP_BOTTOM - 1
    return {
      key: spec.key,
      x,
      color: spec.color,
      y1: yTop,
      y2: yBottom,
      head: `${x - 3.2},${yBottom - 5.4} ${x + 3.2},${yBottom - 5.4} ${x},${yBottom + 1.2}`,
    }
  })
})

interface PressureLabel {
  key: string
  x: number
  y: number
  text: string
  tone: 'low' | 'high'
  anchor: 'start' | 'middle' | 'end'
}

/** 7 条气压带名称：低纬 / 极锋 / 极地，按两行错开避免水平重叠 */
const pressureLabels = computed<PressureLabel[]>(() => {
  const s = shift.value
  const list: Array<{
    key: string
    lat: number
    y: number
    text: string
    tone: 'low' | 'high'
    anchor: 'start' | 'middle' | 'end'
  }> = [
    { key: 'eq', lat: 0 + s, y: 17, text: '赤道低压 · 上升多雨', tone: 'low', anchor: 'middle' },
    { key: 'stn', lat: 30 + s, y: 31, text: '副热带高压 · 下沉少雨', tone: 'high', anchor: 'middle' },
    { key: 'sts', lat: -30 + s, y: 31, text: '副热带高压 · 下沉少雨', tone: 'high', anchor: 'middle' },
    { key: 'spn', lat: 60 + s, y: 17, text: '副极地低压 · 上升', tone: 'low', anchor: 'middle' },
    { key: 'sps', lat: -60 + s, y: 17, text: '副极地低压 · 上升', tone: 'low', anchor: 'middle' },
    { key: 'pn', lat: 90, y: 31, text: '极地高压 · 下沉', tone: 'high', anchor: 'end' },
    { key: 'ps', lat: -90, y: 31, text: '极地高压 · 下沉', tone: 'high', anchor: 'start' },
  ]
  return list.map((item) => ({
    key: item.key,
    x: item.anchor === 'end' ? R : item.anchor === 'start' ? L : xOf(item.lat),
    y: item.y,
    text: item.text,
    tone: item.tone,
    anchor: item.anchor,
  }))
})

interface WindLabel {
  key: string
  x: number
  text: string
}

/** 近地面风带简名：位于相邻两条气压带之间 */
const windLabels = computed<WindLabel[]>(() => {
  const s = shift.value
  // 中低纬风带位于两条平移气压带之间，随整体偏移完整平移；
  // 极地风带一端锚定在固定的 ±90° 极点，中心只移动一半
  const half = s / 2
  return [
    { key: 'nh-trade', lat: 15 + s, text: '东北信风' },
    { key: 'nh-west', lat: 45 + s, text: '盛行西风' },
    { key: 'nh-east', lat: 75 + half, text: '极地东风' },
    { key: 'sh-trade', lat: -15 + s, text: '东南信风' },
    { key: 'sh-west', lat: -45 + s, text: '盛行西风' },
    { key: 'sh-east', lat: -75 + half, text: '极地东风' },
  ].map((item) => ({ key: item.key, x: xOf(item.lat), text: item.text }))
})

const latTicks = [-90, -60, -30, 0, 30, 60, 90].map((lat) => ({
  key: lat,
  x: xOf(lat),
  label: lat > 0 ? `${lat}°N` : lat < 0 ? `${-lat}°S` : '0°',
}))

/** 35°N 地中海参照线（固定不随季节移动） */
const REF_LAT = 35
const refX = xOf(REF_LAT)
const refLabelX = refX + 6
</script>

<template>
  <svg
    class="tri"
    :viewBox="`0 0 ${VIEW_W} ${VIEW_H}`"
    preserveAspectRatio="xMidYMid meet"
    role="img"
    :aria-label="`三圈环流垂直剖面，${seasonLabel || '当前季节'}，气压带风带偏移 ${shift.toFixed(1)} 度`"
  >
    <title>三圈环流垂直剖面（90°S — 90°N）{{ seasonLabel ? ` · ${seasonLabel}` : '' }}</title>

    <!-- 季节标签 -->
    <text v-if="seasonLabel" class="tri__season" x="8" y="14">{{ seasonLabel }}</text>

    <!-- 闭合环流圈：圆角矩形 + 流动虚线，cw / ccw 表达旋转方向 -->
    <g class="tri__cells">
      <rect
        v-for="cell in cells"
        :key="cell.key"
        class="tri__loop"
        :class="cell.topDir === 1 ? 'tri__loop--cw' : 'tri__loop--ccw'"
        :x="cell.xa + 1"
        :y="LOOP_TOP"
        :width="Math.max(8, cell.xb - cell.xa - 2)"
        :height="LOOP_BOTTOM - LOOP_TOP"
        rx="13"
        ry="13"
      />
      <path
        v-for="arrow in horizontalArrows"
        :key="arrow.key"
        class="tri__flow-head"
        :d="`M ${arrow.x - 4 * arrow.dir} ${arrow.y - 2.8} L ${arrow.x + 4.6 * arrow.dir} ${arrow.y} L ${arrow.x - 4 * arrow.dir} ${arrow.y + 2.8} Z`"
      />
    </g>

    <!-- 气压带上升 / 下沉气流箭头 -->
    <g class="tri__updown">
      <template v-for="arrow in verticalArrows" :key="arrow.key">
        <line
          :x1="arrow.x"
          :y1="arrow.y1"
          :x2="arrow.x"
          :y2="arrow.y2"
          :stroke="arrow.color"
          stroke-width="1.5"
          stroke-linecap="round"
        />
        <polygon :points="arrow.head" :fill="arrow.color" />
      </template>
    </g>

    <!-- 35°N 地中海固定参照线 -->
    <g class="tri__ref">
      <line :x1="refX" y1="40" :x2="refX" :y2="134" />
      <text :x="refLabelX" y="47" text-anchor="start">35°N 地中海</text>
    </g>

    <!-- 气压带名称（先猜后揭晓时隐藏） -->
    <g v-if="!hideAnswer">
      <text
        v-for="label in pressureLabels"
        :key="label.key"
        class="tri__pressure"
        :class="label.tone === 'low' ? 'tri__pressure--low' : 'tri__pressure--high'"
        :x="label.x"
        :y="label.y"
        :text-anchor="label.anchor"
      >
        {{ label.text }}
      </text>
    </g>

    <!-- 近地面风带简名（先猜后揭晓时隐藏） -->
    <g v-if="!hideAnswer">
      <text
        v-for="label in windLabels"
        :key="label.key"
        class="tri__wind"
        :x="label.x"
        y="124"
        text-anchor="middle"
      >
        {{ label.text }}
      </text>
    </g>

    <!-- 地表弧线 -->
    <path class="tri__surface" :d="`M 24 ${SURFACE_Y} Q ${VIEW_W / 2} ${SURFACE_Y + 6} ${VIEW_W - 24} ${SURFACE_Y}`" />

    <!-- 纬度标尺 -->
    <g class="tri__ticks">
      <template v-for="tick in latTicks" :key="tick.key">
        <line :x1="tick.x" y1="132" :x2="tick.x" y2="136" />
        <text :x="tick.x" y="146" text-anchor="middle">{{ tick.label }}</text>
      </template>
    </g>
  </svg>
</template>

<style scoped>
.tri {
  display: block;
  width: 100%;
  height: 145px;
}

.tri text {
  font-family: var(--font-sans);
  font-size: 9.2px;
  letter-spacing: 0.02em;
}

.tri__season {
  fill: rgba(255, 207, 90, 0.82);
  font-size: 8.6px;
}

/* ---------- 环流圈 ---------- */
.tri__loop {
  fill: none;
  stroke: rgba(150, 200, 255, 0.42);
  stroke-width: 1.3;
  stroke-dasharray: 5 6;
}

.tri__loop--cw {
  animation: tri-flow-cw 1.9s linear infinite;
}

.tri__loop--ccw {
  animation: tri-flow-ccw 1.9s linear infinite;
}

.tri__flow-head {
  fill: rgba(185, 236, 255, 0.9);
}

/* ---------- 气压带气流箭头 ---------- */
.tri__updown line {
  opacity: 0.82;
}

/* ---------- 35°N 参照线 ---------- */
.tri__ref line {
  stroke: rgba(255, 207, 90, 0.72);
  stroke-width: 1.2;
  stroke-dasharray: 3.5 4;
}

.tri__ref text {
  fill: var(--color-gold);
  font-size: 8.6px;
  font-weight: 500;
}

/* ---------- 气压带 / 风带 / 纬度文字 ---------- */
.tri__pressure--low {
  fill: #a9ecff;
}

.tri__pressure--high {
  fill: #ffe0a0;
}

.tri__wind {
  fill: rgba(190, 226, 255, 0.66);
  font-size: 8.6px;
}

.tri__surface {
  fill: none;
  stroke: rgba(150, 200, 255, 0.22);
  stroke-width: 1.2;
}

.tri__ticks line {
  stroke: rgba(150, 200, 255, 0.28);
  stroke-width: 1;
}

.tri__ticks text {
  fill: rgba(142, 164, 200, 0.8);
  font-size: 8.4px;
}

@keyframes tri-flow-cw {
  to {
    stroke-dashoffset: -22;
  }
}

@keyframes tri-flow-ccw {
  to {
    stroke-dashoffset: 22;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tri__loop--cw,
  .tri__loop--ccw {
    animation: none;
  }
}
</style>
