<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { useProgress } from '@/composables/useProgress'
import type { LabId } from '@/composables/useProgress'
import {
  classroomMode,
  initClassroomMode,
  toggleClassroomMode,
} from '@/composables/useClassroomMode'

const route = useRoute()

/** 首页是沉浸式全屏场景：不显示顶部导航，也不显示任何侧边栏 */
const isHome = computed(() => route.name === 'home')

const labs = [
  { to: '/lab/earth-motion', index: '实验室 1', name: '地球运动' },
  { to: '/lab/contour', index: '实验室 2', name: '等高线地形' },
  { to: '/lab/circulation', index: '实验室 3', name: '大气环流与气候' },
] as const

/** 三间实验室的 12 个真实 stepId（与各实验室写入 localStorage 的值逐字一致） */
const LAB_STEPS: Record<LabId, readonly string[]> = {
  'earth-motion': ['solstice-compare', 'rotation-observe', 'obliquity-experiment', 'quiz-passed'],
  contour: ['water-slice', 'features-explore', 'profile-draw', 'challenge-passed'],
  circulation: ['season-shift', 'wind-current-link', 'monsoon-reverse', 'quiz-done'],
}

const { progress } = useProgress()

/** 已完成的验证项总数（上限 12） */
const totalDone = computed(() => {
  let count = 0
  for (const lab of Object.keys(LAB_STEPS) as LabId[]) {
    const completed = progress.value.labs[lab].completedSteps
    count += LAB_STEPS[lab].filter((id) => completed.includes(id)).length
  }
  return Math.min(12, count)
})

onMounted(() => {
  initClassroomMode()
})
</script>

<template>
  <div class="app" :class="isHome ? 'app--home' : 'app--chrome'">
    <header v-if="!isHome" class="topnav">
      <RouterLink class="topnav__home" to="/">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M12.5 8H3.5M7.4 4.2 3.6 8l3.8 3.8" />
        </svg>
        <span>返回首页</span>
      </RouterLink>

      <nav class="topnav__labs" aria-label="实验室切换">
        <RouterLink v-for="lab in labs" :key="lab.to" class="topnav__lab" :to="lab.to">
          <span class="topnav__lab-index">{{ lab.index }}</span>
          <span class="topnav__lab-name">{{ lab.name }}</span>
        </RouterLink>
        <RouterLink class="topnav__lab" to="/lab/urban">城市空间</RouterLink>

        <span class="topnav__sep" aria-hidden="true"></span>

        <RouterLink class="topnav__lab topnav__report" to="/report">
          <span class="topnav__report-text">实验报告</span>
          <span class="topnav__progress" :class="{ 'is-full': totalDone >= 12 }">
            {{ totalDone }}/12
          </span>
        </RouterLink>

        <button
          type="button"
          class="topnav__classroom"
          :class="{ 'is-on': classroomMode }"
          :aria-pressed="classroomMode"
          @click="toggleClassroomMode"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2.3 3.3h11.4v7.1H9.5l1.9 2.5M6.5 10.4l-1.9 2.5" />
            <path d="M5 6.6h6" />
          </svg>
          <span>课堂大字</span>
        </button>
      </nav>
    </header>

    <main class="app__main">
      <RouterView />
    </main>

    <!-- 模拟页底角的常驻声明：不拦截指针，不遮挡交互控件 -->
    <p v-if="!isHome" class="app__note">教学示意模型，非真实气象与海洋数据</p>
  </div>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100%;
}

/* 首页：纯黑全屏，盖住 #app 的深蓝渐变底，页面本身不滚动 */
.app--home {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: #000;
}

.app__main {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
}

/* ---------- 非首页：实验室壳层与底角声明 ---------- */
.app--chrome {
  position: relative;
}

.app__note {
  position: absolute;
  right: var(--space-5);
  bottom: var(--space-3);
  z-index: var(--z-header);
  margin: 0;
  font-size: var(--text-xs);
  letter-spacing: 0.06em;
  color: rgba(142, 164, 200, 0.5);
  pointer-events: none;
}

/* ---------- 实验室顶部导航 ---------- */
.topnav {
  position: relative;
  z-index: var(--z-header);
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 20px;
  min-height: 52px;
  padding: 8px var(--space-5);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  background: rgba(5, 9, 18, 0.72);
  -webkit-backdrop-filter: blur(14px) saturate(140%);
  backdrop-filter: blur(14px) saturate(140%);
}

.topnav__home {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  color: var(--color-muted);
  white-space: nowrap;
  transition: color var(--dur-fast) var(--ease-out);
}

.topnav__home:hover {
  color: var(--color-cyan);
}

.topnav__home svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.topnav__labs {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  margin-left: auto;
}

.topnav__lab {
  display: inline-flex;
  align-items: baseline;
  gap: var(--space-2);
  padding: 6px 10px;
  border-radius: var(--radius-pill);
  font-size: var(--text-sm);
  color: var(--color-muted);
  white-space: nowrap;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.topnav__lab:hover {
  background: var(--surface-soft);
  color: var(--color-text);
}

.topnav__lab.router-link-exact-active {
  background: rgba(95, 227, 255, 0.13);
  color: var(--color-cyan);
}

.topnav__lab-index {
  font-size: var(--text-xs);
  letter-spacing: 0.08em;
}

/* ---------- 分隔线 / 报告入口 / 课堂大字 ---------- */
.topnav__sep {
  align-self: center;
  width: 1px;
  height: 18px;
  margin: 0 4px;
  background: rgba(255, 255, 255, 0.1);
}

.topnav__report {
  gap: var(--space-2);
}

.topnav__progress {
  padding: 0 7px;
  border-radius: var(--radius-pill);
  background: var(--surface-soft);
  color: var(--color-muted);
  font-size: var(--text-xs);
  line-height: 17px;
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.topnav__progress.is-full {
  background: rgba(95, 227, 255, 0.16);
  color: var(--color-cyan);
}

.topnav__classroom {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border: 1px solid transparent;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--color-muted);
  font-size: var(--text-sm);
  white-space: nowrap;
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.topnav__classroom:hover {
  background: var(--surface-soft);
  color: var(--color-text);
}

.topnav__classroom.is-on {
  background: rgba(95, 227, 255, 0.14);
  color: var(--color-cyan);
}

.topnav__classroom svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (max-width: 900px) {
  .topnav__lab-name {
    display: none;
  }

  .topnav__classroom {
    padding: 5px 9px;
  }

  .topnav__sep {
    margin: 0 2px;
  }
}

@media (max-width: 720px) {
  .topnav {
    gap: 4px 12px;
    padding: 8px var(--space-4);
  }

  .topnav__lab {
    padding: 6px 10px;
  }

  /* 窄屏按钮收紧成纯图标 */
  .topnav__classroom {
    padding: 6px 9px;
  }

  .topnav__classroom span {
    display: none;
  }

  /* 窄屏面板贴底，声明收进面板底部内边距里，不压面板文字 */
  .app__note {
    right: var(--space-5);
    bottom: 20px;
    font-size: 11px;
  }
}
</style>
