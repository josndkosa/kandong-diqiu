<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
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

/* ================= 入口卡片 3D 倾斜 ================= */

/** 最大倾斜角（度），硬上限 6°，保证不夸张 */
const TILT_MAX_DEG = 6
/** 窄屏断点，与样式里的 768px 保持一致 */
const TILT_MIN_WIDTH = 768

/** 当前环境是否允许倾斜：宽屏 + 精细指针 + 未开启减少动效 */
const tiltEnabled = ref(false)

let mqHover: MediaQueryList | null = null
let mqReducedMotion: MediaQueryList | null = null

function refreshTiltPreference(): void {
  tiltEnabled.value =
    window.innerWidth >= TILT_MIN_WIDTH &&
    mqHover?.matches === true &&
    mqReducedMotion?.matches === false
}

const clampUnit = (value: number): number => Math.min(1, Math.max(-1, value))

/** 指针在卡片内的相对位置 → 绕 X / Y 轴倾斜，最大 6° */
function onEntryMove(event: PointerEvent): void {
  if (!tiltEnabled.value) return
  const el = event.currentTarget as HTMLElement | null
  if (!el) return
  const rect = el.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return
  const px = clampUnit(((event.clientX - rect.left) / rect.width) * 2 - 1)
  const py = clampUnit(((event.clientY - rect.top) / rect.height) * 2 - 1)
  el.style.setProperty('--tilt-x', `${(-py * TILT_MAX_DEG).toFixed(2)}deg`)
  el.style.setProperty('--tilt-y', `${(px * TILT_MAX_DEG).toFixed(2)}deg`)
  // 高光跟随指针
  el.style.setProperty('--mx', `${(((px + 1) / 2) * 100).toFixed(1)}%`)
  el.style.setProperty('--my', `${(((py + 1) / 2) * 100).toFixed(1)}%`)
  el.classList.add('is-tilting')
}

function onEntryLeave(event: PointerEvent): void {
  const el = event.currentTarget as HTMLElement | null
  if (!el) return
  el.classList.remove('is-tilting')
  el.style.setProperty('--tilt-x', '0deg')
  el.style.setProperty('--tilt-y', '0deg')
}

const mediaCleanups: Array<() => void> = []

onMounted(() => {
  mqHover = window.matchMedia('(hover: hover) and (pointer: fine)')
  mqReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const onChange = (): void => refreshTiltPreference()
  mqHover.addEventListener('change', onChange)
  mqReducedMotion.addEventListener('change', onChange)
  window.addEventListener('resize', onChange)
  refreshTiltPreference()
  mediaCleanups.push(
    () => mqHover?.removeEventListener('change', onChange),
    () => mqReducedMotion?.removeEventListener('change', onChange),
    () => window.removeEventListener('resize', onChange),
  )
})

onBeforeUnmount(() => {
  for (const cleanup of mediaCleanups) cleanup()
  mediaCleanups.length = 0
})
</script>

<template>
  <div class="home">
    <!-- 全屏黑底太空：只挂一个地球实例，离开首页随路由卸载 -->
    <div class="home__space">
      <GlobeCanvas hero :date="today" />
    </div>
    <div class="home__shade" aria-hidden="true"></div>

    <section class="home__content">
      <header class="home__head">
        <h1 class="home__title">看懂地球</h1>
        <p class="home__subtitle">高中地理互动实验室</p>
        <p class="home__lead">自己动手验证课本上的地理规律</p>
      </header>

      <nav class="home__labs" aria-label="实验室入口">
        <RouterLink
          v-for="lab in labs"
          :key="lab.to"
          class="entry"
          :class="{ 'entry--tiltable': tiltEnabled }"
          :to="lab.to"
          @pointermove="onEntryMove"
          @pointerleave="onEntryLeave"
        >
          <span class="entry__head">
            <span class="entry__index">{{ lab.index }}</span>
            <span class="entry__title">{{ lab.title }}</span>
            <svg class="entry__arrow" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 8h9M8.6 4.6 12 8l-3.4 3.4" />
            </svg>
          </span>
          <span class="entry__verify">
            <span class="entry__verify-tag">你将亲手验证</span>{{ lab.verify }}
          </span>
        </RouterLink>
      </nav>

      <footer class="home__foot">教学示意模型，非真实气象数据</footer>
    </section>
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

/* ---------- 首屏入场：标题 → 副标题与导语 → 三张卡片，依次淡入微上浮 ---------- */
@keyframes home-rise {
  from {
    opacity: 0;
    translate: 0 14px;
  }

  to {
    opacity: 1;
    translate: 0 0;
  }
}

.home__title {
  font-size: clamp(48px, 7.2vw, 104px);
  font-weight: 700;
  line-height: 1.08;
  letter-spacing: 0.06em;
  animation: home-rise 0.4s var(--ease-out) backwards;
}

.home__subtitle {
  margin-top: var(--space-3);
  font-size: clamp(18px, 1.9vw, 26px);
  letter-spacing: 0.32em;
  color: var(--color-cyan);
  animation: home-rise 0.4s var(--ease-out) 0.07s backwards;
}

