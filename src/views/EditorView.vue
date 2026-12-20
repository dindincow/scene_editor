<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRouter, onBeforeRouteLeave } from 'vue-router'
import { useEditorStore } from '../stores/editor.js'
import { useAssetStore } from '../stores/assets.js'
import { useUiStore } from '../stores/ui.js'
import { useCalibrationStore } from '../stores/calibration.js'
import { listScenes, getScene, setSceneThumbnail, touchProject } from '../storage/projectRepo.js'
import { db } from '../storage/db.js'
import Rulers from '../components/editor/Rulers.vue'
import { savePrefab } from '../storage/prefabRepo.js'
import { buildPrefab } from '../core/prefab.js'
import { objectBounds } from '../core/transform.js'
import { worldToGrid, zoomAround } from '../core/grid.js'
import { renderSceneThumbnail } from '../render/exportImage.js'
import { releaseAll } from '../render/imageCache.js'
import { setSetting } from '../storage/db.js'
import EditorCanvas from '../components/editor/EditorCanvas.vue'
import LeftPanel from '../components/editor/LeftPanel.vue'
import PropertyPanel from '../components/editor/PropertyPanel.vue'
import LayerPanel from '../components/editor/LayerPanel.vue'
import ExportDialog from '../components/editor/ExportDialog.vue'
import SnapshotDialog from '../components/editor/SnapshotDialog.vue'
import GamePanel from '../components/editor/GamePanel.vue'
import { useGameStore } from '../stores/game.js'

const props = defineProps({ sceneId: String })
const router = useRouter()
async function openSpec() {
  if (!editor.readonly) await editor.saveNow?.()
  router.push('/spec/' + editor.sceneId)
}
const editor = useEditorStore()
const assets = useAssetStore()
const ui = useUiStore()
const calib = useCalibrationStore()
const game = useGameStore()

const canvasRef = ref(null)
const leftRef = ref(null)
const loading = ref(true)
const error = ref('')
const scenes = ref([])
const rightTab = ref('props')
const leftWidth = ref(280)
const showLeft = ref(true)
const showRight = ref(true)
const showExport = ref(false)
const showSnapshots = ref(false)
const projectName = ref('')
const menu = ref(null) // 'more' | 'grid' | 'area'
const lastSnap = ref('full')
const RULER = 24

const snapOn = computed(() => editor.doc && editor.doc.view.snapMode !== 'off')
function toggleSnap() {
  if (snapOn.value) {
    lastSnap.value = editor.doc.view.snapMode
    editor.setViewFlags({ snapMode: 'off' })
  } else editor.setViewFlags({ snapMode: lastSnap.value || 'full' })
}
function toggleMenu(name) {
  menu.value = menu.value === name ? null : name
}
function closeMenus(e) {
  if (!e.target.closest?.('.menu-wrap')) menu.value = null
}
// 畫布工具列
const canvasTool = computed(() => (calib.mode ? 'calibrate' : game.tool && game.tool.endsWith('Rect') ? 'rect' : game.tool && game.tool.endsWith('Poly') ? 'poly' : editor.tool))
function setCanvasTool(t) {
  if (calib.mode) calib.stop()
  if (game.tool) game.setTool(null)
  editor.tool = t
}
function startArea(kind, shape) {
  menu.value = null
  if (calib.mode) calib.stop()
  editor.tool = 'select'
  rightTab.value = 'game'
  showRight.value = true
  // 等遊戲分頁啟用後再選工具
  nextTick(() => game.setTool(kind + shape))
}
function startCalib() {
  setCanvasTool('select')
  calib.start('grid')
  rightTab.value = 'props'
  editor.select([])
}
function zoomStep(dir) {
  zoomTo(Math.min(8, Math.max(0.1, editor.view.zoom * (dir > 0 ? 1.2 : 1 / 1.2))))
}

const statusText = computed(() => ({
  saved: '✓ 已儲存',
  dirty: '● 未儲存',
  saving: '⟳ 儲存中…',
  failed: '⛔ 儲存失敗',
  conflict: '⛔ 儲存衝突',
  readonly: '🔒 唯讀'
})[editor.saveStatus])

const gridCoord = computed(() => {
  if (!editor.pointer || !editor.doc || editor.doc.grid.type === 'free') return null
  return worldToGrid(editor.doc.grid, editor.pointer.x, editor.pointer.y)
})

