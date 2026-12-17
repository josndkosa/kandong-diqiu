<script setup lang="ts">
/**
 * 实验报告页（S5）
 *
 * 完全基于浏览器本地进度（useProgress，键名 kandong-diqiu:progress:v1）实时生成：
 * - 顶部总览卡：环形总进度、三项指标、打印 / 重置
 * - 三间实验室详情卡：12 项真实 stepId 清单、最近访问、进度条与核心规律
 * - 底部学习引导：按完成情况给出下一步建议
 * 打印时转为白底黑字的清爽报告。
 */
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { useProgress } from '@/composables/useProgress'
import type { LabId } from '@/composables/useProgress'

type StepKind = 'hands-on' | 'quiz' | 'challenge'

interface ReportStep {
  id: string
  label: string
  kind: StepKind
}

interface ReportLab {
  id: LabId
  index: string
  name: string
  to: string
  steps: ReportStep[]
  rules: [string, string]
}

/** 与三间实验室实际写入的 stepId 逐字一致 */
const LABS: readonly ReportLab[] = [
  {
    id: 'earth-motion',
    index: '实验室 1',
    name: '地球运动',
    to: '/lab/earth-motion',
    steps: [
      { id: 'solstice-compare', label: '拖动/切换到夏至与冬至，对比太阳直射点与昼长变化', kind: 'hands-on' },
      { id: 'rotation-observe', label: '开启地球自转，观察城市穿行晨昏线与地方时变化', kind: 'hands-on' },
      {
        id: 'obliquity-experiment',
        label: '切换「假如黄赤交角变了」，验证黄赤交角对四季与极昼的影响',
        kind: 'hands-on',
      },
      { id: 'quiz-passed', label: '完成 2 道地球运动反直觉微测验', kind: 'quiz' },
    ],
    rules: [
      '太阳直射点在南北回归线之间往返移动，是昼夜长短与正午太阳高度季节变化的根本原因。',
      '北半球夏半年昼长夜短、纬度越高昼越长；黄赤交角的大小决定回归线与极圈的位置。',
    ],
  },
  {
    id: 'contour',
    index: '实验室 2',
    name: '等高线地形',
    to: '/lab/contour',
    steps: [
      { id: 'water-slice', label: '拖动水位切片，观察 2D / 3D 同步高亮', kind: 'hands-on' },
      { id: 'features-explore', label: '开启「部位标注」，找到山顶、鞍部、山脊与山谷', kind: 'hands-on' },
      { id: 'profile-draw', label: '绘制或加载一条剖面线，验证陡缓判读', kind: 'hands-on' },
      { id: 'challenge-passed', label: '完成 2 道营地与大坝选址挑战', kind: 'challenge' },
    ],
    rules: [
      '等高线越密集坡度越陡、越稀疏坡度越缓；山脊等高线向低处凸出，山谷等高线向高处凸出。',
      '鞍部是相邻两山顶之间的低地；河流发育在山谷，水库坝址宜选在峡谷出口的狭窄处。',
    ],
  },
  {
    id: 'circulation',
    index: '实验室 3',
    name: '大气环流与气候',
    to: '/lab/circulation',
    steps: [
      {
        id: 'season-shift',
        label: '切换北半球夏 / 冬，验证气压带风带季节移动与 35°N 受控变化',
        kind: 'hands-on',
      },
      { id: 'wind-current-link', label: '同时开启「风带」与「洋流」，观察风向与大洋环流的对应关系', kind: 'hands-on' },
      { id: 'monsoon-reverse', label: '选中北印度洋季风洋流，完成夏顺冬逆的流向对比', kind: 'hands-on' },
      { id: 'quiz-done', label: '完成 2 道大气环流与洋流微测验', kind: 'quiz' },
    ],
    rules: [
      '气压带风带随太阳直射点南北移动：北半球夏季北移、冬季南移，地中海气候因此夏干冬雨。',
      '表层洋流受盛行风与地转偏向力驱动，副热带海区北顺南逆；暖流增温增湿、寒流降温减湿。',
    ],
  },
]

const TOTAL_STEPS = 12
const RING_R = 38
const RING_C = 2 * Math.PI * RING_R

const { progress, reset } = useProgress()

function isDone(labId: LabId, stepId: string): boolean {
  return progress.value.labs[labId].completedSteps.includes(stepId)
}

