<script setup lang="ts">
import { RouterLink } from 'vue-router'

interface LabCard {
  /** 卡片序号 */
  index: string
  title: string
  to: string
  /** 一句话：你将亲手验证什么 */
  verify: string
  icon: 'globe' | 'contour' | 'wind'
}

const labs: LabCard[] = [
  {
    index: '01',
    title: '地球运动',
    to: '/lab/earth-motion',
    icon: 'globe',
    verify: '拖动日期走完一年，验证太阳直射点为什么会在南北回归线之间往返，以及北京夏至昼长为什么会接近 15 小时、冬至只剩 9 小时出头。',
  },
  {
    index: '02',
    title: '等高线地形',
    to: '/lab/contour',
    icon: 'contour',
    verify: '把等高线叠到地形上，验证“等高线越密坡越陡、越疏坡越缓”这条判读规则到底从哪里来。',
  },
  {
    index: '03',
    title: '大气环流与气候',
    to: '/lab/circulation',
    icon: 'wind',
    verify: '转动地球查看气压带、风带与洋流，验证信风和暖流怎样把热量从低纬输送到高纬。',
  },
]
</script>

<template>
  <div class="home">
    <header class="home-head">
      <p class="home-eyebrow">高中地理 · 互动实验室</p>
      <h1 class="home-title">看懂地球 · 高中地理互动实验室</h1>
      <p class="home-sub">
        把课本上的结论，变成自己动手转出来、算出来的答案。
      </p>
    </header>

    <section class="home-labs" aria-label="实验室列表">
      <article v-for="lab in labs" :key="lab.to" class="card glass">
        <div class="card-head">
          <span class="card-index">{{ lab.index }}</span>
          <span class="card-icon" aria-hidden="true">
            <svg v-if="lab.icon === 'globe'" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="8.4" />
              <ellipse cx="12" cy="12" rx="3.6" ry="8.4" />
              <path d="M3.8 9h16.4M3.8 15h16.4" />
            </svg>
            <svg v-else-if="lab.icon === 'contour'" viewBox="0 0 24 24">
              <ellipse cx="12.4" cy="12" rx="8.6" ry="6.4" />
              <ellipse cx="11.6" cy="12.2" rx="5.6" ry="4.1" />
              <ellipse cx="11" cy="12.4" rx="2.6" ry="1.9" />
            </svg>
            <svg v-else viewBox="0 0 24 24">
              <path d="M3 8.4h11.2a2.6 2.6 0 1 0-2.6-2.6" />
              <path d="M3 13h14.4a2.6 2.6 0 1 1-2.6 2.6" />
              <path d="M3 17.6h7.6" />
            </svg>
          </span>
        </div>

        <h2 class="card-title">{{ lab.title }}</h2>
        <p class="card-verify">
          <span class="card-verify-label">你将亲手验证</span>
          {{ lab.verify }}
        </p>

        <RouterLink class="card-enter" :to="lab.to">
          <span>进入实验室</span>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 8h9M8.6 4.6 12 8l-3.4 3.4" />
          </svg>
        </RouterLink>
      </article>
    </section>

    <footer class="home-foot">
      <span class="home-foot-note">教学示意模型，非真实气象数据</span>
      <RouterLink class="home-foot-link" to="/report">查看实验报告</RouterLink>
    </footer>
  </div>
</template>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--space-6);
  min-height: 100vh;
  min-height: 100dvh;
  max-width: 1180px;
  margin: 0 auto;
  padding: clamp(32px, 7vh, 80px) var(--space-5) var(--space-5);
}

/* ---------- 顶部标题 ---------- */
.home-head {
  position: relative;
  padding-left: var(--space-4);
}

.home-head::before {
  content: "";
  position: absolute;
  left: 0;
  top: 4px;
  bottom: 6px;
  width: 3px;
  border-radius: var(--radius-pill);
  background: linear-gradient(180deg, var(--color-cyan), rgba(95, 227, 255, 0.1));
  box-shadow: 0 0 16px rgba(95, 227, 255, 0.55);
}

.home-eyebrow {
  font-size: var(--text-xs);
  letter-spacing: 0.28em;
  color: var(--color-cyan);
  text-transform: uppercase;
}

.home-title {
  margin-top: var(--space-2);
  font-size: var(--text-3xl);
  font-weight: 600;
  letter-spacing: 0.02em;
  line-height: 1.25;
}

.home-sub {
  margin-top: var(--space-3);
  max-width: 620px;
  font-size: var(--text-base);
  color: var(--color-muted);
  line-height: 1.8;
}

/* ---------- 实验室卡片 ---------- */
.home-labs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-4);
}

.card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-5) var(--space-5) var(--space-4);
  overflow: hidden;
  transition:
    transform var(--dur-normal) var(--ease-out),
    border-color var(--dur-normal) var(--ease-out),
    box-shadow var(--dur-normal) var(--ease-out);
}

.card::after {
  content: "";
  position: absolute;
  inset: -1px;
  border-radius: inherit;
  background: radial-gradient(120% 90% at 78% -10%, rgba(95, 227, 255, 0.16), transparent 58%);
  opacity: 0;
  transition: opacity var(--dur-normal) var(--ease-out);
  pointer-events: none;
}

.card:hover {
  transform: translateY(-4px);
  border-color: rgba(95, 227, 255, 0.34);
  box-shadow:
    0 26px 70px rgba(0, 0, 0, 0.55),
    0 0 0 1px rgba(95, 227, 255, 0.16),
    inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

.card:hover::after {
  opacity: 1;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.card-index {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  letter-spacing: 0.14em;
  color: var(--color-muted);
}

.card-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-line);
  background: var(--color-cyan-soft);
  color: var(--color-cyan);
}

.card-icon svg {
  width: 21px;
  height: 21px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.35;
  stroke-linecap: round;
}

.card-title {
  font-size: var(--text-xl);
  font-weight: 600;
  letter-spacing: 0.02em;
}

.card-verify {
  font-size: var(--text-sm);
  line-height: 1.85;
  color: var(--color-text-soft);
}

.card-verify-label {
  display: block;
  margin-bottom: var(--space-1);
  font-size: var(--text-xs);
  letter-spacing: 0.14em;
  color: rgba(95, 227, 255, 0.72);
}

.card-enter {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  margin-top: auto;
  height: 40px;
  border-radius: var(--radius-md);
  border: 1px solid rgba(95, 227, 255, 0.34);
  background: rgba(95, 227, 255, 0.1);
  color: #dffaff;
  font-size: var(--text-sm);
  transition:
    background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.card-enter svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform var(--dur-fast) var(--ease-out);
}

.card-enter:hover {
  background: rgba(95, 227, 255, 0.2);
  border-color: rgba(95, 227, 255, 0.6);
}

.card-enter:hover svg {
  transform: translateX(3px);
}

/* ---------- 底部 ---------- */
.home-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line-soft);
}

.home-foot-note {
  font-size: var(--text-xs);
  color: rgba(142, 164, 200, 0.78);
  letter-spacing: 0.06em;
}

.home-foot-link {
  font-size: var(--text-xs);
  color: var(--color-muted);
  transition: color var(--dur-fast) var(--ease-out);
}

.home-foot-link:hover {
  color: var(--color-cyan);
}

@media (max-width: 980px) {
  .home-labs {
    grid-template-columns: 1fr;
  }

  .card {
    padding: var(--space-4) var(--space-4) var(--space-4);
  }
}
</style>
