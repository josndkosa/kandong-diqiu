<script setup lang="ts">
/**
 * 城市地租与付租能力 2D 图
 *
 * 距市中心越近，商业付租能力越强、曲线最陡；居住次之；工业最缓。
 * 两条虚线标出「商业—居住」「居住—工业」的付租能力交点，
 * 点击曲线或底部功能区段可发出 select-kind，与地图分区联动高亮。
 */
import { computed } from 'vue'
import { URBAN_ZONE_COLORS } from '@/data/urbanCities'
import type { UrbanZoneKind } from '@/data/urbanCities'

const props = defineProps<{
  activeKind: UrbanZoneKind | null
}>()

const emit = defineEmits<{
  'select-kind': [kind: UrbanZoneKind]
}>()

const W = 440
const H = 250
const L = 44
const R = 428
const AXIS_Y = 190
const TOP_Y = 18
const MAX_KM = 6

function xOf(km: number): number {
  return L + (km / MAX_KM) * (R - L)
}

function yOf(rent: number): number {
  return AXIS_Y - (rent / 100) * (AXIS_Y - TOP_Y)
}

interface Curve {
  kind: 'commercial' | 'residential' | 'industrial'
  label: string
  color: string
  /** 线性付租能力：rent(x) = intercept - slope * x */
  intercept: number
  slope: number
  /** 曲线终点横坐标（km） */
  xEnd: number
  labelDy: number
}

const CURVES: readonly Curve[] = [
  {
    kind: 'commercial',
    label: '商业',
    color: URBAN_ZONE_COLORS.commercial,
    intercept: 96,
    slope: 30,
    xEnd: 3.2,
    labelDy: 12,
  },
  {
    kind: 'residential',
    label: '居住',
    color: URBAN_ZONE_COLORS.residential,
    intercept: 66,
    slope: 12,
    xEnd: 5.5,
    labelDy: -7,
  },
  {
    kind: 'industrial',
    label: '工业',
    color: URBAN_ZONE_COLORS.industrial,
    intercept: 34,
    slope: 4,
    xEnd: 6.0,
    labelDy: -7,
  },
]

function rentAt(curve: Curve, km: number): number {
  return curve.intercept - curve.slope * km
}

function curvePoints(curve: Curve): [number, number][] {
  return [
    [0, curve.intercept],
    [curve.xEnd, rentAt(curve, curve.xEnd)],
  ]
}

function polyline(curve: Curve): string {
  return curvePoints(curve)
    .map(([km, rent]) => `${xOf(km)},${yOf(rent)}`)
    .join(' ')
}

const tickXs = Array.from({ length: MAX_KM + 1 }, (_, index) => xOf(index))

/** 两个精确付租能力交点：商业—居住 (5/3 km, 46)，居住—工业 (4 km, 18) */
const CROSS_1 = (96 - 66) / (30 - 12)
const CROSS_2 = (66 - 34) / (12 - 4)
const RENT_1 = 96 - 30 * CROSS_1
const RENT_2 = 66 - 12 * CROSS_2
const CROSS_POINTS = [
  { x: xOf(CROSS_1), y: yOf(RENT_1) },
  { x: xOf(CROSS_2), y: yOf(RENT_2) },
]

const bands = computed(() => [
  {
    kind: 'commercial' as UrbanZoneKind,
    label: '商业区',
    color: URBAN_ZONE_COLORS.commercial,
    x: xOf(0),
    width: xOf(CROSS_1) - xOf(0),
  },
  {
    kind: 'residential' as UrbanZoneKind,
    label: '居住区',
    color: URBAN_ZONE_COLORS.residential,
    x: xOf(CROSS_1),
    width: xOf(CROSS_2) - xOf(CROSS_1),
  },
  {
    kind: 'industrial' as UrbanZoneKind,
    label: '工业区',
    color: URBAN_ZONE_COLORS.industrial,
    x: xOf(CROSS_2),
    width: xOf(MAX_KM) - xOf(CROSS_2),
  },
])

function isActive(kind: UrbanZoneKind): boolean {
  return props.activeKind === kind
}

/** 只有三条地租曲线对应的功能区才参与曲线置灰；选中绿地 / 文教区时曲线保持原样 */
const CURVE_KINDS: readonly UrbanZoneKind[] = ['commercial', 'residential', 'industrial']

function isDim(kind: UrbanZoneKind): boolean {
  const active = props.activeKind
  if (active === null || !CURVE_KINDS.includes(active)) return false
  return active !== kind
}

function select(kind: UrbanZoneKind): void {
  emit('select-kind', kind)
}
</script>

