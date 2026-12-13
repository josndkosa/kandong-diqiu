<script setup lang="ts">
import { RouterLink } from 'vue-router'
import GlobeCanvas from '@/components/GlobeCanvas.vue'

interface LabEntry {
  /** 序号文案 */
  index: string
  title: string
  to: string
  /** 一句话：你将亲手验证什么 */
  verify: string
}

const labs: LabEntry[] = [
  {
    index: '实验室 1',
    title: '地球运动',
    to: '/lab/earth-motion',
    verify:
      '拖动日期走完一年，验证太阳直射点为什么会在南北回归线之间往返，以及北京夏至昼长为什么会接近 15 小时、冬至只剩 9 小时出头。',
  },
  {
    index: '实验室 2',
    title: '等高线地形',
    to: '/lab/contour',
    verify: '把等高线叠到地形上，验证“等高线越密坡越陡、越疏坡越缓”这条判读规则到底从哪里来。',
  },
  {
    index: '实验室 3',
    title: '大气环流与气候',
    to: '/lab/circulation',
    verify: '转动地球查看气压带、风带与洋流，验证信风和暖流怎样把热量从低纬输送到高纬。',
  },
]

/** 首页地球使用今天的真实日期，晨昏线按今天计算 */
const today = new Date()
</script>

<template>
  <div class="home">
    <!-- 全屏黑底太空：只挂一个地球实例，离开首页随路由卸载 -->
    <div class="home__space">
      <GlobeCanvas hero :date="today" />
    </div>
    <div class="home__shade" aria-hidden="true"></div>

    <main class="home__content">
      <header class="home__head">
        <h1 class="home__title">看懂地球</h1>
        <p class="home__subtitle">高中地理互动实验室</p>
        <p class="home__lead">自己动手验证课本上的地理规律</p>
      </header>

      <nav class="home__labs" aria-label="实验室入口">
        <RouterLink v-for="lab in labs" :key="lab.to" class="entry" :to="lab.to">
          <span class="entry__head">
            <span class="entry__index">{{ lab.index }}</span>
            <span class="entry__title">{{ lab.title }}</span>
            <svg class="entry__arrow" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 8h9M8.6 4.6 12 8l-3.4 3.4" />
            </svg>
          </span>
          <span class="entry__verify">你将亲手验证：{{ lab.verify }}</span>
        </RouterLink>
      </nav>

      <footer class="home__foot">教学示意模型，非真实气象数据</footer>
    </main>
  </div>
</template>

<style scoped>
.home {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: #000;
}

/* ---------- 太空场景 ---------- */
.home__space {
  position: absolute;
  inset: 0;
  z-index: var(--z-canvas);
}

/* 左侧文字区极淡的径向压暗：只压暗文字背后的星点，保证可读 */
.home__shade {
  position: absolute;
  inset: 0;
  z-index: var(--z-overlay);
  pointer-events: none;
  background: radial-gradient(
    ellipse 44% 64% at 19% 50%,
    rgba(0, 0, 0, 0.58),
    rgba(0, 0, 0, 0.3) 52%,
    transparent 78%
  );
}

/* ---------- 左侧文字 ---------- */
.home__content {
  position: absolute;
  z-index: var(--z-header);
  left: clamp(24px, 5vw, 88px);
  top: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  gap: clamp(18px, 3.6vh, 36px);
  width: min(520px, 34vw);
  padding: clamp(20px, 5vh, 56px) 0;
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-width: none;
}

/* 上下各留一份可伸缩空白：内容够短时垂直居中，窗口太矮时从顶部开始滚动 */
.home__content::before,
.home__content::after {
  content: "";
  flex: 1 1 0;
  min-height: 0;
}

.home__content::-webkit-scrollbar {
  display: none;
}

.home__title {
  font-size: clamp(48px, 7.2vw, 104px);
  font-weight: 700;
  line-height: 1.08;
  letter-spacing: 0.06em;
}

