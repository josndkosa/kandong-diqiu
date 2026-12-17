<script setup lang="ts">
/**
 * 实验室 2 · 左侧 2D 原生 Canvas 等高线图
 *
 * 所有线条都来自 useTerrain 的同一个 elevationAt：
 *   - 首曲线 / 计曲线：Marching Squares 提取后拼成折线，计曲线沿線标注高程数字；
 *   - 水位切片：实时对 waterLevel 再跑一次 Marching Squares，亮青色发光描边，
 *     并给低于水位的区域叠一层极淡水蓝色；
 *   - 联动光标：十字准星 + 悬浮读数（海拔 / 坡度），并把 (u, v) 抛给 3D 山体；
 *   - 剖面线：在“画剖面线”模式下拖动拉出 A → B 金色线段；
 *   - 选址挑战：在“选址挑战”模式下点击落点。
 *
 * 两层画布叠放：底层只画静态内容（设色 + 等高线 + 标注），顶层画随交互变化的内容。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  CONTOUR_LEVELS,
  DEFAULT_GRID,
  ELEVATION_RANGE,
  INDEX_LEVELS,
  RIDGE_LINE,
  TERRAIN_FEATURES,
  VALLEY_LINE,
  distanceM,
  elevationAt,
  extractContours,
  getElevationGrid,
  slopeAt,
  stitchContours,
  type ContourPolyline,
  type FeatureId,
  type ProfileLine,
  type SiteMark,
  type TerrainMode,
  type UV,
} from '@/composables/useTerrain'

const props = defineProps<{
  /** 水位切片（米）；0 表示未注水 */
  waterLevel: number
  /** 是否显示地形部位标注 */
  showFeatures: boolean
  /** 交互模式 */
  mode: TerrainMode
  /** 当前剖面线（手绘或预设） */
  profileLine: ProfileLine | null
  /** 选址挑战落点 */
  marks: readonly SiteMark[]
  /** 课堂先猜后揭晓：这些部位 id 的名称被遮住 */
  hiddenFeatures: readonly FeatureId[]
}>()

const emit = defineEmits<{
  /** 光标移入 / 移出图幅 */
  (e: 'cursor', value: UV | null): void
  /** 拖动完成一条剖面线 */
  (e: 'profile', value: ProfileLine): void
  /** 选址挑战点击落点 */
  (e: 'pick', value: UV): void
}>()

/* ================= 画布与布局 ================= */

const hostRef = ref<HTMLDivElement | null>(null)
const baseRef = ref<HTMLCanvasElement | null>(null)
const overRef = ref<HTMLCanvasElement | null>(null)
const tipRef = ref<HTMLDivElement | null>(null)
const legendRef = ref<HTMLDivElement | null>(null)

/** 视图尺寸（CSS 像素）与图幅矩形 */
const view = { w: 0, h: 0, dpr: 1, size: 0, left: 0, top: 0 }
const MAP_PADDING = 12

const FONT_STACK =
  '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Source Han Sans SC", "Hiragino Sans GB", "WenQuanYi Micro Hei", "Helvetica Neue", Arial, sans-serif'

function toX(u: number): number {
  return view.left + ((u + 1) / 2) * view.size
}

function toY(v: number): number {
  return view.top + ((1 - v) / 2) * view.size
}

/* ================= 静态内容：分层设色与等高线 ================= */

/** 分层设色网格分辨率（与 3D、Marching Squares 同一高程函数） */
const TINT_SIZE = 320
const tintGrid = getElevationGrid(TINT_SIZE)

/** 极淡的深空分层设色：低地深蓝灰 → 中海拔青蓝灰 → 高峰微亮灰金（无紫色） */
const TINT_STOPS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 9, 18, 33],
  [0.3, 13, 29, 48],
  [0.55, 18, 42, 58],
  [0.78, 31, 53, 59],
  [0.92, 50, 56, 50],
  [1, 72, 68, 54],
]

function tintColor(t: number): [number, number, number] {
  const clamped = Math.min(1, Math.max(0, t))
  for (let i = 1; i < TINT_STOPS.length; i++) {
    const [t1, r1, g1, b1] = TINT_STOPS[i]
    if (clamped <= t1) {
      const [t0, r0, g0, b0] = TINT_STOPS[i - 1]
      const k = (clamped - t0) / (t1 - t0)
      return [r0 + (r1 - r0) * k, g0 + (g1 - g0) * k, b0 + (b1 - b0) * k]
    }
  }
  const last = TINT_STOPS[TINT_STOPS.length - 1]
  return [last[1], last[2], last[3]]
}

function createCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  return canvas
}

/** 底层背景图：分层设色 + 极淡的西北向晕渲 */
const tintCanvas = createCanvas(TINT_SIZE + 1)
function paintTint(): void {
  const ctx = tintCanvas.getContext('2d')
  if (!ctx) return
  const n = TINT_SIZE + 1
  const image = ctx.createImageData(n, n)
  const span = ELEVATION_RANGE.max - ELEVATION_RANGE.min
  const cell = 2000 / TINT_SIZE
  // 西北方向 45° 高度角的平行光
  const lx = -0.5
  const ly = 0.5
  const lz = 0.7071
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const h = tintGrid[j * n + i]
      const [r, g, b] = tintColor((h - ELEVATION_RANGE.min) / span)
      const left = tintGrid[j * n + Math.max(0, i - 1)]
      const right = tintGrid[j * n + Math.min(n - 1, i + 1)]
      const down = tintGrid[Math.max(0, j - 1) * n + i]
      const up = tintGrid[Math.min(n - 1, j + 1) * n + i]
      const dzdx = (right - left) / (2 * cell)
      const dzdy = (up - down) / (2 * cell)
      const nx = -dzdx * 1.6
      const ny = -dzdy * 1.6
      const inv = 1 / Math.hypot(nx, ny, 1)
      const shade = Math.max(0, (nx * lx + ny * ly + lz) * inv)
      const k = 0.84 + 0.3 * shade
      // 画布第 0 行在上方，对应 v = +1
      const offset = ((n - 1 - j) * n + i) * 4
      image.data[offset] = Math.min(255, r * k)
      image.data[offset + 1] = Math.min(255, g * k)
      image.data[offset + 2] = Math.min(255, b * k)
      image.data[offset + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
}

/** 水位蒙版：低于水位的像元涂成极淡水蓝色 */
const waterCanvas = createCanvas(TINT_SIZE + 1)
function paintWaterMask(level: number): void {
  const ctx = waterCanvas.getContext('2d')
  if (!ctx) return
  const n = TINT_SIZE + 1
  const image = ctx.createImageData(n, n)
  if (level > 0) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        if (tintGrid[j * n + i] >= level) continue
        const offset = ((n - 1 - j) * n + i) * 4
        image.data[offset] = 70
        image.data[offset + 1] = 178
        image.data[offset + 2] = 235
        image.data[offset + 3] = 58
      }
    }
  }
  ctx.putImageData(image, 0, 0)
}

interface ContourGroup {
  level: number
  isIndex: boolean
  lines: ContourPolyline[]
}

/** 全部首曲线 / 计曲线：只提取一次，尺寸变化时重画即可 */
const contourGroups: ContourGroup[] = CONTOUR_LEVELS.map((level) => ({
  level,
  isIndex: INDEX_LEVELS.includes(level),
  lines: stitchContours(extractContours(level, DEFAULT_GRID)),
}))

/* ================= 绘制：底层 ================= */

function tracePolyline(ctx: CanvasRenderingContext2D, line: ContourPolyline): void {
  const pts = line.points
  ctx.moveTo(toX(pts[0]), toY(pts[1]))
  for (let k = 2; k < pts.length; k += 2) ctx.lineTo(toX(pts[k]), toY(pts[k + 1]))
  if (line.closed) ctx.closePath()
}

function drawBase(): void {
  const canvas = baseRef.value
  if (!canvas || view.size <= 0) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0)
  ctx.clearRect(0, 0, view.w, view.h)
  ctx.fillStyle = '#060b18'
  ctx.fillRect(0, 0, view.w, view.h)

  ctx.save()
  ctx.beginPath()
  ctx.rect(view.left, view.top, view.size, view.size)
  ctx.clip()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(tintCanvas, view.left, view.top, view.size, view.size)

  // 首曲线
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.strokeStyle = 'rgba(150, 200, 235, 0.36)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (const group of contourGroups) {
    if (group.isIndex) continue
    for (const line of group.lines) tracePolyline(ctx, line)
  }
  ctx.stroke()

  // 计曲线
  ctx.strokeStyle = 'rgba(196, 230, 255, 0.82)'
  ctx.lineWidth = 1.7
  ctx.beginPath()
  for (const group of contourGroups) {
    if (!group.isIndex) continue
    for (const line of group.lines) tracePolyline(ctx, line)
  }
  ctx.stroke()
  ctx.restore()

  drawIndexLabels(ctx)
  drawMapFurniture(ctx)
}