async function open(id) {
  loading.value = true
  error.value = ''
  calib.clear()
  game.reset()
  try {
    if (!assets.loaded) await assets.load()
    await editor.openScene(id)
    const rec = await getScene(id)
    scenes.value = await listScenes(rec.projectId)
    projectName.value = (await db.projects.get(rec.projectId))?.name || ''
    await setSetting('lastProjectId', rec.projectId)
    touchProject(rec.projectId)
    assets.refreshUsage(rec.projectId)
    loading.value = false
    await nextTick()
    fit()
  } catch (err) {
    error.value = err.message
    loading.value = false
  }
}

watch(() => props.sceneId, (id) => id && open(id), { immediate: true })
watch(rightTab, (t) => {
  game.active = t === 'game'
  if (t !== 'game') game.reset()
}, { immediate: true })

function fit() {
  const vp = canvasRef.value?.viewport()
  if (vp) editor.fit(vp)
}
function zoomTo(z) {
  const vp = canvasRef.value.viewport()
  const next = zoomAround(editor.view, { x: vp.width / 2, y: vp.height / 2 }, z)
  editor.view.zoom = next.zoom
  editor.view.pan = next.pan
}

async function addAtCenter(a) {
  const w = canvasRef.value.centerWorld()
  const r = await editor.dropAsset(a.id, w)
  if (r === 'background') fit()
}
async function addPrefabAtCenter(p) {
  await editor.addPrefab(p, canvasRef.value.centerWorld())
}

async function updateThumbnail(silent = false) {
  if (!editor.doc) return
  try {
    const blob = await renderSceneThumbnail(editor.doc, assets.resolveRef)
    await setSceneThumbnail(editor.sceneId, blob)
    if (!silent) ui.toast('已設定場景預覽縮圖', 'ok')
  } catch (err) {
    if (!silent) ui.toast(`縮圖失敗：${err.message}`, 'error')
  }
}

async function saveAsPrefab() {
  const objs = editor.selectedObjects
  if (!objs.length) return ui.toast('請先選取物件', 'warn')
  const name = await ui.prompt(`將 ${objs.length} 個物件存為預製物件（可跨專案重用）`, objs.length > 1 ? '接待區 A' : objs[0].name || '預製物件', { title: '存為預製物件' })
  if (!name) return
  const prefab = buildPrefab(objs, editor.doc.layers, { name, category: '共用/預製組合' })
  // 縮圖：只含所選物件
  const boxes = objs.map((o) => {
    const info = assets.resolveRef(o)
    return objectBounds(o, info.missing ? { size: [128, 128], anchor: [0.5, 1] } : info.variant)
  })
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  const w = Math.max(...boxes.map((b) => b.x + b.width)) - x
  const h = Math.max(...boxes.map((b) => b.y + b.height)) - y
  const tmp = { ...editor.doc, background: null, size: [Math.max(1, w), Math.max(1, h)], objects: objs.map((o) => ({ ...o, x: o.x - x, y: o.y - y, visible: true })) }
  let thumb = null
  try {
    thumb = await renderSceneThumbnail(tmp, assets.resolveRef, 192)
  } catch {
    thumb = null
  }
  await savePrefab(prefab, thumb)
  // 目前選取轉為該預製物件的群組實例
  if (objs.length > 1) {
    editor.commit(`存為預製物件 ${name}`, (d) => {
      const gid = crypto.randomUUID()
      d.groups.push({ id: `g-${gid}`, name, pivot: [0, 0], sourcePrefabId: prefab.id, sourcePrefabVersion: 1 })
      for (const o of d.objects) if (objs.some((s) => s.id === o.id)) o.groupId = `g-${gid}`
    })
  }
  await leftRef.value?.loadPrefabs()
  leftRef.value?.showPrefabs()
  ui.toast(`已存為預製物件「${name}」，可從左側「預製物件」拖到任何場景`, 'ok', 5000)
}

async function saveCopy() {
  const name = await ui.prompt('副本名稱', `${editor.doc.name}（副本）`, { title: '另存副本' })
  if (!name) return
  const rec = await editor.saveAsCopy(name)
  ui.toast('已另存副本', 'ok')
  router.push(`/editor/${rec.id}`)
}

