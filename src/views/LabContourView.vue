<script setup lang="ts">
import { RouterLink } from 'vue-router'
</script>

<template>
  <div class="lab-page">
    <div class="placeholder-body">
      <RouterLink class="lab-back" to="/">← 返回大厅</RouterLink>
      <h1 class="lab-title">实验室 2 · 等高线地形</h1>
      <p class="lab-desc">
        这个实验室还在框架占位阶段：等高线地形与坡度验证的具体功能会在后续轮次实现，本轮不提供可交互内容。
      </p>
      <p class="lab-note">
        如果你是从首页进入的，说明路由与页面骨架已经就位，只是功能尚未接入。
      </p>
    </div>
  </div>
</template>
