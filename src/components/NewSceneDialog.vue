<script setup>
import { ref, computed, onMounted } from 'vue'
import Modal from './Modal.vue'
import { useAssetStore } from '../stores/assets.js'
import { useUiStore } from '../stores/ui.js'
import { listPrefabs } from '../storage/prefabRepo.js'
import { listProfiles } from '../storage/profileRepo.js'
import { importFiles, getAsset } from '../storage/assetRepo.js'
import { createSceneDoc, duplicateSceneDoc } from '../core/scene.js'
import { defaultGrid } from '../core/grid.js'

const props = defineProps({ projectId: String, profileId: String })
const emit = defineEmits(['close', 'create'])
const assets = useAssetStore()
const ui = useUiStore()

const name = ref('新場景')
const source = ref('blank')
const width = ref(1920)
const height = ref(1080)
const gridType = ref('iso')
const bgAssetId = ref('')
const bgMode = ref('original')
const sizeFromBg = ref(true)
const templateId = ref('')
const includeGameData = ref(true)
const templates = ref([])
const profiles = ref([])
const profile = ref(props.profileId || '')
const keyword = ref('')
const fileInput = ref(null)
const busy = ref(false)

onMounted(async () => {
  templates.value = await listPrefabs('sceneTemplate')
  profiles.value = await listProfiles()
  applyProfile()
})

function applyProfile() {
  const p = profiles.value.find((x) => x.id === profile.value)
  if (!p) return
  width.value = p.size[0]
  height.value = p.size[1]
  gridType.value = p.grid.type
}

const bgCandidates = computed(() => {
  const k = keyword.value.trim().toLowerCase()
  return assets.list
    .filter((a) => !a.archived)
    .filter((a) => !k || `${a.name} ${a.tags.join(' ')} ${a.category}`.toLowerCase().includes(k))
    .sort((a, b) => (b.category.includes('底圖') ? 1 : 0) - (a.category.includes('底圖') ? 1 : 0))
    .slice(0, 120)
})

async function importBg(e) {
  const files = [...e.target.files]
  e.target.value = ''
  if (!files.length) return
  busy.value = true
  const res = await importFiles(files, { category: '共用/參考底圖', autoTrim: false, mergeDirections: false })
  busy.value = false
  await assets.load()
  const first = res.find((r) => r.assetId)
  if (first) bgAssetId.value = first.assetId
  const bad = res.filter((r) => r.status === 'error' || r.status === 'skipped')
  if (bad.length) ui.alert('部分檔案未匯入', { details: bad.map((r) => `${r.name}：${r.message}`) })
}

async function create() {
  if (!name.value.trim()) return ui.toast('請輸入場景名稱', 'warn')
  const w = Number(width.value)
  const h = Number(height.value)
  if (!(w > 0 && h > 0 && w <= 16384 && h <= 16384)) return ui.toast('場景尺寸需為 1–16384', 'error')
  const p = profiles.value.find((x) => x.id === profile.value)
  let doc
  if (source.value === 'template') {
    const tpl = templates.value.find((t) => t.id === templateId.value)
    if (!tpl) return ui.toast('請選擇場景模板', 'warn')
    doc = duplicateSceneDoc(tpl.doc, { projectId: props.projectId, name: name.value.trim(), includeGameData: includeGameData.value }).doc
  } else {
    const grid = p && p.grid.type === gridType.value ? { ...p.grid } : defaultGrid(gridType.value, [w, h])
    doc = createSceneDoc({ projectId: props.projectId, name: name.value.trim(), size: [w, h], grid })
    if (source.value === 'background') {
      const a = await getAsset(bgAssetId.value)
      if (!a) return ui.toast('請選擇背景圖', 'warn')
      const vk = a.defaultVariant in a.variants ? a.defaultVariant : Object.keys(a.variants)[0]
      const v = a.variants[vk]
      const crop = v.crop || [0, 0, ...v.size]
      if (sizeFromBg.value && bgMode.value === 'original') doc.size = [crop[2], crop[3]]
      const [W, H] = doc.size
      const s = bgMode.value === 'fit' ? Math.min(W / crop[2], H / crop[3]) : 1
      const bw = crop[2] * s
      const bh = crop[3] * s
      const left = bgMode.value === 'fit' ? (W - bw) / 2 : 0
      const top = bgMode.value === 'fit' ? (H - bh) / 2 : 0
      const anchor = v.anchor || [0.5, 1]
      doc.background = { assetId: a.id, revision: a.revision, variant: vk, x: left + anchor[0] * bw, y: top + anchor[1] * bh, scale: [s, s], opacity: 1, visible: true, locked: true }
      if (doc.grid.type === 'iso') doc.grid.origin = [Math.round(doc.size[0] / 2), doc.grid.origin[1]]
    }
  }
  emit('create', doc)
}
</script>