<template>
  <svg class="rent-chart" :viewBox="`0 0 ${W} ${H}`" role="img" aria-label="城市地租与付租能力示意图">
    <title>城市地租与付租能力示意图</title>

    <!-- 坐标轴 -->
    <line class="rent-axis" :x1="L" :y1="AXIS_Y" :x2="R" :y2="AXIS_Y" />
    <line class="rent-axis" :x1="L" :y1="TOP_Y" :x2="L" :y2="AXIS_Y" />
    <text class="rent-axis-title" :x="L" y="12">地租水平</text>
    <text class="rent-axis-title" :x="R" y="238" text-anchor="end">距市中心距离（km）</text>
    <text class="rent-axis-small" x="38" y="24" text-anchor="end">高</text>
    <text class="rent-axis-small" x="38" :y="AXIS_Y - 4" text-anchor="end">低</text>

    <!-- 横轴刻度 -->
    <g>
      <template v-for="(x, index) in tickXs" :key="index">
        <line class="rent-tick" :x1="x" :y1="AXIS_Y" :x2="x" :y2="AXIS_Y + 4" />
        <text class="rent-axis-small" :x="x" y="220" text-anchor="middle">{{ index }}</text>
      </template>
    </g>

    <!-- 付租能力交点虚线：严格从精确交点垂直落到横轴 -->
    <line
      class="rent-intersect"
      :x1="xOf(CROSS_1)"
      :y1="yOf(RENT_1)"
      :x2="xOf(CROSS_1)"
      :y2="AXIS_Y"
    />
    <line
      class="rent-intersect"
      :x1="xOf(CROSS_2)"
      :y1="yOf(RENT_2)"
      :x2="xOf(CROSS_2)"
      :y2="AXIS_Y"
    />

    <!-- 三条线性付租能力曲线 -->
    <g
      v-for="curve in CURVES"
      :key="curve.kind"
      class="rent-curve-group"
      :class="{ 'is-dim': isDim(curve.kind) }"
      @click="select(curve.kind)"
    >
      <polyline
        class="rent-curve"
        :class="{ 'is-active': isActive(curve.kind) }"
        :points="polyline(curve)"
        :stroke="curve.color"
      />
      <text
        class="rent-curve-label"
        :x="xOf(0.32)"
        :y="yOf(curve.intercept) + curve.labelDy"
        :fill="curve.color"
      >
        {{ curve.label }}
      </text>
    </g>

    <!-- 两个精确交点高亮圆点 -->
    <circle
      v-for="(point, index) in CROSS_POINTS"
      :key="index"
      class="rent-cross-dot"
      :cx="point.x"
      :cy="point.y"
      r="3.2"
    />

    <!-- 底部功能区段 -->
    <g
      v-for="band in bands"
      :key="band.kind"
      class="rent-band"
      @click="select(band.kind)"
    >
      <rect
        :x="band.x"
        y="196"
        :width="Math.max(4, band.width - 2)"
        height="12"
        rx="3"
        :fill="band.color"
        :fill-opacity="isDim(band.kind) ? 0.12 : 0.24"
        :stroke="band.color"
        :stroke-opacity="isDim(band.kind) ? 0.35 : 0.85"
        :stroke-width="isActive(band.kind) ? 1.8 : 1"
      />
      <text
        class="rent-band-label"
        :x="band.x + band.width / 2"
        y="205.5"
        text-anchor="middle"
        :fill="band.color"
        :opacity="isDim(band.kind) ? 0.55 : 1"
      >
        {{ band.label }}
      </text>
    </g>
  </svg>
</template>

<style scoped>
.rent-chart {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
  font-family: var(--font-sans);
}

.rent-axis {
  stroke: rgba(150, 195, 255, 0.28);
  stroke-width: 1;
}

.rent-tick {
  stroke: rgba(150, 195, 255, 0.24);
  stroke-width: 1;
}

.rent-axis-title {
  fill: var(--color-muted);
  font-size: 11px;
  letter-spacing: 0.04em;
}

.rent-axis-small {
  fill: rgba(180, 203, 232, 0.72);
  font-size: 11px;
}

.rent-intersect {
  stroke: rgba(255, 255, 255, 0.26);
  stroke-width: 1;
  stroke-dasharray: 3 4;
}

.rent-cross-dot {
  fill: #ffffff;
  pointer-events: none;
}

.rent-curve-group {
  cursor: pointer;
}

.rent-curve {
  fill: none;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.92;
  transition:
    opacity 0.15s var(--ease-out),
    stroke-width 0.15s var(--ease-out);
}

.rent-curve.is-active {
  stroke-width: 3.6;
  opacity: 1;
}

.rent-curve-group.is-dim .rent-curve,
.rent-curve-group.is-dim .rent-curve-label {
  opacity: 0.32;
}

.rent-curve-label {
  font-size: 12px;
  font-weight: 600;
  pointer-events: none;
}

.rent-band {
  cursor: pointer;
}

.rent-band-label {
  font-size: 11px;
  font-weight: 600;
  pointer-events: none;
}
</style>