function doneCount(lab: ReportLab): number {
  return lab.steps.filter((step) => isDone(lab.id, step.id)).length
}

const totalDone = computed(() => LABS.reduce((sum, lab) => sum + doneCount(lab), 0))
const totalPercent = computed(() => Math.round((totalDone.value / TOTAL_STEPS) * 100))
const ringOffset = computed(() => RING_C * (1 - totalDone.value / TOTAL_STEPS))

const exploredLabs = computed(
  () => LABS.filter((lab) => progress.value.labs[lab.id].visited).length,
)

const handsOnDone = computed(
  () =>
    LABS.reduce(
      (sum, lab) =>
        sum +
        lab.steps.filter((step) => step.kind === 'hands-on' && isDone(lab.id, step.id)).length,
      0,
    ),
)

const quizDone = computed(
  () =>
    LABS.reduce(
      (sum, lab) =>
        sum +
        lab.steps.filter((step) => step.kind !== 'hands-on' && isDone(lab.id, step.id)).length,
      0,
    ),
)

function statusOf(lab: ReportLab): 'done' | 'doing' | 'todo' {
  const done = doneCount(lab)
  if (done >= lab.steps.length) return 'done'
  if (done > 0 || progress.value.labs[lab.id].visited) return 'doing'
  return 'todo'
}

function statusLabel(lab: ReportLab): string {
  const done = doneCount(lab)
  const status = statusOf(lab)
  if (status === 'done') return `已完成 ${done}/${lab.steps.length}`
  if (status === 'doing') return `进行中 ${done}/${lab.steps.length}`
  return '未开始'
}

function stepKindTag(kind: StepKind): string {
  if (kind === 'quiz') return '测验'
  if (kind === 'challenge') return '挑战'
  return ''
}

