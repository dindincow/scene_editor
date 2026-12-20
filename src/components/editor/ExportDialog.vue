<script setup>
import { ref, computed } from 'vue'
import Modal from '../Modal.vue'
import { useEditorStore } from '../../stores/editor.js'
import { useAssetStore } from '../../stores/assets.js'
import { useUiStore } from '../../stores/ui.js'
import { renderSceneImage, estimateExport } from '../../render/exportImage.js'
import { exportSceneJson, exportRuntimeZip, exportProjectZip, downloadBlob, safeFileName } from '../../io/zipIO.js'
import { listScenes } from '../../storage/projectRepo.js'
import { validateScene } from '../../core/gameplay.js'
import { useGameStore } from '../../stores/game.js'

const emit = defineEmits(['close', 'open-game'])
const editor = useEditorStore()
const assets = useAssetStore()
const ui = useUiStore()
const tab = ref('image')
const format = ref('image/png')
const ratio = ref(1)
const transparent = ref(true)
const bgColor = ref('#ffffff')
const runtimeScope = ref('scene')
const busy = ref(false)
const game = useGameStore()
const runtimeIssues = ref(null) // [{ sceneName, sceneId, issue }]

const est = computed(() => estimateExport(editor.doc, ratio.value))
const tooBig = computed(() => est.value.width > 16384 || est.value.height > 16384 || est.value.bytes > 512 * 1024 * 1024)
const hiddenCount = computed(() => editor.doc.objects.filter((o) => o.visible === false || editor.doc.layers.find((l) => l.id === o.layerId)?.visible === false).length)
const missingCount = computed(() => editor.doc.objects.filter((o) => assets.resolveRef(o).missing).length + (editor.doc.background && assets.resolveRef(editor.doc.background).missing ? 1 : 0))
const name = computed(() => safeFileName(editor.doc.name))

async function run(fn) {
  busy.value = true
  try {
    await editor.saveNow()
    await fn()
  } catch (err) {
    ui.alert(`匯出失敗：${err.message}`)
  } finally {
    busy.value = false
  }
}

const exportImage = () =>
  run(async () => {
    if (tooBig.value) return ui.alert('輸出尺寸超過瀏覽器可處理範圍，請降低倍率。')
    const r = await renderSceneImage(editor.doc, assets.resolveRef, { pixelRatio: ratio.value, transparent: transparent.value, background: bgColor.value, mime: format.value })
    downloadBlob(r.blob, `${name.value}@${ratio.value}x.${format.value === 'image/webp' ? 'webp' : 'png'}`)
    ui.toast(`已匯出 ${r.width}×${r.height} 圖片${r.missing ? `（含 ${r.missing} 個缺圖佔位，非完整成品）` : ''}`, r.missing ? 'warn' : 'ok', 6000)
  })

const exportJson = () =>
  run(async () => {
    const { blob, missing } = await exportSceneJson(editor.doc)
    downloadBlob(blob, `${name.value}.scene.json`)
    ui.toast(missing.length ? `已匯出 JSON；${missing.length} 個引用缺少素材資料` : '已匯出場景 JSON（不含圖檔）', missing.length ? 'warn' : 'ok', 6000)
  })

// 輸出前檢查：有錯誤就攔截並列出位置
async function checkRuntime(docs) {
  const all = await listScenes(editor.projectId)
  const scenes = new Map(all.map((s) => [s.id, s.id === editor.sceneId ? editor.doc : s.doc]))
  const summary = new Map([...scenes].map(([id, d]) => [id, { name: d.name, spawns: d.spawns || [], portals: d.portals || [] }]))
  const found = []
  for (const d of docs) {
    for (const issue of validateScene(d, { sceneId: d.sceneId, scenes: summary })) found.push({ sceneName: d.name, sceneId: d.sceneId, issue })
  }
  return found
}

function locateIssue(row) {
  if (row.sceneId !== editor.sceneId) return ui.toast(`請切換到場景「${row.sceneName}」後在「遊戲」分頁執行檢查清單`, 'info', 5000)
  game.issues = runtimeIssues.value.filter((r) => r.sceneId === editor.sceneId).map((r) => r.issue)
  emit('open-game')
  game.locate(row.issue)
  emit('close')
}

const exportRuntime = (force = false) =>
  run(async () => {
    let docs = [editor.doc]
    if (runtimeScope.value === 'project') docs = (await listScenes(editor.projectId)).map((s) => (s.id === editor.sceneId ? editor.doc : s.doc))
    const found = await checkRuntime(docs)
    runtimeIssues.value = found
    const errs = found.filter((r) => r.issue.level === 'error')
    if (errs.length) return ui.toast(`輸出檢查發現 ${errs.length} 個錯誤，已攔截匯出，請先修正`, 'error', 6000)
    if (found.length && !force) return ui.toast(`有 ${found.length} 個警告，確認後可按「仍要匯出」`, 'warn', 5000)
    const { blob, missing } = await exportRuntimeZip(docs)
    downloadBlob(blob, `${name.value}.runtime.zip`)
    if (missing.length) ui.alert(`遊戲包已匯出，但有 ${missing.length} 個物件缺圖，manifest 已標記為不完整（complete: false）。請重新連結後再匯出完整版本。`)
    else ui.toast('已匯出遊戲 runtime 包', 'ok')
  })

const exportProject = () =>
  run(async () => {
    const r = await exportProjectZip(editor.projectId)
    downloadBlob(r.blob, `${name.value}.project.zip`)
    ui.toast(`已匯出專案備份：${r.sceneCount} 個場景、${r.assetCount} 項素材`, 'ok')
  })