/** 计曲线沿線标注高程数字（带深色底衬，文字始终正放） */
function drawIndexLabels(ctx: CanvasRenderingContext2D): void {
  const placed: Array<{ x: number; y: number }> = []
  const GAP = 250
  const EDGE = 16
  ctx.font = `600 11px ${FONT_STACK}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const group of contourGroups) {
    if (!group.isIndex) continue
    const text = String(group.level)
    const width = ctx.measureText(text).width + 8
    for (const line of group.lines) {
      const pts = line.points
      const count = pts.length / 2
      if (count < 4) continue
      const xs = new Float32Array(count)
      const ys = new Float32Array(count)
      const acc = new Float32Array(count)
      for (let k = 0; k < count; k++) {
        xs[k] = toX(pts[k * 2])
        ys[k] = toY(pts[k * 2 + 1])
        if (k > 0) acc[k] = acc[k - 1] + Math.hypot(xs[k] - xs[k - 1], ys[k] - ys[k - 1])
      }
      const total = acc[count - 1]
      if (total < 180) continue
      let next = Math.min(90, total * 0.3)
      let k = 1
      while (next < total - 50) {
        while (k < count - 1 && acc[k] < next) k++
        const x = xs[k]
        const y = ys[k]
        const inside =
          x > view.left + EDGE &&
          x < view.left + view.size - EDGE &&
          y > view.top + EDGE &&
          y < view.top + view.size - EDGE
        const inLegend = x < view.left + 190 && y > view.top + view.size - 86
        const clash = placed.some((p) => Math.abs(p.x - x) < width + 34 && Math.abs(p.y - y) < 22)
        if (inside && !clash && !inLegend) {
          let angle = Math.atan2(ys[k] - ys[k - 1], xs[k] - xs[k - 1])
          if (angle > Math.PI / 2 || angle < -Math.PI / 2) angle += Math.PI
          ctx.save()
          ctx.translate(x, y)
          ctx.rotate(angle)
          ctx.fillStyle = 'rgba(5, 10, 22, 0.84)'
          ctx.fillRect(-width / 2, -7, width, 14)
          ctx.fillStyle = '#e2f4ff'
          ctx.fillText(text, 0, 0.5)
          ctx.restore()
          placed.push({ x, y })
        }
        next += GAP
      }
    }
  }
}

/** 图廓、指北针与比例尺 */
function drawMapFurniture(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = 'rgba(150, 195, 255, 0.34)'
  ctx.lineWidth = 1
  ctx.strokeRect(view.left + 0.5, view.top + 0.5, view.size - 1, view.size - 1)

  // 指北针（右上角）
  const nx = view.left + view.size - 22
  const ny = view.top + 30
  ctx.strokeStyle = 'rgba(233, 241, 255, 0.8)'
  ctx.fillStyle = 'rgba(233, 241, 255, 0.8)'
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.moveTo(nx, ny - 13)
  ctx.lineTo(nx + 5, ny + 3)
  ctx.lineTo(nx, ny)
  ctx.lineTo(nx - 5, ny + 3)
  ctx.closePath()
  ctx.stroke()
  ctx.font = `600 11px ${FONT_STACK}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('N', nx, ny + 13)

  // 比例尺：500 m
  const bar = view.size / 4
  const bx = view.left + view.size - 16 - bar
  const by = view.top + view.size - 16
  ctx.fillStyle = 'rgba(5, 10, 22, 0.7)'
  ctx.fillRect(bx - 8, by - 17, bar + 16, 26)
  ctx.strokeStyle = 'rgba(233, 241, 255, 0.85)'
  ctx.beginPath()
  ctx.moveTo(bx, by - 5)
  ctx.lineTo(bx, by)
  ctx.lineTo(bx + bar, by)
  ctx.lineTo(bx + bar, by - 5)
  ctx.stroke()
  ctx.fillStyle = 'rgba(233, 241, 255, 0.85)'
  ctx.font = `500 10px ${FONT_STACK}`
  ctx.fillText('500 m', bx + bar / 2, by - 9)
}