function formatDateTime(iso: string | null, empty = '尚未开始记录'): string {
  if (!iso) return empty
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return empty
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const latestVisitedLabel = computed(() => {
  const times = LABS.map((lab) => progress.value.labs[lab.id].lastVisitedAt).filter(
    (time): time is string => typeof time === 'string' && time.length > 0,
  )
  if (!times.length) return '尚未开始记录'
  const sorted = times.slice().sort()
  return formatDateTime(sorted[sorted.length - 1] ?? null)
})

function labVisitedLabel(lab: ReportLab): string {
  return formatDateTime(progress.value.labs[lab.id].lastVisitedAt, '尚未访问')
}

function labActionLabel(lab: ReportLab): string {
  const status = statusOf(lab)
  if (status === 'done') return '再次复习'
  if (status === 'doing') return '继续验证'
  return '进入实验室'
}

const firstUnfinishedLab = computed(() => LABS.find((lab) => doneCount(lab) < lab.steps.length) ?? null)

const nextText = computed(() => {
  if (totalDone.value === 0) {
    return '建议从「实验室 1 · 地球运动」开始，亲手拖动地球验证太阳直射点与昼夜长短。'
  }
  if (totalDone.value >= TOTAL_STEPS) {
    return '全部 3 间核心实验室的 12 项探究与微测验已达成，可点击右上角打印或导出 PDF 留档。'
  }
  const names = LABS.filter((lab) => doneCount(lab) < lab.steps.length).map((lab) => lab.name)
  return `尚未完成：${names.join('、')}。可一键进入第一个未完成的实验室继续验证。`
})

/* ================= 操作 ================= */

const confirmingReset = ref(false)

function printReport(): void {
  window.print()
}

function confirmReset(): void {
  reset()
  confirmingReset.value = false
}
</script>

<template>
  <div class="report-page">
    <div class="report-inner">
      <!-- 顶部总览 -->
      <section class="report-hero glass">
        <div class="hero-left">
          <p class="hero-eyebrow">看懂地球 · 学习档案</p>
          <h1 class="report-title">高中地理互动实验报告</h1>
          <p class="report-sub">基于浏览器本地记录实时生成 · 对应人教版高中地理核心专题</p>
          <p class="hero-time">最近学习：{{ latestVisitedLabel }}</p>
        </div>

        <div class="hero-right">
          <div class="hero-stats">
            <div class="gauge" role="img" :aria-label="`总进度 ${totalPercent}%，已完成 ${totalDone} / 12`">
              <svg class="gauge__svg" viewBox="0 0 92 92" aria-hidden="true">
                <circle class="gauge__track" cx="46" cy="46" :r="RING_R" />
                <circle
                  class="gauge__value"
                  cx="46"
                  cy="46"
                  :r="RING_R"
                  :stroke-dasharray="RING_C"
                  :stroke-dashoffset="ringOffset"
                />
              </svg>
              <div class="gauge__text">
                <b>{{ totalPercent }}%</b>
                <span>{{ totalDone }} / 12</span>
              </div>
            </div>

            <div class="hero-metrics">
              <div class="metric">
                <span class="metric__k">已探索实验室</span>
                <b class="metric__v">{{ exploredLabs }} / 3</b>
              </div>
              <div class="metric">
                <span class="metric__k">动手探究</span>
                <b class="metric__v">{{ handsOnDone }} / 9</b>
              </div>
              <div class="metric">
                <span class="metric__k">测验与挑战</span>
                <b class="metric__v">{{ quizDone }} / 3</b>
              </div>
            </div>
          </div>

          <div class="hero-actions no-print">
            <button type="button" class="action-btn" @click="printReport">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4.5 6V2.8h7V6M4.5 12.4H3.2V6.8h9.6v5.6h-1.3" />
                <path d="M4.5 10.2h7v3.4h-7z" />
              </svg>
              <span>打印 / 导出 PDF</span>
            </button>

            <template v-if="!confirmingReset">
              <button type="button" class="action-btn action-btn--ghost" @click="confirmingReset = true">
                重置全部进度
              </button>
            </template>
            <template v-else>
              <button type="button" class="action-btn action-btn--danger" @click="confirmReset">
                确认清空进度
              </button>
              <button type="button" class="action-btn action-btn--ghost" @click="confirmingReset = false">
                取消
              </button>
            </template>
          </div>
        </div>
      </section>

      <!-- 三间实验室详情 -->
      <section class="report-labs">
        <article v-for="lab in LABS" :key="lab.id" class="report-lab glass">
          <header class="lab-head">
            <div class="lab-titles">
              <span class="lab-index">{{ lab.index }}</span>
              <h2 class="lab-name">{{ lab.name }}</h2>
            </div>
            <span class="status" :class="`is-${statusOf(lab)}`">{{ statusLabel(lab) }}</span>
          </header>

          <p class="lab-time">最近访问：{{ labVisitedLabel(lab) }}</p>

          <div class="lab-progress" :aria-label="`${lab.name} 进度 ${doneCount(lab)} / ${lab.steps.length}`">
            <span
              class="lab-progress__fill"
              :class="{ 'is-done': statusOf(lab) === 'done' }"
              :style="{ width: `${(doneCount(lab) / lab.steps.length) * 100}%` }"
            ></span>
          </div>

          <ul class="lab-steps">
            <li
              v-for="step in lab.steps"
              :key="step.id"
              :class="{ 'is-done': isDone(lab.id, step.id) }"
            >
              <span class="step-dot">
                <svg v-if="isDone(lab.id, step.id)" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3.4 8.6l3 3 6.2-6.6" />
                </svg>
              </span>
              <span class="step-label">{{ step.label }}</span>
              <span v-if="step.kind !== 'hands-on'" class="step-tag">{{ stepKindTag(step.kind) }}</span>
            </li>
          </ul>

          <div class="lab-rules">
            <h3>本专题核心规律</h3>
            <ul>
              <li v-for="rule in lab.rules" :key="rule">{{ rule }}</li>
            </ul>
          </div>

          <RouterLink class="lab-enter no-print" :to="lab.to">
            {{ labActionLabel(lab) }}
            <svg viewBox="0 0 14 14" aria-hidden="true">
              <path d="M2.5 7h9M8.4 3.8 11.6 7l-3.2 3.2" />
            </svg>
          </RouterLink>
        </article>
      </section>

      <!-- 学习引导 -->
      <section class="report-next glass">
        <div class="next-text">
          <h2 class="next-title">下一步</h2>
          <p class="next-desc">{{ nextText }}</p>
        </div>
        <RouterLink
          v-if="totalDone > 0 && totalDone < TOTAL_STEPS && firstUnfinishedLab"
          class="next-btn no-print"
          :to="firstUnfinishedLab.to"
        >
          前往 {{ firstUnfinishedLab.index }} · {{ firstUnfinishedLab.name }}
          <svg viewBox="0 0 14 14" aria-hidden="true">
            <path d="M2.5 7h9M8.4 3.8 11.6 7l-3.2 3.2" />
          </svg>
        </RouterLink>
      </section>
    </div>
  </div>
</template>

<style scoped>
.report-page {
  height: 100%;
  overflow-y: auto;
  padding: 28px 24px 64px;
}

.report-inner {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 1120px;
  margin: 0 auto;
}

/* ---------- 顶部总览 ---------- */
.report-hero {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 26px 28px;
}

.hero-left {
  flex: 1 1 340px;
  min-width: 0;
}

.hero-eyebrow {
  font-size: var(--text-xs);
  letter-spacing: 0.16em;
  color: var(--color-muted);
}

.report-title {
  margin-top: 6px;
  font-size: var(--text-2xl);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--color-text);
}

