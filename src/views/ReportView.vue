<script setup lang="ts">
import { RouterLink } from 'vue-router'
</script>

<template>
  <div class="lab-page">
    <div class="placeholder-body">
      <RouterLink class="lab-back" to="/">← 返回大厅</RouterLink>
      <h1 class="lab-title">实验报告</h1>
      <p class="lab-desc">
        实验报告还在框架占位阶段：本轮只定义了学习进度的存储结构，报告内容将在后续轮次实现。
      </p>
      <p class="lab-note">
        进度数据存放在浏览器 localStorage（键名 kandong-diqiu:progress:v1），暂未接入任何具体验证步骤。
      </p>
    </div>
  </div>
</template>
