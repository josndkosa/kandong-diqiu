<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'

const route = useRoute()

/** 首页是沉浸式全屏场景：不显示顶部导航，也不显示任何侧边栏 */
const isHome = computed(() => route.name === 'home')

const labs = [
  { to: '/lab/earth-motion', index: '实验室 1', name: '地球运动' },
  { to: '/lab/contour', index: '实验室 2', name: '等高线地形' },
  { to: '/lab/circulation', index: '实验室 3', name: '大气环流与气候' },
] as const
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
  border-bottom: 1px solid var(--color-line-soft);
  background: rgba(5, 9, 20, 0.84);
  -webkit-backdrop-filter: blur(14px);
  backdrop-filter: blur(14px);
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
  gap: var(--space-1);
  margin-left: auto;
}

.topnav__lab {
  display: inline-flex;
  align-items: baseline;
  gap: var(--space-2);
  padding: 6px 12px;
  border: 1px solid transparent;
  border-radius: var(--radius-pill);
  font-size: var(--text-sm);
  color: var(--color-muted);
  white-space: nowrap;
  transition:
    color var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.topnav__lab:hover {
  border-color: var(--color-line);
  color: var(--color-text);
}

.topnav__lab.router-link-exact-active {
  border-color: var(--color-cyan-line);
  background: var(--color-cyan-soft);
  color: var(--color-cyan);
}

.topnav__lab-index {
  font-size: var(--text-xs);
  letter-spacing: 0.08em;
}

@media (max-width: 900px) {
  .topnav__lab-name {
    display: none;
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

  /* 窄屏面板贴底，声明收进面板底部内边距里，不压面板文字 */
  .app__note {
    right: var(--space-5);
    bottom: 20px;
    font-size: 11px;
  }
}
</style>