.report-sub {
  margin-top: 6px;
  font-size: var(--text-sm);
  color: var(--color-text-soft);
}

.hero-time {
  margin-top: 10px;
  font-size: var(--text-xs);
  color: var(--color-muted);
  font-variant-numeric: tabular-nums;
}

.hero-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 12px;
}

.hero-stats {
  display: flex;
  align-items: center;
  gap: 18px;
}

.gauge {
  position: relative;
  width: 92px;
  height: 92px;
  flex: none;
}

.gauge__svg {
  width: 92px;
  height: 92px;
  transform: rotate(0deg);
}

.gauge__track {
  fill: none;
  stroke: rgba(150, 195, 255, 0.16);
  stroke-width: 7;
}

.gauge__value {
  fill: none;
  stroke: var(--color-cyan);
  stroke-width: 7;
  stroke-linecap: round;
  transform: rotate(-90deg);
  transform-origin: 46px 46px;
  transition: stroke-dashoffset 0.45s var(--ease-out);
}

.gauge__text {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
}

.gauge__text b {
  font-size: 19px;
  font-weight: 600;
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
}

.gauge__text span {
  font-size: 11px;
  color: var(--color-muted);
  font-variant-numeric: tabular-nums;
}

.hero-metrics {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.metric {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 14px;
  min-width: 132px;
  padding: 5px 10px;
  border-radius: 9px;
  background: var(--surface-soft);
}

.metric__k {
  font-size: 11px;
  color: var(--color-muted);
}

.metric__v {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.action-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 13px;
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

.action-btn:hover {
  background: rgba(95, 227, 255, 0.22);
}

.action-btn svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.action-btn--ghost {
  border-color: var(--color-line);
  background: transparent;
  color: var(--color-muted);
}

.action-btn--ghost:hover {
  border-color: var(--color-line-strong);
  background: var(--surface-soft);
  color: var(--color-text);
}

.action-btn--danger {
  border-color: rgba(255, 90, 77, 0.55);
  background: var(--color-red-soft);
  color: #ff9a91;
}

.action-btn--danger:hover {
  background: rgba(255, 90, 77, 0.2);
}

/* ---------- 三间实验室 ---------- */
.report-labs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}

.report-lab {
  display: flex;
  flex-direction: column;
  gap: 13px;
  padding: 20px;
}

.lab-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.lab-titles {
  min-width: 0;
}

.lab-index {
  font-size: 11px;
  letter-spacing: 0.1em;
  color: var(--color-muted);
}

.lab-name {
  margin-top: 2px;
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--color-text);
}

.status {
  flex: none;
  padding: 1px 9px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
}

.status.is-done {
  background: rgba(95, 227, 255, 0.15);
  color: var(--color-cyan);
}

.status.is-doing {
  background: var(--color-gold-soft);
  color: var(--color-gold);
}

.status.is-todo {
  background: var(--surface-soft);
  color: var(--color-muted);
}

.lab-time {
  font-size: 11px;
  color: var(--color-muted);
  font-variant-numeric: tabular-nums;
}

.lab-progress {
  height: 6px;
  border-radius: var(--radius-pill);
  background: rgba(150, 195, 255, 0.14);
  overflow: hidden;
}

.lab-progress__fill {
  display: block;
  height: 100%;
  border-radius: var(--radius-pill);
  background: var(--color-gold);
  transition: width 0.4s var(--ease-out);
}

.lab-progress__fill.is-done {
  background: var(--color-cyan);
}

