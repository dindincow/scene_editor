<script setup>
import { ref, watch, computed, onBeforeUnmount } from 'vue'
import * as repo from '../storage/assetRepo.js'
import { useAssetStore } from '../stores/assets.js'
import { useUiStore } from '../stores/ui.js'
import { DIRECTIONS, DIRECTION_LABELS, ACTIONS, ACTION_LABELS, joinVariant, variantLabel } from '../core/transform.js'
import { LICENSE_VALUES } from '../core/categories.js'
import { decodeBlob, alphaBounds } from '../io/imageTools.js'
import { deepClone } from '../core/id.js'

const props = defineProps({ assetId: String })
const emit = defineEmits(['deleted'])
const assets = useAssetStore()
const ui = useUiStore()

const form = ref(null)
const dir = ref('')
const fullUrl = ref('')
const imgSize = ref([0, 0])
const geo = ref(null)
const refs = ref([])
const tagsText = ref('')
const aliasText = ref('')
const addDir = ref('NE')
const addAction = ref('stand')
const addKey = computed(() => joinVariant(addAction.value, addDir.value))
const fileReplace = ref(null)
const fileAdd = ref(null)
const previewBox = ref(null)

async function load() {
  const a = await repo.getAsset(props.assetId)
  if (!a) {
    form.value = null
    return
  }
  form.value = deepClone(a)
  tagsText.value = a.tags.join(', ')
  aliasText.value = a.aliases.join(', ')
  if (!a.variants[dir.value]) dir.value = a.defaultVariant in a.variants ? a.defaultVariant : Object.keys(a.variants)[0]
  await loadVariant()
  refs.value = await repo.findReferences(a.id)
}

async function loadVariant() {
  if (fullUrl.value) URL.revokeObjectURL(fullUrl.value)
  fullUrl.value = ''
  const v = form.value?.variants[dir.value]
  if (!v) return
  geo.value = { anchor: [...v.anchor], crop: [...(v.crop || [0, 0, ...v.size])], baseScale: v.baseScale || 1 }
  imgSize.value = v.size
  const rec = await repo.getBlobRecord(v.hash)
  if (rec) fullUrl.value = URL.createObjectURL(rec.blob)
}

watch(() => props.assetId, load, { immediate: true })
watch(dir, loadVariant)
onBeforeUnmount(() => fullUrl.value && URL.revokeObjectURL(fullUrl.value))

const previewScale = computed(() => {
  const [w, h] = imgSize.value
  return w && h ? Math.min(300 / w, 260 / h, 4) : 1
})
const cropStyle = computed(() => {
  if (!geo.value) return {}
  const s = previewScale.value
  const [x, y, w, h] = geo.value.crop
  return { left: x * s + 'px', top: y * s + 'px', width: w * s + 'px', height: h * s + 'px' }
})
const anchorStyle = computed(() => {
  if (!geo.value) return {}
  const s = previewScale.value
  const [x, y, w, h] = geo.value.crop
  return { left: (x + geo.value.anchor[0] * w) * s + 'px', top: (y + geo.value.anchor[1] * h) * s + 'px' }
})

function onPreviewClick(e) {
  const rect = previewBox.value.getBoundingClientRect()
  const s = previewScale.value
  const px = (e.clientX - rect.left) / s
  const py = (e.clientY - rect.top) / s
  const [x, y, w, h] = geo.value.crop
  geo.value.anchor = [round3((px - x) / w), round3((py - y) / h)]
}
const round3 = (n) => Math.round(n * 1000) / 1000

async function trim() {
  const v = form.value.variants[dir.value]
  const rec = await repo.getBlobRecord(v.hash)
  const bmp = await decodeBlob(rec.blob)
  geo.value.crop = alphaBounds(bmp)
  bmp.close?.()
}
function restoreCrop() {
  geo.value.crop = [0, 0, ...imgSize.value]
}

