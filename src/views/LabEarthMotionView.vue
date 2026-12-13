<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import GlobeCanvas from '@/components/GlobeCanvas.vue'
import type { CityClickPayload } from '@/components/globe/types'
import { formatClock, formatDayLength, formatLatitude } from '@/composables/useSolar'

/** 模型日期：默认今天（后续轮次接入日期滑杆与节气刻度） */
const date = new Date()

const selected = ref<CityClickPayload | null>(null)

function onCityClick(payload: CityClickPayload): void {
  selected.value = payload
}
</script>

<template>
  <div class="lab-page">
    <div class="lab-globe">
      <GlobeCanvas
        :date="date"
        :show-clouds="true"
        :show-graticule="true"
        :show-current="true"
        @city-click="onCityClick"
      />
    </div>

    <aside class="lab-panel glass">
      <RouterLink class="lab-back" to="/">← 返回大厅</RouterLink>
      <h1 class="lab-title">实验室 1 · 地球运动</h1>
      <p class="lab-desc">
        拖动地球旋转、滚轮缩放。点击城市标记，可以看到该城市今天的昼长与此刻的昼夜状态。
      </p>

      <div v-if="selected" class="lab-readout">
        <div class="lab-readout-head">
          <span class="lab-readout-name">{{ selected.city.name }}</span>
          <span class="lab-chip">{{ formatLatitude(selected.city.lat) }}</span>
        </div>
        <p class="lab-readout-line">
          今日昼长 <b>{{ formatDayLength(selected.dayLengthHours) }}</b>
        </p>
        <p class="lab-readout-line">
          此刻 {{ selected.isDaytime ? '白天' : '黑夜' }} · 地方时
          {{ formatClock(selected.localTimeHours) }}
        </p>
        <p class="lab-readout-hint">
          当前太阳直射点：{{ formatLatitude(selected.declination) }}
        </p>
      </div>

      <p class="lab-note">
        本轮只完成工程框架迁移：日期滑杆、节气刻度与播放控件将在后续轮次接入。模型时刻固定为北京时间
        12:00。
      </p>
    </aside>
  </div>
</template>