function switchScene(e) {
  const id = e.target.value
  if (id && id !== editor.sceneId) router.push(`/editor/${id}`)
}

// ---------- 快捷鍵：輸入框與輸入法組字期間不攔截 ----------
function isTyping(e) {
  const t = e.target
  return e.isComposing || e.keyCode === 229 || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable))
}
function onKey(e) {
  if (!editor.doc || ui.dialog || isTyping(e)) return
  if (document.querySelector('.backdrop')) return
  const mod = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()
  if (game.active && !mod) {
    if (k === 'escape' && game.cancel()) return e.preventDefault()
    if (k === 'enter' && game.draft?.points) return e.preventDefault(), game.finishPolygon()
    if (k === 'backspace' && game.backspaceDraft()) return e.preventDefault()
    if ((k === 'delete' || k === 'backspace') && game.sel && game.sel.kind !== 'collider') return e.preventDefault(), game.deleteSelected()
  }
  if (mod && k === 'z' && !e.shiftKey) {
    e.preventDefault()
    editor.undo()
  } else if ((mod && k === 'z' && e.shiftKey) || (mod && k === 'y')) {
    e.preventDefault()
    editor.redo()
  } else if (mod && k === 's') {
    e.preventDefault()
    editor.saveNow().then(() => editor.saveStatus === 'saved' && ui.toast('已儲存', 'ok', 1200))
  } else if (mod && k === 'c') {
    e.preventDefault()
    editor.copySelection()
  } else if (mod && k === 'v') {
    e.preventDefault()
    editor.paste(editor.pointer)
  } else if (mod && k === 'd') {
    e.preventDefault()
    editor.duplicateSelection()
  } else if (mod && k === 'g') {
    e.preventDefault()
    e.shiftKey ? editor.ungroup() : editor.group()
  } else if (mod && k === 'a') {
    e.preventDefault()
    editor.selectAll()
  } else if (k === 'delete' || k === 'backspace') {
    e.preventDefault()
    editor.deleteSelection()
  } else if (k.startsWith('arrow')) {
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    const dx = k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0
    const dy = k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0
    editor.nudge(dx, dy)
  } else if (k === 'escape') {
    if (calib.mode) calib.stop()
    else editor.select([])
  } else if (mod && (e.key === ']' || e.key === '[')) {
    e.preventDefault()
    if (editor.selection.length) editor.changeOrder(editor.selection, e.key === ']' ? (e.shiftKey ? 'front' : 'forward') : e.shiftKey ? 'back' : 'backward')
  } else if (!mod && k === 'v') {
    setCanvasTool('select')
  } else if (!mod && k === 'h') {
    setCanvasTool('pan')
  } else if (k === '0' && mod) {
    e.preventDefault()
    fit()
  } else if (k === '1' && mod) {
    e.preventDefault()
    zoomTo(1)
  }
}

function onBeforeUnload(e) {
  if (editor.hasPendingWrites()) {
    editor.saveNow()
    e.preventDefault()
    e.returnValue = ''
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  window.addEventListener('mousedown', closeMenus, true)
  window.addEventListener('beforeunload', onBeforeUnload)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('mousedown', closeMenus, true)
  window.removeEventListener('beforeunload', onBeforeUnload)
})

onBeforeRouteLeave(async () => {
  if (editor.doc && !editor.readonly) {
    await editor.saveNow()
    await updateThumbnail(true)
  }
  await editor.closeScene()
  releaseAll()
  return true
})

// 左側欄拖寬
function startResize(e) {
  const startX = e.clientX
  const startW = leftWidth.value
  const move = (ev) => (leftWidth.value = Math.min(520, Math.max(200, startW + ev.clientX - startX)))
  const up = () => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
}
</script>