async function saveGeometry() {
  const a = geo.value.anchor.map(Number)
  const bs = Number(geo.value.baseScale)
  if (!a.every(Number.isFinite) || !(bs > 0)) return ui.toast('錨點或基準比例無效', 'error')
  const { newRevision } = await repo.updateVariantGeometry(props.assetId, dir.value, { anchor: a, crop: geo.value.crop.map(Number), baseScale: bs })
  await afterChange()
  ui.toast(newRevision ? '目前版本已被場景引用，已建立新版本；既有場景外觀不變，可在編輯器對所選物件「套用新版」' : '已更新方向圖幾何', 'ok', 6000)
}

async function saveMeta() {
  const f = form.value
  if (!f.name.trim()) return ui.toast('名稱不可空白', 'warn')
  f.tags = tagsText.value.split(/[,，]+/).map((s) => s.trim()).filter(Boolean)
  f.aliases = aliasText.value.split(/[,，]+/).map((s) => s.trim()).filter(Boolean)
  const current = await repo.getAsset(f.id)
  // 只更新中繼資料，方向圖與版本以資料庫為準
  const merged = { ...current, ...deepClone(f), variants: current.variants, revision: current.revision }
  await assets.update(merged)
  await assets.addCategory(f.category)
  ui.toast('已儲存素材資料', 'ok')
}

async function afterChange() {
  assets.invalidateVersions(props.assetId)
  await assets.reloadOne(props.assetId)
  await load()
}

async function onReplace(e) {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  try {
    const before = await repo.findReferences(props.assetId)
    await repo.replaceVariantImage(props.assetId, dir.value, file)
    await afterChange()
    ui.alert(`已建立第 ${form.value.revision} 版。既有場景固定使用舊版本，外觀不變。`, {
      title: '已替換原圖',
      details: before.length ? ['以下位置仍使用舊版，可在編輯器中選取物件後按「套用新版」：', ...before.map((r) => r.label)] : []
    })
  } catch (err) {
    ui.alert(`替換失敗：${err.message}`)
  }
}

async function onAddVariant(e) {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  try {
    await repo.addVariantFromFile(props.assetId, addKey.value, file)
    dir.value = addKey.value
    await afterChange()
    ui.toast(`已加入 ${variantLabel(addKey.value)} 方向圖`, 'ok')
  } catch (err) {
    ui.alert(`加入失敗：${err.message}`)
  }
}

async function removeVariant() {
  const ok = await ui.confirm(`移除 ${variantLabel(dir.value)} 方向圖？若已被引用，會建立新版本，舊場景不受影響。`, { danger: true, okText: '移除' })
  if (!ok) return
  try {
    await repo.removeVariant(props.assetId, dir.value)
    dir.value = ''
    await afterChange()
  } catch (err) {
    ui.toast(err.message, 'error')
  }
}

async function setDefault() {
  const a = await repo.getAsset(props.assetId)
  a.defaultVariant = dir.value
  await assets.update(a)
  await load()
}

async function toggleArchive() {
  await repo.setArchived(props.assetId, !form.value.archived)
  await afterChange()
}

async function remove() {
  const res = await repo.deleteAsset(props.assetId)
  if (!res.ok) {
    ui.alert('此素材仍被使用，無法刪除。請先在這些位置替換或移除，或改用「封存」。', { title: '刪除受阻', details: res.refs.map((r) => `${r.label}（${r.count} 處）`) })
    return
  }
  const ok = true
  if (ok) {
    await assets.load()
    emit('deleted')
    ui.toast('已刪除素材', 'ok')
  }
}

async function confirmRemove() {
  const ok = await ui.confirm(`永久刪除素材「${form.value.name}」及其所有版本？`, { danger: true, okText: '刪除' })
  if (ok) remove()
}
</script>

