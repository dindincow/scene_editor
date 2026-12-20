<script setup>
import { ref, onMounted, computed } from 'vue'
import { useAssetStore } from '../stores/assets.js'
import { useUiStore } from '../stores/ui.js'
import { getAsset, saveAsset, setArchived, updateVariantGeometry } from '../storage/assetRepo.js'
import { getSetting } from '../storage/db.js'
import AssetFilterBar from '../components/AssetFilterBar.vue'
import VirtualAssetGrid from '../components/VirtualAssetGrid.vue'
import ImportDialog from '../components/ImportDialog.vue'
import AssetDetail from '../components/AssetDetail.vue'
import { LICENSE_VALUES } from '../core/categories.js'
import { ensureDefaultAssets } from '../demo/defaultAssets.js'

const assets = useAssetStore()
const ui = useUiStore()
const selected = ref([])
const size = ref(110)
const showImport = ref(false)
const droppedFiles = ref([])
const pageDrag = ref(false)
const batch = ref({ addTags: '', removeTags: '', category: '', style: '', commercial: '', resale: '' })
const batchScale = ref(0.5)

// 批次設定基準比例：已被場景引用的素材會建立新版本，既有場景外觀不變
async function restoreDefaults() {
  const r = await ensureDefaultAssets({ force: true })
  await assets.load()
  ui.toast(r.errors.length ? `預設素材：${r.errors.join('；')}` : r.added ? `已加入 ${r.added} 項預設素材` : '預設素材都已在素材庫中', r.errors.length ? 'error' : 'ok', 5000)
}

async function applyBatchScale() {
  const s = Number(batchScale.value)
  if (!(s > 0 && s <= 20)) return ui.toast('比例需介於 0 到 20 之間', 'error')
  let newRevs = 0
  for (const id of selected.value) {
    const a = await getAsset(id)
    if (!a) continue
    for (const dir of Object.keys(a.variants)) {
      const r = await updateVariantGeometry(id, dir, { baseScale: s })
      if (r.newRevision) newRevs++
    }
    assets.invalidateVersions(id)
  }
  await assets.load()
  ui.toast(`已將 ${selected.value.length} 項素材的基準比例設為 ${s}×${newRevs ? `（${newRevs} 個方向因已被使用而建立新版本，可在編輯器「套用新版」）` : ''}`, 'ok', 6000)
}

onMounted(async () => {
  await assets.load()
  await assets.refreshUsage(await getSetting('lastProjectId'))
  assets.checkMissingImages()
})

function pick(a, e) {
  if (e.shiftKey || e.ctrlKey || e.metaKey) {
    selected.value = selected.value.includes(a.id) ? selected.value.filter((x) => x !== a.id) : [...selected.value, a.id]
  } else selected.value = [a.id]
}
function selectAllFiltered() {
  selected.value = assets.filtered.map((a) => a.id)
}
function onPageDrop(e) {
  pageDrag.value = false
  const files = [...e.dataTransfer.files]
  if (!files.length) return
  droppedFiles.value = files
  showImport.value = true
}
function onImportDone(results) {
  const ids = results.filter((r) => r.assetId).map((r) => r.assetId)
  if (ids.length) selected.value = [...new Set(ids)]
}
function closeImport() {
  showImport.value = false
  droppedFiles.value = []
}

const total = computed(() => assets.list.filter((a) => !a.archived).length)

async function applyBatch() {
  const b = batch.value
  const add = b.addTags.split(/[,，]+/).map((s) => s.trim()).filter(Boolean)
  const rem = b.removeTags.split(/[,，]+/).map((s) => s.trim()).filter(Boolean)
  for (const id of selected.value) {
    const a = await getAsset(id)
    if (!a) continue
    a.tags = [...new Set([...a.tags.filter((t) => !rem.includes(t)), ...add])]
    if (b.category) a.category = b.category
    if (b.style) a.style = b.style
    if (b.commercial) a.license.commercial = b.commercial
    if (b.resale) a.license.resale = b.resale
    await saveAsset(a)
  }
  if (b.category) await assets.addCategory(b.category)
  await assets.load()
  batch.value = { addTags: '', removeTags: '', category: '', style: '', commercial: '', resale: '' }
  ui.toast(`已批次更新 ${selected.value.length} 項素材`, 'ok')
}

async function batchArchive(flag) {
  for (const id of selected.value) await setArchived(id, flag)
  await assets.load()
  ui.toast(flag ? '已封存所選素材' : '已取消封存', 'ok')
}