<template>
  <div class="editor">
    <header class="topbar">
      <button class="brand" title="回到專案首頁" aria-label="回到專案首頁" @click="router.push('/')"><span class="logo">◆</span> Scene Studio</button>
      <span class="vsep" />
      <nav class="crumb">
        <span class="proj" :title="projectName">{{ projectName || '專案' }}</span>
        <span class="slash">/</span>
        <select v-if="scenes.length" :value="editor.sceneId" class="scene-select" aria-label="切換場景" @change="switchScene">
          <option v-for="sc in scenes" :key="sc.id" :value="sc.id">{{ sc.name }}</option>
        </select>
      </nav>
      <span class="status" :class="editor.saveStatus" :title="editor.saveError" data-testid="save-status">{{ statusText }}</span>
      <span class="spacer" />
      <button class="ghost icon big" :disabled="!editor.canUndo" title="復原 (Ctrl+Z)" aria-label="復原" data-testid="undo" @click="editor.undo()">↶</button>
      <button class="ghost icon big" :disabled="!editor.canRedo" title="重做 (Ctrl+Shift+Z)" aria-label="重做" data-testid="redo" @click="editor.redo()">↷</button>
      <span class="vsep" />
      <template v-if="editor.doc">
        <div class="menu-wrap split">
          <button class="pill" :class="{ active: editor.doc.view.showGrid }" title="顯示／隱藏網格" data-testid="toggle-grid" @click="editor.setViewFlags({ showGrid: !editor.doc.view.showGrid })">▦ 網格</button>
          <button class="pill caret" :class="{ active: editor.doc.view.showGrid }" title="網格設定" aria-label="網格設定" @click="toggleMenu('grid')">▾</button>
          <div v-if="menu === 'grid'" class="menu" data-testid="grid-menu">
            <label class="menu-row">網格濃度
              <input type="range" min="0.2" max="1" step="0.05" :value="editor.doc.view.gridStrength ?? 0.8" aria-label="網格濃度" @change="editor.setViewFlags({ gridStrength: Number($event.target.value) })" />
            </label>
            <label class="menu-row">吸附精度
              <select :value="editor.doc.view.snapMode === 'off' ? lastSnap : editor.doc.view.snapMode" aria-label="吸附模式" @change="editor.setViewFlags({ snapMode: $event.target.value }); lastSnap = $event.target.value">
                <option value="full">整格</option>
                <option value="half">半格</option>
              </select>
            </label>
            <button class="menu-item" @click="startCalib(); menu = null">📐 校準網格到底圖地板…</button>
            <button class="menu-item" data-testid="open-spec" @click="openSpec(); menu = null">📏 出圖規格與比例參考圖…</button>
          </div>
        </div>
        <button class="pill" :class="{ active: snapOn }" title="吸附到格點（拖曳時按住 Alt 暫停）" data-testid="toggle-snap" @click="toggleSnap">🧲 吸附</button>
      </template>
      <span class="vsep" />
      <div class="menu-wrap">
        <button class="pill" title="更多：儲存、快照、縮圖、另存副本、面板" aria-label="更多" @click="toggleMenu('more')">⋯</button>
        <div v-if="menu === 'more'" class="menu right" @click="menu = null">
          <button class="menu-item" data-testid="save" :disabled="editor.readonly" @click="editor.saveNow()">💾 立即儲存 <kbd>Ctrl+S</kbd></button>
          <button class="menu-item" @click="showSnapshots = true">🕘 快照…</button>
          <button class="menu-item" @click="updateThumbnail()">🖼 設為場景預覽縮圖</button>
          <button class="menu-item" @click="saveCopy">📄 另存副本…</button>
          <hr />
          <button class="menu-item" @click="showLeft = !showLeft">{{ showLeft ? '隱藏' : '顯示' }}左側素材欄</button>
          <button class="menu-item" @click="showRight = !showRight">{{ showRight ? '隱藏' : '顯示' }}右側屬性欄</button>
        </div>
      </div>
      <button class="primary export" data-testid="open-export" @click="showExport = true">⇪ 匯出</button>
    </header>

    <div v-if="loading" class="empty">載入場景中…</div>
    <div v-else-if="error" class="empty">
      <p>⛔ {{ error }}</p>
      <button @click="router.push('/')">回到首頁</button>
    </div>
    <div v-else-if="editor.doc" class="body">
      <aside v-show="showLeft" class="left panel-side" :style="{ width: leftWidth + 'px' }">
        <LeftPanel ref="leftRef" @add-center="addAtCenter" @add-prefab-center="addPrefabAtCenter" />
        <div class="resizer" title="拖曳調整寬度" @mousedown.prevent="startResize" />
      </aside>
      <section class="center">
        <Rulers :size="RULER" />
        <div class="canvas-area" :style="{ left: RULER + 'px', top: RULER + 'px' }">
          <EditorCanvas ref="canvasRef" />
        </div>
        <div class="palette" role="toolbar" aria-label="畫布工具">
          <button :class="{ on: canvasTool === 'select' }" title="選取與移動 (V)" aria-label="選取工具" data-testid="tool-select" @click="setCanvasTool('select')">➤</button>
          <button :class="{ on: canvasTool === 'pan' }" title="平移畫面 (H，或按住空白鍵)" aria-label="平移工具" data-testid="tool-pan" @click="setCanvasTool('pan')">✋</button>
          <span class="psep" />
          <div class="menu-wrap">
            <button :class="{ on: canvasTool === 'rect' }" title="矩形區域：可走區／阻擋區／傳送點" aria-label="矩形區域" @click="toggleMenu('rect')">▭</button>
            <div v-if="menu === 'rect'" class="menu down">
              <button class="menu-item" @click="startArea('walk', 'Rect')">🟩 可走區</button>
              <button class="menu-item" @click="startArea('block', 'Rect')">🟥 阻擋區</button>
              <button class="menu-item" @click="startArea('portal', 'Rect')">🟪 傳送點</button>
            </div>
          </div>
          <div class="menu-wrap">
            <button :class="{ on: canvasTool === 'poly' }" title="多邊形區域：可走區／阻擋區／傳送點" aria-label="多邊形區域" @click="toggleMenu('poly')">⬠</button>
            <div v-if="menu === 'poly'" class="menu down">
              <button class="menu-item" @click="startArea('walk', 'Poly')">🟩 可走區</button>
              <button class="menu-item" @click="startArea('block', 'Poly')">🟥 阻擋區</button>
              <button class="menu-item" @click="startArea('portal', 'Poly')">🟪 傳送點</button>
            </div>
          </div>
          <span class="psep" />
          <button :class="{ on: canvasTool === 'calibrate' }" title="地板校準：依序點 O、A、B" aria-label="地板校準" @click="calib.mode ? calib.stop() : startCalib()">📐</button>
          <button :class="{ on: editor.refPerson.visible }" title="參考人物（比例尺，不會輸出）" aria-label="參考人物" @click="editor.refPerson.visible = !editor.refPerson.visible">🧍</button>
        </div>
        <div v-if="calib.mode" class="tool-hint">
          {{ calib.mode === 'grid' ? `地板校準：請在背景地板點選 ${['交點 O', '沿第一邊的點 A', '沿第二邊的點 B'][calib.points.length] || ''}` : `量家具底邊：點選底邊的${calib.measure.length ? '另一端' : '一端'}` }}
          <button class="small" @click="calib.stop()">取消 (Esc)</button>
        </div>
        <div v-if="!editor.doc.background && !editor.doc.objects.length && !calib.mode" class="start-guide" data-testid="start-guide">
          <h3>開始佈置場景</h3>
          <ol>
            <li><b>把底圖拖進畫布</b>（左側素材，或從「場景設定 → 選擇背景圖」）：會設為背景並鎖在最底層</li>
            <li><b>把家具拖到底圖上</b>：拖曳時有半透明預覽，放開就擺好</li>
            <li>家具和地板斜度不合時，按上方 <b>📐 校準</b> 讓網格貼齊地板</li>
          </ol>
          <p class="faint">右側「圖層」可以看到每一件物件，點一下就能選取、隱藏或調整前後</p>
        </div>
        <div v-if="game.hint" class="tool-hint" data-testid="game-hint">
          {{ game.hint }}
          <button v-if="game.draft?.points" class="small" @click="game.finishPolygon()">閉合 (Enter)</button>
          <button class="small" @click="game.setTool(null)">取消 (Esc)</button>
        </div>
        <div v-if="editor.selection.length && !calib.mode && !game.hint" class="float-bar">
          <span class="faint">已選 {{ editor.selection.length }}</span>
          <button class="small" title="複製 (Ctrl+D)" @click="editor.duplicateSelection()">複製</button>
          <button class="small" title="組合 (Ctrl+G)" :disabled="editor.selection.length < 2" @click="editor.group()">組合</button>
          <button class="small" title="解組 (Ctrl+Shift+G)" @click="editor.ungroup()">解組</button>
          <button class="small" @click="saveAsPrefab">存為預製</button>
          <button class="small" @click="editor.toggleFlag(editor.selection, 'locked')">鎖定</button>
          <button class="small danger" title="刪除 (Delete)" @click="editor.deleteSelection()">刪除</button>
        </div>
        <div v-if="editor.readonly" class="ro-banner">🔒 唯讀模式：此場景已在其他分頁開啟或發生儲存衝突。<button class="small" @click="saveCopy">另存副本後繼續編輯</button></div>
      </section>
      <aside v-show="showRight" class="right panel-side">
        <div class="tabs">
          <button :class="{ active: rightTab === 'props' }" @click="rightTab = 'props'">屬性</button>
          <button :class="{ active: rightTab === 'layers' }" data-testid="tab-layers" @click="rightTab = 'layers'">圖層</button>
          <button :class="{ active: rightTab === 'game' }" data-testid="tab-game" @click="rightTab = 'game'">遊戲</button>
        </div>
        <div class="right-body scroll">
          <PropertyPanel v-if="rightTab === 'props'" @save-prefab="saveAsPrefab" />
          <LayerPanel v-else-if="rightTab === 'layers'" />
          <GamePanel v-else />
        </div>
      </aside>
    </div>

    <footer class="statusbar">
      <span class="num">X {{ editor.pointer ? Math.round(editor.pointer.x) : '—' }}</span>
      <span class="num">Y {{ editor.pointer ? Math.round(editor.pointer.y) : '—' }}</span>
      <span class="bsep" />
      <span v-if="gridCoord" class="num">格座標 {{ Math.floor(gridCoord.i) }}, {{ Math.floor(gridCoord.j) }}</span>
      <span v-if="gridCoord" class="bsep" />
      <span>已選取 {{ editor.selection.length }} 個物件</span>
      <span v-if="editor.doc" class="faint">· 場景 {{ editor.doc.size[0] }}×{{ editor.doc.size[1] }} · {{ editor.doc.objects.length }} 件</span>
      <span class="spacer" />
      <span class="faint hint-keys">V 選取 · H／空白鍵 平移 · 滾輪縮放 · Alt 暫停吸附</span>
      <div class="zoombox">
        <button class="ghost" title="縮小" aria-label="縮小" @click="zoomStep(-1)">−</button>
        <button class="ghost zval" title="適合視窗 (Ctrl+0)；Ctrl+1 為 100%" @click="fit">{{ Math.round(editor.view.zoom * 100) }}%</button>
        <button class="ghost" title="放大" aria-label="放大" @click="zoomStep(1)">＋</button>
      </div>
    </footer>

    <ExportDialog v-if="showExport" @close="showExport = false" @open-game="rightTab = 'game'; showRight = true" />
    <SnapshotDialog v-if="showSnapshots" @close="showSnapshots = false" />
  </div>
