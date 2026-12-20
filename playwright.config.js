import { defineConfig } from '@playwright/test'

// 端對端測試使用正式建置（vite build + preview），獨立埠 5174，不影響日常使用的 5173 資料
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5174',
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    screenshot: 'only-on-failure'
  },
  webServer: {
    command: 'npx vite build && npx vite preview --port 5174 --strictPort',
    url: 'http://127.0.0.1:5174',
    reuseExistingServer: false,
    timeout: 120_000
  }
})
