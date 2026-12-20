<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { SceneRenderer } from '../../render/SceneRenderer.js'
import { useEditorStore } from '../../stores/editor.js'
import { useAssetStore } from '../../stores/assets.js'
import { useCalibrationStore } from '../../stores/calibration.js'
import { getPrefab } from '../../storage/prefabRepo.js'
import { useGameStore } from '../../stores/game.js'
import { drawGameOverlay } from '../../render/gameOverlay.js'

const editor = useEditorStore()
const assets = useAssetStore()
const calib = useCalibrationStore()
const game = useGameStore()
const host = ref(null)
let renderer = null
let dragAsset = null

function fitView() {
  if (host.value) editor.fit({ width: host.value.clientWidth, height: host.value.clientHeight })
}

defineExpose({
  fitView,
  getRenderer: () => renderer,
  viewport: () => ({ width: host.value?.clientWidth || 800, height: host.value?.clientHeight || 600 }),
  centerWorld: () => renderer?.screenToWorld(host.value.getBoundingClientRect().left + host.value.clientWidth / 2, host.value.getBoundingClientRect().top + host.value.clientHeight / 2)
})

onMounted(() => {
  renderer = new SceneRenderer(host.value, {
    resolve: (ref) => assets.resolveRef(ref),
    callbacks: {
      onSelect: (ids, opts) => editor.select(ids, opts),
      onMoveCommit: (moves) => editor.moveObjects(moves),
      onTransformCommit: (updates) => editor.transformObjects(updates),
      onPointerWorld: (w) => (editor.pointer = w),
      onViewChange: (v) => {
        editor.view.zoom = v.zoom
        editor.view.pan = { ...v.pan }
        if (calib.active) renderer.setCalibration(calib.overlay)
      },
      onDblClick: (id) => id && editor.enterGroup(id),
      onToolClick: (w) => {
        calib.click(w)
      },
      onRefPersonMove: (p) => Object.assign(editor.refPerson, p),
      onGamePointer: (type, w, evt, extra) => game.pointer(type, w, evt, extra),
      onGameDblClick: () => game.visible && game.dblclick(),
      drawGame: (ctx, zoom) => {
        if (!game.visible || !editor.doc) return
        drawGameOverlay(ctx, zoom, { doc: editor.doc, sel: game.sel, draft: game.draft, issues: game.issues, radius: game.radius, scenes: game.scenes })
      }
    }
  })
  renderer.setView(editor.view)
  renderer.render(editor.doc)
  renderer.setSelection(editor.selection)
  renderer.setRefPerson(editor.refPerson)
  game.setCenterFn((p) => {
    const w = host.value.clientWidth
    const h = host.value.clientHeight
    editor.view.pan = { x: w / 2 - p.x * editor.view.zoom, y: h / 2 - p.y * editor.view.zoom }
  })
})

onBeforeUnmount(() => renderer?.destroy())

watch(() => editor.tick, () => renderer?.render(editor.doc))
watch(() => editor.selection, (s) => renderer?.setSelection(s))
watch(() => [editor.view.zoom, editor.view.pan.x, editor.view.pan.y], () => {
  if (renderer && (renderer.view.zoom !== editor.view.zoom || renderer.view.pan.x !== editor.view.pan.x || renderer.view.pan.y !== editor.view.pan.y)) renderer.setView(editor.view)
})
watch(() => assets.versionsTick, () => renderer?.render(editor.doc))
watch(() => ({ ...editor.refPerson }), (s) => renderer?.setRefPerson(s), { deep: true })
watch(() => [calib.mode, editor.tool], ([m, t]) => renderer?.setTool(m ? 'calibrate' : t || 'select'))
watch(() => [game.tick, game.visible, editor.tick], () => renderer?.redrawOverlay())
watch(() => game.tool, (t) => host.value && (host.value.style.cursor = t ? 'crosshair' : ''))
watch(() => calib.overlay, (o) => renderer?.setCalibration(o), { deep: true })

// ---------- 從素材面板拖入：半透明預覽，Esc 取消 ----------
function onDragEnter(e) {
  const types = [...e.dataTransfer.types]
  if (!types.includes('application/x-scene-asset') && !types.includes('application/x-scene-prefab')) return
  e.preventDefault()
}
async function onDragOver(e) {
  const types = [...e.dataTransfer.types]
  if (!types.includes('application/x-scene-asset') && !types.includes('application/x-scene-prefab')) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'copy'
  const id = window.__sceneDragAsset
  if (types.includes('application/x-scene-asset') && id) {
    const w = renderer.screenToWorld(e.clientX, e.clientY)
    const alt = e.altKey
    let current = dragAsset
    if (!current || current.id !== id) {
      const a = assets.byId.get(id)
      if (!a) return
      current = { id, revision: a.revision, variant: a.defaultVariant in a.variants ? a.defaultVariant : Object.keys(a.variants)[0] }
      dragAsset = current
      await assets.ensureVersions([{ assetId: id, revision: a.revision }])
      // 等待期間若已放下或離開畫布，就不再顯示預覽
      if (dragAsset !== current || !editor.doc) return
    }
    const info = assets.resolveRef({ assetId: current.id, revision: current.revision, variant: current.variant })
    renderer.showGhost(info, w, editor.doc.grid, editor.doc.view.snapMode, alt)
  }
}
function onDragLeave(e) {
  if (!host.value.contains(e.relatedTarget)) {
    renderer.hideGhost()
    dragAsset = null
  }
}
async function onDrop(e) {
  e.preventDefault()
  renderer.hideGhost()
  dragAsset = null
  const w = renderer.screenToWorld(e.clientX, e.clientY)
  const assetId = e.dataTransfer.getData('application/x-scene-asset')
  const prefabId = e.dataTransfer.getData('application/x-scene-prefab')
  if (assetId) {
    const r = await editor.dropAsset(assetId, w, { snap: !e.altKey })
    if (r === 'background') fitView()
  }
  else if (prefabId) {
    const p = await getPrefab(prefabId)
    if (p) await editor.addPrefab(p, w)
  }
}
</script>

<template>
  <div
    ref="host"
    class="canvas-host"
    data-testid="canvas"
    tabindex="0"
    aria-label="場景畫布"
    @dragenter="onDragEnter"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
  />
</template>

<style scoped>
.canvas-host { position: absolute; inset: 0; background: #15171b; outline: none; }
</style>
