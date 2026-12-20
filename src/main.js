import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './router.js'
import { setBlobLoader } from './render/imageCache.js'
import { getBlobRecord } from './storage/assetRepo.js'
import { ensureProfiles } from './storage/profileRepo.js'
import './styles/base.css'

setBlobLoader(getBlobRecord)

// 嘗試申請持久儲存，降低瀏覽器自動清除的機率
navigator.storage?.persist?.().catch(() => {})

ensureProfiles().finally(() => {
  const app = createApp(App)
  app.use(createPinia())
  app.use(router)
  app.mount('#app')
})
