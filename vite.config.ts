import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  // 使用相对路径，构建产物可直接放在任意静态目录下访问
  base: './',
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    // maplibre-gl 仅在城市空间路由懒加载，单 chunk 体积较大属预期，避免无关体积警告
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        // 把 `.mjs` 资源（MapLibre Worker）统一输出为 `.js`，避免静态托管按 binary/octet-stream 返回导致 Worker 被拒载
        assetFileNames: (assetInfo) => {
          if (assetInfo.names.some((name) => name.endsWith('.mjs'))) {
            return 'assets/[name]-[hash].js'
          }
          return 'assets/[name]-[hash][extname]'
        },
      },
    },
  },
})
