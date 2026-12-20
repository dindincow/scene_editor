import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// dev 與 preview 固定使用同一個 origin（127.0.0.1:5173），IndexedDB 資料才能共用
export default defineConfig({
  plugins: [vue()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true },
  test: {
    include: ['tests/unit/**/*.test.js'],
    environment: 'node'
  }
})