/* ================= 绘制：顶层（动态） ================= */

function strokePath(
  ctx: CanvasRenderingContext2D,
  points: readonly UV[],
  color: string,
  width: number,
  dash: number[] = [],
): void {
  if (points.length < 2) return
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.setLineDash(dash)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(toX(points[0].u), toY(points[0].v))
  for (let i = 1; i < points.length; i++) ctx.lineTo(toX(points[i].u), toY(points[i].v))
  ctx.stroke()
  ctx.restore()
}

/** 带深色底衬的文字标签 */
function drawLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  align: CanvasTextAlign = 'left',
): void {
  ctx.font = `600 12px ${FONT_STACK}`
  ctx.textBaseline = 'middle'
  const width = ctx.measureText(text).width
  const left = align === 'left' ? x : align === 'right' ? x - width : x - width / 2
  // 标签不越出图幅；底衬与文字统一按左对齐绘制，保证两者始终重合
  const minLeft = view.left + 6
  const maxLeft = view.left + view.size - width - 6
  const clampedLeft = Math.min(maxLeft, Math.max(minLeft, left))
  const top = Math.min(view.top + view.size - 20, Math.max(view.top + 4, y - 10))
  ctx.fillStyle = 'rgba(5, 10, 22, 0.82)'
  ctx.fillRect(clampedLeft - 5, top, width + 10, 20)
  ctx.fillStyle = color
  ctx.textAlign = 'left'
  ctx.fillText(text, clampedLeft, top + 10.5)
}

function drawWater(ctx: CanvasRenderingContext2D): void {
  const level = props.waterLevel
  if (level <= 0) return
  ctx.save()
  ctx.beginPath()
  ctx.rect(view.left, view.top, view.size, view.size)
  ctx.clip()
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(waterCanvas, view.left, view.top, view.size, view.size)

  // 实时 Marching Squares 提取当前水位的等高线
  const { segments } = extractContours(level, DEFAULT_GRID)
  ctx.beginPath()
  for (let k = 0; k < segments.length; k += 4) {
    ctx.moveTo(toX(segments[k]), toY(segments[k + 1]))
    ctx.lineTo(toX(segments[k + 2]), toY(segments[k + 3]))
  }
  ctx.lineCap = 'round'
  ctx.shadowColor = '#5fe3ff'
  ctx.shadowBlur = 12 * view.dpr
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.95)'
  ctx.lineWidth = 2.6
  ctx.stroke()
  ctx.shadowBlur = 0
  ctx.strokeStyle = '#e9fbff'
  ctx.lineWidth = 0.9
  ctx.stroke()
  ctx.restore()
}