.home__subtitle {
  margin-top: var(--space-3);
  font-size: clamp(18px, 1.9vw, 26px);
  letter-spacing: 0.32em;
  color: var(--color-cyan);
}

.home__lead {
  margin-top: var(--space-4);
  font-size: clamp(15px, 1.25vw, 18px);
  letter-spacing: 0.04em;
  color: var(--color-text-soft);
}

/* ---------- 实验室入口 ---------- */
.home__labs {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.entry {
  display: block;
  padding: 14px 18px 14px 20px;
  border: 1px solid rgba(150, 195, 255, 0.22);
  border-radius: var(--radius-md);
  background: rgba(255, 255, 255, 0.025);
  transition:
    transform var(--dur-normal) var(--ease-out),
    border-color var(--dur-normal) var(--ease-out),
    background-color var(--dur-normal) var(--ease-out),
    box-shadow var(--dur-normal) var(--ease-out);
}

.entry:hover,
.entry:focus-visible {
  transform: translateX(6px);
  border-color: var(--color-cyan-line);
  background: rgba(95, 227, 255, 0.08);
  box-shadow:
    0 14px 40px rgba(0, 0, 0, 0.6),
    0 0 0 1px rgba(95, 227, 255, 0.12);
}

.entry__head {
  display: flex;
  align-items: baseline;
  gap: var(--space-3);
}

.entry__index {
  flex: none;
  font-size: var(--text-xs);
  letter-spacing: 0.18em;
  color: var(--color-muted);
  white-space: nowrap;
}

.entry__title {
  font-size: var(--text-xl);
  font-weight: 600;
  letter-spacing: 0.04em;
  white-space: nowrap;
}

.entry__arrow {
  flex: none;
  align-self: center;
  width: 16px;
  height: 16px;
  margin-left: auto;
  fill: none;
  stroke: var(--color-muted);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition:
    transform var(--dur-fast) var(--ease-out),
    stroke var(--dur-fast) var(--ease-out);
}

.entry:hover .entry__arrow,
.entry:focus-visible .entry__arrow {
  transform: translateX(4px);
  stroke: var(--color-cyan);
}

.entry__verify {
  display: block;
  margin-top: 6px;
  font-size: var(--text-sm);
  line-height: 1.75;
  color: var(--color-text-soft);
}

.home__foot {
  font-size: var(--text-xs);
  letter-spacing: 0.08em;
  color: rgba(142, 164, 200, 0.7);
}

/* 中等宽度（768–1100px）：文字栏变窄，标题与内边距相应收紧，避免换行 */
@media (max-width: 1100px) {
  .entry {
    padding: 12px 16px 12px 18px;
  }

  .entry__title {
    font-size: var(--text-lg);
  }
}

/* ---------- 窄屏：地球在上半部，文字与入口在下半部竖排 ---------- */
@media (max-width: 767.98px) {
  .home__shade {
    background: radial-gradient(
      ellipse 92% 50% at 50% 78%,
      rgba(0, 0, 0, 0.6),
      rgba(0, 0, 0, 0.3) 55%,
      transparent 80%
    );
  }

  .home__content {
    left: 0;
    right: 0;
    top: 50%;
    bottom: 0;
    gap: 12px;
    width: auto;
    padding: 6px 20px 14px;
  }

  .home__content::before {
    display: none;
  }

  .home__title {
    font-size: clamp(34px, 10vw, 48px);
  }

  .home__subtitle {
    margin-top: 6px;
    font-size: 16px;
    letter-spacing: 0.24em;
  }

  .home__lead {
    margin-top: 8px;
    font-size: 14px;
  }

  .home__labs {
    gap: 10px;
  }

  .entry {
    padding: 10px 14px 10px 16px;
  }

  .entry:hover,
  .entry:focus-visible {
    transform: none;
  }

  .entry__title {
    font-size: var(--text-lg);
  }

  .entry__verify {
    font-size: 12px;
    line-height: 1.6;
  }
}
</style>