.lab-steps {
  display: flex;
  flex-direction: column;
  gap: 9px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.lab-steps li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: var(--text-xs);
  line-height: 1.6;
  color: var(--color-muted);
}

.lab-steps li.is-done {
  color: var(--color-text-soft);
}

.step-dot {
  flex: none;
  width: 16px;
  height: 16px;
  margin-top: 1px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--color-line-strong);
  border-radius: 50%;
}

.step-dot svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: transparent;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.lab-steps li.is-done .step-dot {
  border-color: var(--color-cyan-line);
  background: var(--color-cyan-soft);
}

.lab-steps li.is-done .step-dot svg {
  stroke: var(--color-cyan);
}

.step-label {
  flex: 1 1 auto;
  min-width: 0;
}

.step-tag {
  flex: none;
  align-self: flex-start;
  padding: 0 6px;
  border-radius: var(--radius-pill);
  background: var(--surface-soft);
  color: var(--color-muted);
  font-size: 10.5px;
  line-height: 17px;
}

.lab-rules {
  margin-top: 2px;
  padding: 11px 12px;
  border-radius: 12px;
  background: var(--surface-soft);
}

.lab-rules h3 {
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.08em;
  color: var(--color-muted);
}

.lab-rules ul {
  margin: 6px 0 0;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.lab-rules li {
  font-size: var(--text-xs);
  line-height: 1.65;
  color: var(--color-text-soft);
}

.lab-enter {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 6px;
  margin-top: auto;
  padding: 5px 12px;
  border: 1px solid var(--color-cyan-line);
  border-radius: var(--radius-pill);
  color: var(--color-cyan);
  font-size: var(--text-xs);
  white-space: nowrap;
  transition: background-color var(--dur-fast) var(--ease-out);
}

.lab-enter:hover {
  background: var(--color-cyan-soft);
}

.lab-enter svg,
.next-btn svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* ---------- 学习引导 ---------- */
.report-next {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 22px;
}

.next-text {
  flex: 1 1 380px;
  min-width: 0;
}

.next-title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text);
}

.next-desc {
  margin-top: 4px;
  font-size: var(--text-xs);
  line-height: 1.7;
  color: var(--color-muted);
}

.next-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 13px;
  border: 1px solid var(--color-cyan-line);
  border-radius: var(--radius-pill);
  background: var(--color-cyan-soft);
  color: var(--color-cyan);
  font-size: var(--text-xs);
  white-space: nowrap;
}

.next-btn:hover {
  background: rgba(95, 227, 255, 0.22);
}

/* ---------- 响应式 ---------- */
@media (max-width: 1024px) {
  .report-labs {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 720px) {
  .report-page {
    padding: 20px 14px 52px;
  }

  .report-hero {
    padding: 20px;
  }

  .hero-right {
    align-items: flex-start;
    width: 100%;
  }

  .hero-stats {
    flex-wrap: wrap;
  }

  .hero-actions {
    justify-content: flex-start;
  }
}

/* ---------- 打印：白底黑字、去阴影与毛玻璃 ---------- */
@media print {
  .report-page {
    height: auto;
    overflow: visible;
    padding: 0;
  }

  .report-inner {
    max-width: none;
    gap: 14px;
  }

  .no-print {
    display: none !important;
  }

  .report-hero,
  .report-lab,
  .report-next {
    background: #ffffff !important;
    border: 1px solid #d1d5db !important;
    box-shadow: none !important;
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    break-inside: avoid;
  }

  .report-hero::before,
  .report-lab::before,
  .report-next::before {
    display: none;
  }

  .report-labs {
    grid-template-columns: 1fr;
    gap: 12px;
  }

  .report-page,
  .report-page * {
    color: #111827 !important;
  }

  .gauge__track {
    stroke: #e5e7eb !important;
  }

  .gauge__value {
    stroke: #111827 !important;
  }

  .lab-progress,
  .lab-progress__fill,
  .status,
  .lab-rules {
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }

  .lab-progress {
    background: #e5e7eb !important;
  }

  .lab-progress__fill {
    background: #111827 !important;
  }

  .status,
  .step-tag,
  .lab-rules {
    background: #f3f4f6 !important;
    border: 1px solid #d1d5db !important;
  }

  .step-dot {
    border-color: #9ca3af !important;
    background: transparent !important;
  }

  .step-dot svg {
    stroke: #111827 !important;
  }
}
</style>