</script>

<template>
  <Modal title="匯出" width="600px" @close="emit('close')">
    <div class="tabs">
      <button :class="{ active: tab === 'image' }" @click="tab = 'image'">圖片</button>
      <button :class="{ active: tab === 'json' }" @click="tab = 'json'">場景 JSON</button>
      <button :class="{ active: tab === 'runtime' }" @click="tab = 'runtime'">遊戲包</button>
      <button :class="{ active: tab === 'project' }" @click="tab = 'project'">專案備份</button>
    </div>
    <div class="pane">
      <div v-if="missingCount" class="warn-box">⚠ 場景中有 {{ missingCount }} 個缺圖物件，匯出結果不會被標記為完整成品。</div>
      <template v-if="tab === 'image'">
        <p class="muted">單張合成圖，尺寸與編輯器縮放無關；不含網格、選框、控制點、參考人物與隱藏圖層{{ hiddenCount ? `（目前 ${hiddenCount} 個隱藏物件不會輸出）` : '' }}。</p>
        <div class="field"><label>格式</label>
          <div class="row"><label><input v-model="format" type="radio" value="image/png" /> PNG</label><label><input v-model="format" type="radio" value="image/webp" /> WebP</label></div>
        </div>
        <div class="field"><label>倍率</label>
          <div class="row"><label><input v-model.number="ratio" type="radio" :value="1" /> 1×</label><label><input v-model.number="ratio" type="radio" :value="2" /> 2×</label><label><input v-model.number="ratio" type="radio" :value="0.5" /> 0.5×</label></div>
        </div>
        <div class="field"><label>背景</label>
          <div class="row"><label><input v-model="transparent" type="checkbox" /> 透明底</label><input v-if="!transparent" v-model="bgColor" type="color" /></div>
        </div>
        <p class="faint">最終像素 {{ est.width }} × {{ est.height }}，估計記憶體 {{ (est.bytes / 1048576).toFixed(0) }} MB<span v-if="tooBig" style="color: var(--danger)">（超過可處理範圍，請降低倍率）</span></p>
        <button class="primary" :disabled="busy || tooBig" data-testid="export-image" @click="exportImage">{{ busy ? '處理中…' : '下載圖片' }}</button>
      </template>
      <template v-if="tab === 'json'">
        <p class="warn-box">⚠ 只匯出 JSON，<strong>不含任何圖檔</strong>。JSON 內是佈局與相對路徑（assets/…），需要搭配圖檔才能在遊戲中顯示。要交給遊戲使用請改用「遊戲包」。</p>
        <p class="muted">只含可見佈局，不含編輯器歷史、隱藏圖層與私人備註。</p>
        <button class="primary" :disabled="busy" data-testid="export-json" @click="exportJson">下載 scene.json</button>
      </template>
      <template v-if="tab === 'runtime'">
        <p class="muted">遊戲包（runtime.zip）含 manifest、場景 JSON 與實際引用的圖片，可直接交給遊戲讀取。不含網格、選框、碰撞輔助線、隱藏圖層、編輯器歷史或私人備註。</p>
        <div class="row"><label><input v-model="runtimeScope" type="radio" value="scene" /> 只有目前場景</label><label><input v-model="runtimeScope" type="radio" value="project" /> 專案所有場景</label></div>
        <p class="faint">匯出前會先執行遊戲資料檢查：門指向不存在的場景／出生點、站位被擋、事件錯誤等「錯誤」會攔截匯出；隱藏但仍阻擋的物件會以「警告」提示。</p>
        <div class="row">
          <button class="primary" :disabled="busy" data-testid="export-runtime" @click="exportRuntime(false)">檢查並下載 runtime.zip</button>
          <button v-if="runtimeIssues?.length && !runtimeIssues.some((r) => r.issue.level === 'error')" :disabled="busy" data-testid="export-runtime-force" @click="exportRuntime(true)">仍要匯出</button>
        </div>
        <div v-if="runtimeIssues?.length" class="issues" data-testid="runtime-issues">
          <div v-for="(r, i) in runtimeIssues" :key="i" class="issue" :class="r.issue.level">
            <span>{{ r.issue.level === 'error' ? '⛔' : '⚠' }} 【{{ r.sceneName }}】{{ r.issue.message }}</span>
            <button v-if="r.issue.target?.id" class="small" data-testid="runtime-issue-locate" @click="locateIssue(r)">定位</button>
          </div>
        </div>
        <div v-else-if="runtimeIssues" class="ok">✓ 檢查通過</div>
      </template>
      <template v-if="tab === 'project'">
        <p class="muted">完整可重編的專案備份：全部場景、使用的素材版本、預製物件、分組、標籤、授權與原圖。可在任何瀏覽器以「匯入 ZIP 備份」還原。</p>
        <button class="primary" :disabled="busy" data-testid="export-project" @click="exportProject">下載 project.zip</button>
      </template>
    </div>
  </Modal>
</template>

<style scoped>
.pane { padding-top: 12px; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.field { grid-template-columns: 60px 1fr; width: 100%; }
.issues { width: 100%; max-height: 220px; overflow: auto; }
.issue { display: flex; justify-content: space-between; gap: 6px; padding: 4px 0; border-top: 1px solid var(--line); font-size: 12px; }
.issue.error { color: #fca5a5; }
.issue.warn { color: #fcd34d; }
.ok { color: #86efac; }
.warn-box { background: #422006; color: #fcd34d; padding: 8px 10px; border-radius: 6px; width: 100%; margin: 0; }
</style>
