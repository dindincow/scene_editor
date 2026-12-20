<script setup>
import { ref, computed } from 'vue'
import Modal from './Modal.vue'
import { importFiles } from '../storage/assetRepo.js'
import { useAssetStore } from '../stores/assets.js'
import { useUiStore } from '../stores/ui.js'

const props = defineProps({ initialFiles: { type: Array, default: () => [] } })
const emit = defineEmits(['close', 'done'])
const assets = useAssetStore()
const ui = useUiStore()

const files = ref([...props.initialFiles])
const category = ref('未分類')
const newCategory = ref('')
const style = ref('')
const setName = ref('')
const tags = ref('')
const autoTrim = ref(true)
const mergeDirections = ref(true)
const baseScale = ref(1)
const results = ref([])
const running = ref(false)
const finished = ref(false)
const dragOver = ref(false)
let controller = null
const input = ref(null)

const stats = computed(() => {
  const s = { added: 0, variant: 0, duplicate: 0, skipped: 0, error: 0, cancelled: 0 }
  for (const r of results.value) if (s[r.status] !== undefined) s[r.status]++
  return s
})

function addFiles(list) {
  const arr = [...list]
  files.value = [...files.value, ...arr]
}
function onDrop(e) {
  dragOver.value = false
  addFiles(e.dataTransfer.files)
}

async function start() {
  if (!files.value.length) return
  if (newCategory.value.trim()) {
    await assets.addCategory(newCategory.value)
    category.value = newCategory.value.split('/').map((s) => s.trim()).filter(Boolean).join('/')
  }
  const scale = Number(baseScale.value)
  if (!(scale > 0 && scale <= 20)) {
    ui.toast('預設比例需介於 0 到 20 之間', 'error')
    return
  }
  running.value = true
  finished.value = false
  controller = new AbortController()
  const tagList = tags.value.split(/[,，\s]+/).filter(Boolean)
  results.value = await importFiles(
    files.value,
    { category: category.value, style: style.value.trim(), setName: setName.value.trim(), tags: tagList, autoTrim: autoTrim.value, mergeDirections: mergeDirections.value, baseScale: scale },
    (r) => (results.value = r.map((x) => ({ ...x }))),
    controller.signal
  )
  running.value = false
  finished.value = true
  await assets.load()
  emit('done', results.value)
}
function cancel() {
  controller?.abort()
}
const statusLabel = { pending: '等待', processing: '處理中', added: '新增', variant: '加入方向', duplicate: '重複', skipped: '跳過', error: '錯誤', cancelled: '已取消' }
</script>

<template>
  <Modal title="匯入素材" width="820px" @close="!running && emit('close')">
    <div
      class="drop checker"
      :class="{ over: dragOver }"
      @dragover.prevent="dragOver = true"
      @dragleave="dragOver = false"
      @drop.prevent="onDrop"
      @click="input.click()"
    >
      <p><strong>拖放圖片到這裡</strong>，或點擊選擇檔案（可多選）</p>
      <p class="faint">接受 PNG、靜態 WebP、JPEG。單檔 ≤ 25 MiB、單邊 ≤ 8192 px、總像素 ≤ 3200 萬。SVG／HTML／腳本一律不執行。</p>
      <p v-if="files.length" class="muted">已選 {{ files.length }} 個檔案</p>
      <input ref="input" type="file" multiple accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" hidden data-testid="import-input" @change="addFiles($event.target.files); $event.target.value = ''" />
    </div>
    <div class="opts">
      <div class="field">
        <label>分類</label>
        <div class="row">
          <select v-model="category" class="grow">
            <option v-for="c in assets.categories" :key="c" :value="c">{{ c }}</option>
          </select>
          <input v-model="newCategory" placeholder="或輸入新分類，如 都市/家具/沙發" class="grow" />
        </div>
      </div>
      <div class="field"><label>風格</label><input v-model="style" placeholder="例：現代、古代" list="style-list" /></div>
      <datalist id="style-list"><option v-for="s in assets.styles" :key="s" :value="s" /></datalist>
      <div class="field"><label>素材集</label><input v-model="setName" placeholder="例：辦公室家具第一批" /></div>
      <div class="field"><label>標籤</label><input v-model="tags" placeholder="以逗號或空白分隔" /></div>
      <div class="field">
        <label>預設比例</label>
        <div class="row">
          <input v-model.number="baseScale" type="number" min="0.05" max="20" step="0.05" style="width: 80px" data-testid="import-scale" />
          <button v-for="s in [0.25, 0.5, 0.75, 1]" :key="s" class="small" :class="{ active: baseScale === s }" @click="baseScale = s">{{ s }}×</button>
          <span class="faint">家具畫得比底圖大時，用這裡統一縮小（之後可在素材庫逐件微調）</span>
        </div>
      </div>
      <label><input v-model="autoTrim" type="checkbox" /> 自動裁去透明邊（非破壞性，可隨時還原原圖）</label>
      <label><input v-model="mergeDirections" type="checkbox" /> 依檔名合併方向圖（如 sofa_front.png + sofa_back.png → 同一素材的正面／背面；支援 _front _back _left _right _ne _se _sw _nw）</label>
    </div>
    <div v-if="results.length" class="results">
      <div class="row stats">
        <span class="badge ok">新增 {{ stats.added }}</span>
        <span class="badge ok">加入方向 {{ stats.variant }}</span>
        <span class="badge">重複 {{ stats.duplicate }}</span>
        <span class="badge warn">跳過 {{ stats.skipped }}</span>
        <span class="badge danger">錯誤 {{ stats.error }}</span>
        <span v-if="stats.cancelled" class="badge">取消 {{ stats.cancelled }}</span>
        <span class="faint">共 {{ results.length }} 檔</span>
      </div>
      <table class="list">
        <tr v-for="(r, i) in results" :key="i" :class="r.status">
          <td class="fname">{{ r.name }}</td>
          <td><span class="badge" :class="{ ok: r.status === 'added' || r.status === 'variant', danger: r.status === 'error', warn: r.status === 'skipped' }">{{ statusLabel[r.status] }}</span></td>
          <td class="muted">{{ r.message }}</td>
        </tr>
      </table>
    </div>
    <template #footer>
      <span v-if="finished" class="muted">匯入完成，可直接關閉或繼續加入檔案。</span>
      <span class="spacer" />
      <button v-if="running" class="danger" @click="cancel">取消未處理佇列</button>
      <button v-else @click="emit('close')">關閉</button>
      <button class="primary" :disabled="running || !files.length" data-testid="start-import" @click="start">{{ running ? '匯入中…' : `開始匯入（${files.length}）` }}</button>
    </template>
  </Modal>
</template>

<style scoped>
.drop { border: 2px dashed var(--line); border-radius: 8px; padding: 18px; text-align: center; cursor: pointer; margin-bottom: 12px; }
.drop.over { border-color: var(--accent); }
.drop p { margin: 4px 0; background: rgba(27,29,34,.75); display: inline-block; padding: 2px 8px; border-radius: 4px; }
.opts { display: flex; flex-direction: column; gap: 4px; }
.opts .field { grid-template-columns: 70px 1fr; }
.results { margin-top: 12px; max-height: 280px; overflow: auto; }
.stats { margin-bottom: 6px; flex-wrap: wrap; }
.fname { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