</template>

<style scoped>
.editor { display: flex; flex-direction: column; height: 100vh; }
.topbar { height: 52px; display: flex; align-items: center; gap: 8px; padding: 0 14px; background: var(--bg-2); border-bottom: 1px solid var(--line); flex-shrink: 0; }
.brand { background: transparent; border: none; font-size: 19px; font-weight: 700; letter-spacing: .3px; padding: 0 4px; }
.brand:hover { background: transparent !important; color: var(--accent); }
.logo { color: var(--accent); font-size: 20px; }
.vsep { width: 1px; height: 26px; background: var(--line); }
.crumb { display: flex; align-items: center; gap: 6px; font-size: 15px; min-width: 0; }
.proj { color: var(--text); max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slash { color: var(--text-3); }
.scene-select { max-width: 200px; font-weight: 600; background: transparent; border-color: transparent; font-size: 15px; }
.scene-select:hover { border-color: var(--line); }
button.ghost { background: transparent; border-color: transparent; }
button.big { font-size: 20px; padding: 2px 8px; }
.pill { height: 34px; padding: 0 14px; border-radius: 8px; font-size: 14px; }
.split { display: flex; }
.split .pill:first-child { border-top-right-radius: 0; border-bottom-right-radius: 0; }
.split .caret { padding: 0 7px; border-top-left-radius: 0; border-bottom-left-radius: 0; border-left: none; }
.export { height: 34px; padding: 0 18px; border-radius: 8px; font-size: 15px; }
.menu-wrap { position: relative; }
.menu { position: absolute; top: calc(100% + 6px); left: 0; z-index: 50; background: var(--bg-2); border: 1px solid var(--line); border-radius: 10px; padding: 6px; min-width: 220px; box-shadow: 0 10px 30px rgba(0,0,0,.5); display: flex; flex-direction: column; gap: 2px; }
.menu.right { left: auto; right: 0; }
.menu.down { left: 50%; transform: translateX(-50%); min-width: 140px; }
.menu hr { border: none; border-top: 1px solid var(--line); margin: 4px 0; width: 100%; }
.menu-item { justify-content: flex-start; background: transparent; border: none; width: 100%; padding: 7px 10px; border-radius: 6px; font-size: 13px; }
.menu-item kbd { margin-left: auto; font-size: 11px; color: var(--text-3); }
.menu-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 10px; font-size: 13px; }
.canvas-area { position: absolute; right: 0; bottom: 0; }
.palette { position: absolute; top: 40px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 4px; background: rgba(28,31,36,0.96); border: 1px solid var(--line); border-radius: 12px; padding: 5px; box-shadow: 0 6px 20px rgba(0,0,0,.45); z-index: 4; }
.palette button { width: 40px; height: 36px; justify-content: center; font-size: 17px; background: transparent; border: none; border-radius: 8px; }
.palette button.on { background: var(--accent-soft); color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.psep { width: 1px; height: 22px; background: var(--line); margin: 0 2px; }
.sep { width: 1px; height: 24px; background: var(--line); margin: 0 2px; }
.status { font-size: 12px; padding: 2px 8px; border-radius: 10px; background: var(--bg-3); }
.saved { color: #86efac; }
.dirty, .saving { color: #fcd34d; }
.failed, .conflict { color: #fca5a5; }
.zoom { width: 48px; text-align: center; font-variant-numeric: tabular-nums; }
.body { flex: 1; display: flex; min-height: 0; }
.panel-side { background: var(--bg-2); display: flex; flex-direction: column; min-height: 0; position: relative; }
.left { border-right: 1px solid var(--line); flex-shrink: 0; }
.right { width: 320px; border-left: 1px solid var(--line); flex-shrink: 0; }
.right-body { flex: 1; padding: 10px; }
.resizer { position: absolute; right: -3px; top: 0; bottom: 0; width: 6px; cursor: col-resize; z-index: 5; }
.center { flex: 1; position: relative; min-width: 0; overflow: hidden; }
.float-bar { position: absolute; bottom: 14px; left: 50%; transform: translateX(-50%); background: var(--bg-2); border: 1px solid var(--line); border-radius: 8px; padding: 4px 8px; display: flex; gap: 4px; align-items: center; box-shadow: 0 4px 14px rgba(0,0,0,.4); }
.start-guide { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); background: rgba(24,26,32,0.92); border: 1px dashed var(--accent); border-radius: 12px; padding: 18px 24px; max-width: 460px; pointer-events: none; line-height: 1.7; }
.start-guide h3 { margin: 0 0 6px; }
.start-guide ol { margin: 0 0 6px; padding-left: 20px; }
.tool-hint { position: absolute; top: 84px; left: 50%; transform: translateX(-50%); background: #422006; color: #fcd34d; border-radius: 8px; padding: 6px 12px; display: flex; gap: 8px; align-items: center; }
.ro-banner { position: absolute; bottom: 60px; left: 50%; transform: translateX(-50%); background: #450a0a; color: #fca5a5; border-radius: 8px; padding: 6px 12px; display: flex; gap: 8px; align-items: center; }
.num { min-width: 58px; }
.bsep { width: 1px; height: 16px; background: var(--line); }
.zoombox { display: flex; align-items: center; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.zoombox button { border-radius: 0; padding: 2px 10px; font-size: 13px; }
.zval { min-width: 64px; justify-content: center; font-variant-numeric: tabular-nums; }
.hint-keys { font-size: 11px; }
.statusbar { height: 36px; display: flex; align-items: center; gap: 14px; padding: 0 14px; font-size: 13px !important; background: var(--bg-2); border-top: 1px solid var(--line); font-size: 12px; color: var(--text-2); font-variant-numeric: tabular-nums; flex-shrink: 0; overflow: hidden; white-space: nowrap; }
@media (max-width: 1280px) {
  .right { width: 280px; }
}
</style>
