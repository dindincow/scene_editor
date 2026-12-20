<script setup>
import { ref, onMounted, reactive, onBeforeUnmount } from 'vue'
import { listPrefabs, getThumb, deletePrefab, renamePrefab } from '../storage/prefabRepo.js'
import { useUiStore } from '../stores/ui.js'
import { useAssetStore } from '../stores/assets.js'

const ui = useUiStore()
const assets = useAssetStore()
const prefabs = ref([])
const templates = ref([])
const thumbs = reactive({})

async function load() {
  prefabs.value = await listPrefabs('prefab')
  templates.value = await listPrefabs('sceneTemplate')
  for (const p of prefabs.value) {
    if (p.thumbHash && !thumbs[p.thumbHash]) {
      const b = await getThumb(p.thumbHash)
      if (b) thumbs[p.thumbHash] = URL.createObjectURL(b)
    }
  }
}
onMounted(async () => {
  if (!assets.loaded) await assets.load()
  await load()
})
onBeforeUnmount(() => Object.values(thumbs).forEach((u) => URL.revokeObjectURL(u)))

async function rename(p) {
  const name = await ui.prompt('名稱', p.name)
  if (!name) return
  const category = p.kind === 'prefab' ? await ui.prompt('分類', p.category) : null
  await renamePrefab(p.id, name, category || p.category)
  await load()
}
async function remove(p) {
  const ok = await ui.confirm(`刪除「${p.name}」？已放進場景的副本不受影響（各副本彼此獨立）。`, { danger: true, okText: '刪除' })
  if (!ok) return
  await deletePrefab(p.id)
  await load()
}
const assetName = (id) => assets.byId.get(id)?.name || '（缺少素材）'
</script>

<template>
  <div class="page">
    <h2>預製物件</h2>
    <p class="muted">預製物件是可跨專案重用的組合快照（不烘焙成單張圖片）。在編輯器中選取物件按「存為預製物件」建立；拖入場景時會產生新的群組與子件 ID，副本彼此獨立。修改後另存會建立新版本，不追溯覆寫已放置的副本。</p>
    <div class="grid">
      <div v-for="p in prefabs" :key="p.id" class="card item">
        <div class="thumb checker"><img v-if="thumbs[p.thumbHash]" :src="thumbs[p.thumbHash]" alt="" /></div>
        <div class="row"><strong class="grow">{{ p.name }}</strong><span class="badge">v{{ p.version }}</span></div>
        <div class="faint">{{ p.category }} · {{ p.children.length }} 個子件</div>
        <ul class="children">
          <li v-for="c in p.children" :key="c.key">{{ assetName(c.assetId) }} <span class="faint">（{{ c.variant }}，相對 {{ c.dx.toFixed(0) }}, {{ c.dy.toFixed(0) }}）</span></li>
        </ul>
        <div class="row">
          <button class="small" @click="rename(p)">改名／分類</button>
          <button class="small danger" @click="remove(p)">刪除</button>
        </div>
      </div>
      <div v-if="!prefabs.length" class="empty">尚無預製物件</div>
    </div>
    <h2 style="margin-top: 28px">場景模板</h2>
    <p class="muted">場景模板包含背景、尺寸、網格、圖層與佈局，可在「新增場景」時選用。</p>
    <table class="list">
      <tr v-for="t in templates" :key="t.id">
        <td>{{ t.name }}</td>
        <td class="faint">{{ t.doc.size.join('×') }} · {{ t.doc.objects.length }} 物件</td>
        <td><button class="small" @click="rename(t)">改名</button> <button class="small danger" @click="remove(t)">刪除</button></td>
      </tr>
      <tr v-if="!templates.length"><td class="faint">尚無場景模板（可在專案首頁或場景設定中「存為模板」）</td></tr>
    </table>
  </div>
</template>

<style scoped>
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; margin-top: 12px; }
.item { display: flex; flex-direction: column; gap: 6px; }
.thumb { height: 130px; display: flex; align-items: center; justify-content: center; border-radius: 6px; overflow: hidden; }
.thumb img { max-width: 100%; max-height: 100%; }
.children { margin: 0; padding-left: 18px; font-size: 12px; max-height: 110px; overflow: auto; }
</style>