async function batchCalibrated() {
  for (const id of selected.value) {
    const a = await getAsset(id)
    a.needsCalibration = false
    await saveAsset(a)
  }
  await assets.load()
  ui.toast('已標記為校準完成', 'ok')
}
</script>

<template>
  <div class="library" @dragover.prevent="pageDrag = true" @dragleave.self="pageDrag = false" @drop.prevent="onPageDrop">
    <section class="center">
      <div class="toolbar row">
        <h2>素材庫</h2>
        <span class="muted">共 {{ total }} 項，顯示 {{ assets.filtered.length }} 項</span>
        <span class="spacer" />
        <label class="faint">縮圖</label>
        <input v-model.number="size" type="range" min="64" max="192" step="8" aria-label="縮圖大小" />
        <button @click="selectAllFiltered">全選結果</button>
        <button class="primary" data-testid="open-import" @click="showImport = true">📥 匯入素材</button>
        <button title="重新加入內建的預設素材（辦公室底圖、接待櫃檯、沙發、扶手椅）" data-testid="restore-defaults" @click="restoreDefaults">還原預設素材</button>
      </div>
      <AssetFilterBar />
      <VirtualAssetGrid :items="assets.filtered" :size="size" :selected="selected" @pick="pick" @favorite="(a) => assets.toggleFavorite(a.id)" />
      <div v-if="pageDrag" class="drop-hint">放開以匯入圖片</div>
    </section>
    <aside class="side panel scroll">
      <AssetDetail v-if="selected.length === 1" :key="selected[0]" :asset-id="selected[0]" @deleted="selected = []" />
      <div v-else-if="selected.length > 1" class="col">
        <h3>批次編輯（{{ selected.length }} 項）</h3>
        <div class="field"><label>加入標籤</label><input v-model="batch.addTags" placeholder="逗號分隔" /></div>
        <div class="field"><label>移除標籤</label><input v-model="batch.removeTags" placeholder="逗號分隔" /></div>
        <div class="field">
          <label>分類</label>
          <input v-model="batch.category" list="batch-cats" placeholder="不變更" />
          <datalist id="batch-cats"><option v-for="c in assets.categories" :key="c" :value="c" /></datalist>
        </div>
        <div class="field"><label>風格</label><input v-model="batch.style" placeholder="不變更" /></div>
        <div class="field"><label>可商用</label>
          <select v-model="batch.commercial"><option value="">不變更</option><option v-for="(l, k) in LICENSE_VALUES" :key="k" :value="k">{{ l }}</option></select>
        </div>
        <div class="field"><label>可轉售</label>
          <select v-model="batch.resale"><option value="">不變更</option><option v-for="(l, k) in LICENSE_VALUES" :key="k" :value="k">{{ l }}</option></select>
        </div>
        <button class="primary" @click="applyBatch">套用批次變更</button>
        <div class="field">
          <label>基準比例</label>
          <div class="row">
            <input v-model.number="batchScale" type="number" min="0.05" max="20" step="0.05" style="width: 70px" />
            <button class="small" @click="applyBatchScale">套用到所選</button>
          </div>
        </div>
        <p class="faint">基準比例決定素材放進場景時的預設顯示大小（例：家具畫得是底圖的兩倍大，就設 0.5）。</p>
        <div class="row wrap">
          <button @click="batchCalibrated">標記已校準</button>
          <button @click="batchArchive(true)">封存</button>
          <button @click="batchArchive(false)">取消封存</button>
        </div>
      </div>
      <div v-else class="empty">
        點選素材以檢視與編輯；按住 Shift／Ctrl 可多選做批次修改。<br /><br />可直接把圖片拖進這個頁面匯入。
      </div>
    </aside>
    <ImportDialog v-if="showImport" :initial-files="droppedFiles" @close="closeImport" @done="onImportDone" />
  </div>
</template>

<style scoped>
.library { display: flex; flex: 1; min-height: 0; gap: 12px; padding: 12px; position: relative; }
.center { flex: 1; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.side { width: 380px; padding: 14px; }
.drop-hint { position: absolute; inset: 12px; border: 3px dashed var(--accent); background: rgba(45,67,115,.4); display: flex; align-items: center; justify-content: center; font-size: 22px; pointer-events: none; border-radius: 10px; }
.field { grid-template-columns: 80px 1fr; }
</style>