<template>
  <div v-if="form" class="detail">
    <div class="row">
      <h3 class="grow">{{ form.name }}</h3>
      <span class="badge">第 {{ form.revision }} 版</span>
      <span v-if="form.archived" class="badge warn">已封存</span>
    </div>
    <div class="faint">原檔名：{{ form.originalName }}　ID：{{ form.id.slice(0, 13) }}…</div>

    <div class="section-title">方向圖</div>
    <div class="row wrap dirs">
      <button v-for="(v, k) in form.variants" :key="k" class="dir checker" :class="{ active: dir === k }" @click="dir = k">
        <img :src="assets.thumbUrl(v.hash)" alt="" />
        <span>{{ variantLabel(k) }}{{ form.defaultVariant === k ? ' ★' : '' }}</span>
      </button>
    </div>
    <div v-if="geo" class="variant">
      <div ref="previewBox" class="preview checker" :style="{ width: imgSize[0] * previewScale + 'px', height: imgSize[1] * previewScale + 'px' }" title="點擊設定錨點（接地點）" @click="onPreviewClick">
        <img v-if="fullUrl" :src="fullUrl" alt="" draggable="false" />
        <div class="crop" :style="cropStyle" />
        <div class="anchor" :style="anchorStyle" />
      </div>
      <div class="faint">原圖 {{ imgSize[0] }}×{{ imgSize[1] }}，裁切 [{{ geo.crop.join(', ') }}]。藍框為裁切範圍，紅點為錨點；點擊預覽可設定錨點。</div>
      <div class="row wrap">
        <label>錨點 X</label><input v-model.number="geo.anchor[0]" type="number" step="0.01" style="width: 70px" />
        <label>Y</label><input v-model.number="geo.anchor[1]" type="number" step="0.01" style="width: 70px" />
        <button class="small" @click="geo.anchor = [0.5, 1]">底部中央</button>
        <button class="small" @click="geo.anchor = [0.5, 0.5]">中心</button>
      </div>
      <div class="row wrap">
        <label>基準比例</label><input v-model.number="geo.baseScale" type="number" step="0.05" min="0.01" style="width: 70px" title="此方向圖解析度與其他方向不同時，用來統一顯示尺寸" />
        <button class="small" @click="trim">裁去透明邊</button>
        <button class="small" @click="restoreCrop">還原原圖</button>
      </div>
      <div class="row wrap">
        <button class="primary small" @click="saveGeometry">儲存錨點／裁切</button>
        <button class="small" :disabled="form.defaultVariant === dir" @click="setDefault">設為預設方向</button>
        <button class="small" @click="fileReplace.click()">替換原圖（新版本）</button>
        <button class="small danger" @click="removeVariant">移除此方向</button>
        <input ref="fileReplace" type="file" accept="image/png,image/jpeg,image/webp" hidden @change="onReplace" />
      </div>
    </div>
    <div class="row">
      <select v-model="addAction" aria-label="動作">
        <option v-for="a in ACTIONS" :key="a" :value="a">{{ ACTION_LABELS[a] }}</option>
      </select>
      <select v-model="addDir" aria-label="方向">
        <option v-for="d in DIRECTIONS" :key="d" :value="d" :disabled="!!form.variants[joinVariant(addAction, d)]">{{ DIRECTION_LABELS[d] }}{{ form.variants[joinVariant(addAction, d)] ? '（已有）' : '' }}</option>
      </select>
      <button class="small" @click="fileAdd.click()">＋ 補方向圖</button>
      <input ref="fileAdd" type="file" accept="image/png,image/jpeg,image/webp" hidden @change="onAddVariant" />
    </div>

    <div class="section-title">基本資料</div>
    <div class="field"><label>名稱</label><input v-model="form.name" data-testid="asset-name" /></div>
    <div class="field">
      <label>分類</label>
      <input v-model="form.category" list="cat-list" />
      <datalist id="cat-list"><option v-for="c in assets.categories" :key="c" :value="c" /></datalist>
    </div>
    <div class="field"><label>標籤</label><input v-model="tagsText" placeholder="逗號分隔" /></div>
    <div class="field"><label>別名</label><input v-model="aliasText" placeholder="逗號分隔" /></div>
    <div class="field"><label>風格</label><input v-model="form.style" /></div>
    <div class="field"><label>素材集</label><input v-model="form.setName" /></div>
    <div class="field"><label>投影</label>
      <select v-model="form.projection"><option value="">未指定</option><option value="iso">等角</option><option value="oblique">斜俯視</option><option value="top">俯視</option><option value="side">側視</option></select>
    </div>
    <div class="field"><label>光源</label><input v-model="form.light" placeholder="例：左上" /></div>
    <div class="field"><label>陰影方式</label><input v-model="form.shadowMode" placeholder="例：內含、獨立陰影、無" /></div>
    <div class="field"><label>占地（格）</label><div class="row"><input v-model.number="form.footprint[0]" type="number" min="0" style="width: 60px" /> × <input v-model.number="form.footprint[1]" type="number" min="0" style="width: 60px" /></div></div>
    <label><input v-model="form.needsCalibration" type="checkbox" /> 待校準</label>

    <div class="section-title">來源與授權</div>
    <div class="field"><label>來源網址</label><input v-model="form.license.sourceUrl" /></div>
    <div class="field"><label>作者／工具</label><input v-model="form.license.author" /></div>
    <div class="field"><label>參考圖來源</label><input v-model="form.license.referenceSource" /></div>
    <div class="field"><label>授權備註</label><input v-model="form.license.licenseNote" /></div>
    <div class="field"><label>可商用於成品</label>
      <select v-model="form.license.commercial"><option v-for="(l, k) in LICENSE_VALUES" :key="k" :value="k">{{ l }}</option></select>
    </div>
    <div class="field"><label>可轉售素材</label>
      <select v-model="form.license.resale"><option v-for="(l, k) in LICENSE_VALUES" :key="k" :value="k">{{ l }}</option></select>
    </div>
    <div class="field"><label>署名要求</label><input v-model="form.license.attribution" /></div>
    <div class="field"><label>私人備註</label><textarea v-model="form.license.privateNote" rows="2" placeholder="只保留在私人備份，公開匯出不含" /></div>
    <div class="row"><button class="primary" data-testid="save-asset" @click="saveMeta">儲存資料</button></div>

    <div class="section-title">引用位置（{{ refs.length }}）</div>
    <div v-if="!refs.length" class="faint">尚未被任何場景、預製物件或快照使用</div>
    <ul class="refs">
      <li v-for="(r, i) in refs" :key="i">{{ r.label }}（{{ r.count }} 處{{ r.revisions ? `，第 ${r.revisions.join('、')} 版` : '' }}）</li>
    </ul>
    <div class="row danger-zone">
      <button @click="toggleArchive">{{ form.archived ? '取消封存' : '封存' }}</button>
      <button class="danger" @click="confirmRemove">刪除素材</button>
    </div>
  </div>
</template>

<style scoped>
.detail { display: flex; flex-direction: column; gap: 6px; }
.dirs { gap: 4px; }
.dir { flex-direction: column; width: 72px; padding: 3px; font-size: 11px; }
.dir img { width: 60px; height: 50px; object-fit: contain; }
.dir span { background: rgba(0,0,0,.6); padding: 0 3px; border-radius: 3px; }
.variant { display: flex; flex-direction: column; gap: 6px; }
.preview { position: relative; cursor: crosshair; align-self: center; }
.preview img { width: 100%; height: 100%; display: block; pointer-events: none; }
.crop { position: absolute; border: 1px dashed #60a5fa; pointer-events: none; }
.anchor { position: absolute; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: #ef4444; border: 2px solid #fff; pointer-events: none; }
.refs { margin: 0; padding-left: 18px; font-size: 13px; color: var(--text-2); }
.danger-zone { margin-top: 10px; }
.field { grid-template-columns: 84px 1fr; }
</style>