.home__lead {
  margin-top: var(--space-4);
  font-size: clamp(15px, 1.25vw, 18px);
  letter-spacing: 0.04em;
  color: var(--color-text-soft);
  animation: home-rise 0.4s var(--ease-out) 0.07s backwards;
}

/* ---------- 实验室入口 ---------- */
.home__labs {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.entry {
  /* 3D 倾斜与悬停位移都用变量驱动：倾斜角由 JS 写入，悬停位移由 CSS 写入 */
  --tilt-x: 0deg;
  --tilt-y: 0deg;
  --entry-tx: 0px;
  --mx: 50%;
  --my: 50%;
  position: relative;
  display: block;
  padding: 16px 20px;
  border: 1px solid rgba(255, 255, 255, 0.055);
  border-radius: var(--radius-lg);
  /* 黑曜石柔雾底：压住卡片背后的亮星，同时保持通透 */
  background-color: rgba(6, 12, 26, 0.5);
  background-image: linear-gradient(180deg, rgba(14, 22, 40, 0.56), rgba(7, 12, 24, 0.64));
  -webkit-backdrop-filter: blur(18px) saturate(140%);
  backdrop-filter: blur(18px) saturate(140%);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.38);
  overflow: hidden;
  transform: perspective(900px) rotateX(var(--tilt-x)) rotateY(var(--tilt-y))
    translateX(var(--entry-tx));
  transition:
    transform var(--dur-normal) var(--ease-out),
    border-color var(--dur-normal) var(--ease-out),
    background-color var(--dur-normal) var(--ease-out),
    box-shadow var(--dur-normal) var(--ease-out);
  /* 入场用 translate / opacity，不覆盖上面的 transform（倾斜与悬停位移照常生效） */
  animation: home-rise 0.4s var(--ease-out) backwards;
}

/* 顶部左右渐隐的一线玻璃柔光：悬停时向两侧展开并亮成青色微光 */
.entry::before {
  content: "";
  position: absolute;
  left: 26%;
  right: 26%;
  top: 0;
  height: 1px;
  background: var(--hairline-top);
  pointer-events: none;
  transition:
    left var(--dur-normal) var(--ease-out),
    right var(--dur-normal) var(--ease-out),
    background var(--dur-normal) var(--ease-out);
}

.entry:nth-child(1) {
  animation-delay: 0.14s;
}

.entry:nth-child(2) {
  animation-delay: 0.21s;
}

.entry:nth-child(3) {
  animation-delay: 0.28s;
}

/* 跟随指针的极淡青色高光，避免倾斜时卡片显得扁平 */
.entry::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0;
  background: radial-gradient(
    220px circle at var(--mx) var(--my),
    rgba(95, 227, 255, 0.16),
    transparent 70%
  );
  transition: opacity var(--dur-normal) var(--ease-out);
}

.entry--tiltable:hover::after {
  opacity: 1;
}

.entry--tiltable {
  will-change: transform;
}

/* 倾斜时用短过渡，跟手；离开卡片后回到基类的 0.28s，平滑复位 */
.entry--tiltable.is-tilting {
  transition:
    transform 90ms linear,
    border-color var(--dur-normal) var(--ease-out),
    background-color var(--dur-normal) var(--ease-out),
    box-shadow var(--dur-normal) var(--ease-out);
}

.entry:hover,
.entry:focus-visible {
  --entry-tx: 6px;
  border-color: rgba(255, 255, 255, 0.13);
  background-color: rgba(18, 33, 56, 0.55);
  box-shadow:
    0 18px 44px rgba(0, 0, 0, 0.55),
    0 0 0 1px rgba(95, 227, 255, 0.1);
}

.entry:hover::before,
.entry:focus-visible::before {
  left: 8%;
  right: 8%;
  background: linear-gradient(90deg, transparent, rgba(95, 227, 255, 0.62), transparent);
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

/* “你将亲手验证”前缀：不用小框，只做浅青色微高亮 + 一根极细分隔线 */
.entry__verify-tag {
  display: inline-block;
  margin-right: 9px;
  padding-right: 9px;
  border-right: 1px solid rgba(255, 255, 255, 0.12);
  color: #8fe7ff;
  font-size: 11px;
  line-height: 18px;
  letter-spacing: 0.1em;
  vertical-align: 1px;
  white-space: nowrap;
}

.home__foot {
  font-size: var(--text-xs);
  letter-spacing: 0.08em;
  color: rgba(142, 164, 200, 0.7);
}

/* 减少动效：跳过入场动画与顶部柔光线的展开过渡，直接完整展示 */
@media (prefers-reduced-motion: reduce) {
  .home__title,
  .home__subtitle,
  .home__lead,
  .entry {
    animation: none;
  }

  .entry::before {
    transition: none;
  }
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
    --entry-tx: 0px;
  }

  /* 窄屏不做 3D 倾斜（JS 已禁用），这里再兜底清掉残留角度 */
  .entry {
    --tilt-x: 0deg;
    --tilt-y: 0deg;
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
