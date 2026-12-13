<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import GlobeCanvas from '@/components/GlobeCanvas.vue'
import type { CurrentClickPayload } from '@/components/globe/types'

const date = new Date()

const selected = ref<CurrentClickPayload | null>(null)

function onCurrentClick(payload: CurrentClickPayload): void {
  selected.value = payload
}
</script>

<template>
  <div class="lab-page">
    <div class="lab-globe">
      <GlobeCanvas
        :date="date"
        :show-clouds="true"
        :show-graticule="false"
        :show-winds="true"
        :show-current="true"
        @current-click="onCurrentClick"
      />
    </div>

    <aside class="lab-panel glass">
      <RouterLink class="lab-back" to="/">← 返回大厅</RouterLink>
      <h1 class="lab-title">实验室 3 · 大气环流与气候</h1>
      <p class="lab-desc">
        拖动地球查看信风示意与黑潮。点击暖流，可以看到它对沿岸气候的影响。
      </p>

      <div v-if="selected" class="lab-readout">
        <div class="lab-readout-head">
          <span class="lab-readout-name">{{ selected.current.name }}</span>
          <span class="lab-chip lab-chip--red">
            {{ selected.current.kind === 'warm' ? '暖流' : '寒流' }}
          </span>
        </div>
        <p class="lab-readout-line">{{ selected.current.summary }}</p>
        <p class="lab-readout-line">{{ selected.current.climateEffect }}</p>
      </div>

      <p class="lab-note">
        本轮只完成工程框架迁移：气压带、风带与气候类型的完整图层会在后续轮次接入。洋流数据目前只录入了已核准的黑潮。
      </p>
    </aside>
  </div>
</template>