function drawFeatures(ctx: CanvasRenderingContext2D): void {
  if (!props.showFeatures) return
  strokePath(ctx, RIDGE_LINE, '#ffcf5a', 1.8, [7, 5])
  strokePath(ctx, VALLEY_LINE, '#5fe3ff', 1.8, [7, 5])
  const hidden = new Set<string>(props.hiddenFeatures)
  for (const item of TERRAIN_FEATURES) {
    const x = toX(item.u)
    const y = toY(item.v)
    const name = hidden.has(item.id) ? '？' : item.name
    const elevation = `${Math.round(item.elevation)} m`
    ctx.save()
    ctx.lineWidth = 1.6
    if (item.kind === 'peak') {
      // 山顶：三角形小符号
      ctx.strokeStyle = '#ffcf5a'
      ctx.fillStyle = 'rgba(5, 10, 22, 0.7)'
      ctx.beginPath()
      ctx.moveTo(x, y - 7)
      ctx.lineTo(x + 6.5, y + 4.5)
      ctx.lineTo(x - 6.5, y + 4.5)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    } else {
      const color = item.kind === 'valley' || item.kind === 'gorge' || item.kind === 'basin' ? '#5fe3ff' : '#ffcf5a'
      ctx.strokeStyle = color
      ctx.fillStyle = 'rgba(5, 10, 22, 0.7)'
      ctx.beginPath()
      ctx.arc(x, y, 4.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()

    let text: string
    let color = '#e9f1ff'
    let align: CanvasTextAlign = 'left'
    let dx = 12
    let dy = 0
    switch (item.id) {
      case 'main-peak':
        // 主峰在图幅西侧，标签放左侧；次峰在东侧，标签放右侧；鞍部居中放在上方，三者互不遮挡
        text = `${name} ${elevation}`
        color = '#ffe3a0'
        align = 'right'
        dx = -11
        dy = -6
        break
      case 'second-peak':
        text = `${name} ${elevation}`
        color = '#ffe3a0'
        align = 'left'
        dx = 11
        dy = -6
        break
      case 'saddle':
        text = `${name} ${elevation}`
        color = '#ffe3a0'
        align = 'center'
        dx = 0
        dy = -22
        break
      case 'ridge':
        text = `${name} · 凸向低处`
        color = '#ffcf5a'
        align = 'right'
        dx = -12
        break
      case 'valley':
        text = `${name} · 凸向高处`
        color = '#5fe3ff'
        dx = 12
        break
      case 'steep-slope':
        text = `${name} · 等高线密集`
        color = '#ffb4ad'
        align = 'center'
        dx = 0
        dy = -20
        break
      case 'gentle-slope':
        text = `${name} · 等高线稀疏`
        color = '#b9f1ff'
        align = 'center'
        dx = 0
        dy = 22
        break
      default:
        // 峡口、口袋形洼地：标签在右侧
        text = name
        color = '#5fe3ff'
        dx = 12
        break
    }
    drawLabel(ctx, text, x + dx, y + dy, color, align)
  }
}

function drawProfileLine(ctx: CanvasRenderingContext2D): void {
  const line = draft ?? props.profileLine
  if (!line) return
  const x1 = toX(line.from.u)
  const y1 = toY(line.from.v)
  const x2 = toX(line.to.u)
  const y2 = toY(line.to.v)
  ctx.save()
  ctx.strokeStyle = 'rgba(5, 10, 22, 0.75)'
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
  ctx.strokeStyle = '#ffcf5a'
  ctx.lineWidth = 2.2
  ctx.stroke()
  for (const [x, y, tag] of [
    [x1, y1, 'A'],
    [x2, y2, 'B'],
  ] as const) {
    ctx.fillStyle = '#ffcf5a'
    ctx.beginPath()
    ctx.arc(x, y, 9, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#1a1405'
    ctx.font = `700 11px ${FONT_STACK}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(tag, x, y + 0.5)
  }
  ctx.restore()
}

function verdictColor(verdict: SiteMark['verdict']): string {
  if (verdict === 'safe') return '#5fe3ff'
  if (verdict === 'caution') return '#ffcf5a'
  return '#ff5a4d'
}

function drawMarks(ctx: CanvasRenderingContext2D): void {
  for (const mark of props.marks) {
    const x = toX(mark.u)
    const y = toY(mark.v)
    const color = verdictColor(mark.verdict)
    ctx.save()
    ctx.strokeStyle = color
    ctx.fillStyle = 'rgba(5, 10, 22, 0.75)'
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.arc(x, y, 9, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, 3.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    drawLabel(ctx, mark.label, x + 13, y, color)
  }
}

function drawCursor(ctx: CanvasRenderingContext2D): void {
  const point = cursor.value
  if (!point) return
  const x = toX(point.u)
  const y = toY(point.v)
  ctx.save()
  ctx.beginPath()
  ctx.rect(view.left, view.top, view.size, view.size)
  ctx.clip()
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.6)'
  ctx.lineWidth = 1
  ctx.setLineDash([4, 4])
  ctx.beginPath()
  ctx.moveTo(view.left, y)
  ctx.lineTo(view.left + view.size, y)
  ctx.moveTo(x, view.top)
  ctx.lineTo(x, view.top + view.size)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.strokeStyle = '#e9fbff'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.arc(x, y, 5, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

function drawOverlay(): void {
  const canvas = overRef.value
  if (!canvas || view.size <= 0) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0)
  ctx.clearRect(0, 0, view.w, view.h)
  drawWater(ctx)
  drawFeatures(ctx)
  drawProfileLine(ctx)
  drawMarks(ctx)
  drawCursor(ctx)
}

/* ================= 尺寸与重绘调度 ================= */

let overlayRaf = 0

function scheduleOverlay(): void {
  if (overlayRaf) return
  overlayRaf = requestAnimationFrame(() => {
    overlayRaf = 0
    drawOverlay()
  })
}

function resize(): void {
  const host = hostRef.value
  const base = baseRef.value
  const over = overRef.value
  if (!host || !base || !over) return
  const w = host.clientWidth
  const h = host.clientHeight
  if (w <= 0 || h <= 0) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  view.w = w
  view.h = h
  view.dpr = dpr
  view.size = Math.max(40, Math.min(w, h) - MAP_PADDING * 2)
  view.left = (w - view.size) / 2
  view.top = (h - view.size) / 2
  // 图例：留白够宽时竖排放进左侧留白，否则贴着图幅左下角（两列），不遮比例尺
  const legend = legendRef.value
  if (legend) {
    const outside = view.left >= 112
    legend.classList.toggle('is-outside', outside)
    legend.style.left = outside ? `${Math.max(4, (view.left - legend.offsetWidth) / 2)}px` : `${view.left + 8}px`
    legend.style.bottom = `${h - view.top - view.size + 8}px`
  }
  for (const canvas of [base, over]) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  drawBase()
  drawOverlay()
}

let resizeObserver: ResizeObserver | null = null

/* ================= 交互 ================= */

const cursor = ref<UV | null>(null)
/** 正在拖动的剖面线草稿 */
let draft: ProfileLine | null = null
let dragging: { id: number } | null = null

function hitTest(event: PointerEvent): { uv: UV; x: number; y: number; inside: boolean } {
  const host = hostRef.value
  const rect = host ? host.getBoundingClientRect() : { left: 0, top: 0 }
  const x = event.clientX - rect.left
  const y = event.clientY - rect.top
  const rawU = ((x - view.left) / view.size) * 2 - 1
  const rawV = 1 - ((y - view.top) / view.size) * 2
  const inside = view.size > 0 && rawU >= -1 && rawU <= 1 && rawV >= -1 && rawV <= 1
  return {
    uv: { u: Math.min(1, Math.max(-1, rawU)), v: Math.min(1, Math.max(-1, rawV)) },
    x,
    y,
    inside,
  }
}

function showTip(text: string, x: number, y: number): void {
  const tip = tipRef.value
  if (!tip) return
  if (tip.textContent !== text) tip.textContent = text
  const flipX = x > view.w - 190
  const flipY = y > view.h - 60
  tip.style.transform = `translate3d(${flipX ? x - 172 : x + 14}px, ${flipY ? y - 44 : y + 16}px, 0)`
  tip.classList.add('is-on')
}

function hideTip(): void {
  tipRef.value?.classList.remove('is-on')
}

function updateTip(hit: { uv: UV; x: number; y: number; inside: boolean }): void {
  if (!hit.inside) {
    hideTip()
    return
  }
  const elevation = elevationAt(hit.uv.u, hit.uv.v)
  const slope = slopeAt(hit.uv.u, hit.uv.v).degrees
  let text = `海拔 ${Math.round(elevation)} m · 坡度 ${slope.toFixed(1)}°`
  if (props.mode === 'profile' && dragging) text = `终点 海拔 ${Math.round(elevation)} m`
  showTip(text, hit.x, hit.y)
}

function setCursor(point: UV | null): void {
  const before = cursor.value
  if (before === null && point === null) return
  cursor.value = point
  emit('cursor', point)
  scheduleOverlay()
}

function onPointerMove(event: PointerEvent): void {
  const hit = hitTest(event)
  if (dragging && event.pointerId === dragging.id && draft) {
    draft = { ...draft, to: hit.uv }
    updateTip(hit)
    scheduleOverlay()
    return
  }
  updateTip(hit)
  setCursor(hit.inside ? hit.uv : null)
}

function onPointerDown(event: PointerEvent): void {
  if (props.mode !== 'profile' || event.button !== 0) return
  const hit = hitTest(event)
  if (!hit.inside) return
  dragging = { id: event.pointerId }
  draft = { from: hit.uv, to: hit.uv, presetId: null }
  try {
    hostRef.value?.setPointerCapture(event.pointerId)
  } catch {
    /* 合成事件下可能抛错，忽略即可 */
  }
  scheduleOverlay()
}

function onPointerUp(event: PointerEvent): void {
  if (!dragging || event.pointerId !== dragging.id) return
  const hit = hitTest(event)
  const line = draft
  dragging = null
  draft = null
  try {
    hostRef.value?.releasePointerCapture(event.pointerId)
  } catch {
    /* 同上 */
  }
  if (line && distanceM(line.from, hit.uv) >= 60) {
    emit('profile', { from: line.from, to: hit.uv, presetId: null })
  }
  scheduleOverlay()
}

/** 指针被系统取消（如触控中断）：只取消拖拽状态，不提交剖面线 */
function onPointerCancel(event: PointerEvent): void {
  if (!dragging || event.pointerId !== dragging.id) return
  dragging = null
  draft = null
  try {
    hostRef.value?.releasePointerCapture(event.pointerId)
  } catch {
    /* 同上 */
  }
  scheduleOverlay()
}

function onPointerLeave(): void {
  if (dragging) return
  hideTip()
  setCursor(null)
}

function onClick(event: MouseEvent): void {
  if (props.mode !== 'challenge') return
  const hit = hitTest(event as PointerEvent)
  if (!hit.inside) return
  emit('pick', hit.uv)
}

watch(
  () => props.waterLevel,
  (level) => {
    paintWaterMask(level)
    scheduleOverlay()
  },
)

watch(
  () => [props.showFeatures, props.mode, props.profileLine, props.marks, props.hiddenFeatures],
  scheduleOverlay,
  { deep: true },
)

onMounted(() => {
  paintTint()
  paintWaterMask(props.waterLevel)
  resize()
  resizeObserver = new ResizeObserver(() => resize())
  if (hostRef.value) resizeObserver.observe(hostRef.value)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  if (overlayRaf) {
    cancelAnimationFrame(overlayRaf)
    overlayRaf = 0
  }
})
</script>

<template>
  <div
    ref="hostRef"
    class="c2d"
    :class="`is-${mode}`"
    @pointermove="onPointerMove"
    @pointerdown="onPointerDown"
    @pointerup="onPointerUp"
    @pointercancel="onPointerCancel"
    @pointerleave="onPointerLeave"
    @click="onClick"
  >
    <canvas ref="baseRef" class="c2d__canvas"></canvas>
    <canvas ref="overRef" class="c2d__canvas"></canvas>
    <div ref="tipRef" class="c2d__tip" aria-hidden="true"></div>
    <div ref="legendRef" class="c2d__legend" aria-hidden="true">
      <span class="c2d__key"><i class="c2d__line c2d__line--thin"></i>首曲线 25 m</span>
      <span class="c2d__key"><i class="c2d__line c2d__line--bold"></i>计曲线 100 m</span>
      <span class="c2d__key"><i class="c2d__line c2d__line--water"></i>水位切片</span>
      <span class="c2d__key"><i class="c2d__line c2d__line--gold"></i>剖面线</span>
    </div>
  </div>
</template>

<style scoped>
.c2d {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: var(--radius-md);
  background: #060b18;
  cursor: crosshair;
  touch-action: none;
}

.c2d.is-challenge {
  cursor: pointer;
}

.c2d__canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

.c2d__tip {
  position: absolute;
  left: 0;
  top: 0;
  z-index: var(--z-tip);
  padding: 3px 9px;
  border: 1px solid var(--color-cyan-line);
  border-radius: var(--radius-pill);
  background: rgba(5, 10, 22, 0.9);
  color: var(--color-text);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out);
}

.c2d__tip.is-on {
  opacity: 1;
}

.c2d__legend {
  position: absolute;
  left: 10px;
  bottom: 8px;
  z-index: var(--z-overlay);
  display: grid;
  grid-template-columns: auto auto;
  gap: 2px 12px;
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  background: rgba(5, 10, 22, 0.78);
  font-size: 11px;
  color: var(--color-muted);
  pointer-events: none;
}

.c2d__legend.is-outside {
  grid-template-columns: auto;
  gap: 5px;
  padding: 0;
  background: transparent;
}

.c2d__key {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.c2d__line {
  display: inline-block;
  width: 16px;
  height: 0;
  border-top: 1px solid rgba(150, 200, 235, 0.6);
}

.c2d__line--bold {
  border-top: 2px solid rgba(196, 230, 255, 0.9);
}

.c2d__line--water {
  border-top: 2px solid var(--color-cyan);
}

.c2d__line--gold {
  border-top: 2px solid var(--color-gold);
}
</style>
