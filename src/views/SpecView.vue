<script setup>
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { listProjects, listScenes, getScene } from '../storage/projectRepo.js'
import { getSetting, setSetting } from '../storage/db.js'
import { computeArtSpec, sizeInCells, viewLabel, aiPrompt, specMarkdown } from '../core/artSpec.js'
import { drawSpecReference } from '../render/specReference.js'
import { defaultGrid } from '../core/grid.js'
import { useUiStore } from '../stores/ui.js'

const props = defineProps({ sceneId: { type: String, default: '' } })
const router = useRouter()
const ui = useUiStore()

const scenes = ref([])
const selected = ref(props.sceneId || '')
const grid = ref(defaultGrid('iso'))
const sceneName = ref('')
const cmPerCell = ref(50)
const personCm = ref(170)
const furn = ref({ name: '三人沙發', length: 200, depth: 90, height: 85 })
const subject = ref('three-seat leather sofa')
const canvasEl = ref(null)

const spec = computed(() => computeArtSpec(grid.value, { cmPerCell: cmPerCell.value, personCm: personCm.value }))
const furnSize = computed(() => sizeInCells(spec.value, furn.value.length, furn.value.depth, furn.value.height))
const prompt = computed(() => aiPrompt(spec.value, subject.value || 'game prop'))

onMounted(async () => {
  const saved = await getSetting('artSpec', null)
  if (saved) {
    cmPerCell.value = saved.cmPerCell ?? 50
    personCm.value = saved.personCm ?? 170
  }
  const projects = await listProjects()
  const all = []
  for (const p of projects) {
    for (const s of await listScenes(p.id)) all.push({ id: s.id, label: `${p.name} / ${s.name}` })
  }
  scenes.value = all
  await loadScene()
})

async function loadScene() {
  if (!selected.value) {
    grid.value = defaultGrid('iso')
    sceneName.value = ''
  } else {
    const rec = await getScene(selected.value)
    if (rec?.doc?.grid) {
      grid.value = rec.doc.grid
      sceneName.value = rec.name
    } else {
      grid.value = defaultGrid('iso')
      sceneName.value = ''
    }
  }
  redraw()
}

watch(selected, (id) => {
  router.replace(id ? `/spec/${id}` : '/spec')
  loadScene()
})
watch([cmPerCell, personCm], () => setSetting('artSpec', { cmPerCell: Number(cmPerCell.value), personCm: Number(personCm.value) }))
watch([spec, furn], () => redraw(), { deep: true })

async function redraw() {
  await nextTick()
  if (canvasEl.value) drawSpecReference(canvasEl.value, spec.value, { furniture: furn.value })
}

function fileBase() {
  return `出圖規格${sceneName.value ? '_' + sceneName.value : ''}`.replace(/[\\/:*?"<>|]/g, '_')
}
function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
function downloadPng() {
  canvasEl.value.toBlob((b) => {
    download(b, `${fileBase()}_比例參考圖.png`)
    ui.toast('已下載比例參考圖', 'success')
  }, 'image/png')
}
function downloadMd() {
  download(new Blob([specMarkdown(spec.value, sceneName.value)], { type: 'text/markdown' }), `${fileBase()}.md`)
  ui.toast('已下載規格文件', 'success')
}
async function copyPrompt() {
  try {
    await navigator.clipboard.writeText(prompt.value)
    ui.toast('已複製提示詞', 'success')
  } catch {
    ui.toast('無法存取剪貼簿，請手動選取複製', 'error')
  }
}
</script>

<template>
  <div class="page spec-page">
    <h2>出圖規格與比例參考圖</h2>
    <p class="muted">背景決定視角，網格要校準到背景，素材依同一視角與比例出圖。這頁從場景的網格算出規格，可下載參考圖給畫師或 AI 對照。</p>

    <div class="layout">
      <section class="card form">
        <label>場景
          <select v-model="selected" data-testid="spec-scene">
            <option value="">（未選，使用標準 2:1 等角）</option>
            <option v-for="s in scenes" :key="s.id" :value="s.id">{{ s.label }}</option>
          </select>
        </label>
        <div class="result" data-testid="spec-view">
          <div><span class="k">視角</span>{{ viewLabel(spec) }}</div>
          <div><span class="k">左軸</span>{{ spec.angleU.toFixed(2) }}°（斜率 {{ spec.slopeU }}）</div>
          <div><span class="k">右軸</span>{{ spec.angleV.toFixed(2) }}°（斜率 {{ spec.slopeV }}）</div>
          <div><span class="k">一格</span>{{ spec.cellW }} × {{ spec.cellH }} px</div>
          <div><span class="k">比例</span>1 公分 ≈ {{ spec.pxPerCm.toFixed(2) }} px</div>
          <div><span class="k">人物</span><span data-testid="spec-person">{{ spec.personCm }} 公分 ≈ {{ spec.personPx }} px</span></div>
        </div>
        <p v-if="!spec.isStandard && !spec.isFlat" class="warn">這個場景的網格不是標準 2:1。素材要照上面的角度畫，或把場景改回標準網格、背景重出成 2:1。</p>
        <p v-if="selected && grid.type === 'iso'" class="faint">這個場景還沒校準網格。如果背景地板的角度不是標準 2:1，請先在編輯器用 📐 校準，再回來看規格。</p>

        <h3>比例設定</h3>
        <label>1 格 = <input v-model.number="cmPerCell" type="number" min="1" data-testid="spec-cm" /> 公分</label>
        <label>參考人物身高 <input v-model.number="personCm" type="number" min="1" /> 公分</label>

        <h3>範例家具</h3>
        <label>名稱 <input v-model="furn.name" /></label>
        <div class="row3">
          <label>長 <input v-model.number="furn.length" type="number" min="1" /></label>
          <label>深 <input v-model.number="furn.depth" type="number" min="1" /></label>
          <label>高 <input v-model.number="furn.height" type="number" min="1" /></label>
        </div>
        <p class="faint">單位：公分。佔 {{ furnSize.cellsLong }} × {{ furnSize.cellsDeep }} 格，高約 {{ furnSize.heightPx }} px。</p>

        <h3>AI 生圖提示詞</h3>
        <label>主體（英文）<input v-model="subject" /></label>
        <textarea readonly :value="prompt" rows="5" data-testid="spec-prompt" />
        <div class="actions">
          <button class="primary" data-testid="spec-download-png" @click="downloadPng">⬇ 下載比例參考圖 PNG</button>
          <button data-testid="spec-download-md" @click="downloadMd">⬇ 下載規格文件 .md</button>
          <button @click="copyPrompt">📋 複製提示詞</button>
          <button v-if="selected" @click="router.push('/editor/' + selected)">回到編輯器</button>
        </div>
      </section>
      <section class="preview card">
        <canvas ref="canvasEl" data-testid="spec-canvas" />
      </section>
    </div>
  </div>
</template>

<style scoped>
.layout { display: grid; grid-template-columns: 360px 1fr; gap: 16px; align-items: start; margin-top: 12px; }
.form { display: flex; flex-direction: column; gap: 8px; }
.form label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
.form input[type=number] { width: 100%; }
.form h3 { margin: 10px 0 0; font-size: 14px; }
.row3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.result { display: flex; flex-direction: column; gap: 4px; font-size: 13px; padding: 8px; background: var(--bg-2); border-radius: 6px; }
.k { display: inline-block; width: 44px; color: var(--text-2); }
.warn { color: #f5b041; font-size: 13px; margin: 0; }
textarea { width: 100%; font-size: 12px; resize: vertical; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; }
.preview canvas { width: 100%; height: auto; display: block; border-radius: 6px; }
</style>