<template>
  <Modal title="新增場景" width="760px" @close="emit('close')">
    <div class="field"><label>名稱</label><input v-model="name" data-testid="scene-name" /></div>
    <div class="field">
      <label>開始方式</label>
      <div class="row">
        <label><input v-model="source" type="radio" value="blank" /> 空白</label>
        <label><input v-model="source" type="radio" value="background" data-testid="src-bg" /> 背景圖</label>
        <label><input v-model="source" type="radio" value="template" :disabled="!templates.length" /> 場景模板（{{ templates.length }}）</label>
      </div>
    </div>
    <template v-if="source !== 'template'">
      <div class="field">
        <label>美術規格</label>
        <select v-model="profile" @change="applyProfile">
          <option value="">（不套用）</option>
          <option v-for="p in profiles" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </div>
      <div class="field">
        <label>尺寸</label>
        <div class="row">
          <input v-model.number="width" type="number" min="1" style="width: 90px" /> ×
          <input v-model.number="height" type="number" min="1" style="width: 90px" /> px
          <button class="small" @click="(width = 1920), (height = 1080)">1920×1080</button>
          <button class="small" @click="(width = 1280), (height = 720)">1280×720</button>
        </div>
      </div>
      <div class="field">
        <label>網格</label>
        <select v-model="gridType">
          <option value="iso">等角 2:1（128×64）</option>
          <option value="ortho">正交</option>
          <option value="free">自由（不吸附）</option>
        </select>
      </div>
    </template>
    <template v-if="source === 'background'">
      <div class="field">
        <label>擺放方式</label>
        <div class="row">
          <label><input v-model="bgMode" type="radio" value="original" /> 原始尺寸</label>
          <label><input v-model="bgMode" type="radio" value="fit" /> 等比例縮放置中</label>
          <label v-if="bgMode === 'original'"><input v-model="sizeFromBg" type="checkbox" /> 場景尺寸配合背景</label>
        </div>
      </div>
      <div class="row" style="margin-bottom: 8px">
        <input v-model="keyword" placeholder="搜尋素材…" class="grow" />
        <button :disabled="busy" @click="fileInput.click()">{{ busy ? '匯入中…' : '📥 匯入新背景圖' }}</button>
        <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" hidden data-testid="bg-file" @change="importBg" />
      </div>
      <div class="bg-grid">
        <button v-for="a in bgCandidates" :key="a.id" class="bg-item checker" :class="{ active: bgAssetId === a.id }" :title="a.name" @click="bgAssetId = a.id">
          <img :src="assets.thumbUrl(a.variants[a.defaultVariant]?.hash || Object.values(a.variants)[0]?.hash)" alt="" />
          <span>{{ a.name }}</span>
        </button>
        <div v-if="!bgCandidates.length" class="empty">素材庫沒有圖片，請先匯入</div>
      </div>
    </template>
    <template v-if="source === 'template'">
      <div class="field">
        <label>模板</label>
        <select v-model="templateId">
          <option value="" disabled>選擇模板</option>
          <option v-for="t in templates" :key="t.id" :value="t.id">{{ t.name }}</option>
        </select>
      </div>
      <label><input v-model="includeGameData" type="checkbox" /> 帶入 NPC 與事件資料（所有實體皆換新 ID）</label>
    </template>
    <template #footer>
      <button @click="emit('close')">取消</button>
      <button class="primary" data-testid="create-scene" @click="create">建立場景</button>
    </template>
  </Modal>
</template>

<style scoped>
.bg-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 8px; max-height: 300px; overflow: auto; }
.bg-item { flex-direction: column; padding: 4px; height: 110px; justify-content: space-between; }
.bg-item img { max-width: 100%; max-height: 76px; object-fit: contain; }
.bg-item span { font-size: 11px; overflow: hidden; text-overflow: ellipsis; max-width: 100%; background: rgba(0,0,0,.6); padding: 0 3px; border-radius: 3px; }
</style>
