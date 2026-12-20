<script setup>
// 上方與左側尺規：顯示世界座標，選取物件時標出範圍與錨點位置
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { useEditorStore } from '../../stores/editor.js'
import { useAssetStore } from '../../stores/assets.js'
import { objectBounds } from '../../core/transform.js'

const props = defineProps({ size: { type: Number, default: 24 } })
const editor = useEditorStore()
const assets = useAssetStore()
const top = ref(null)
const left = ref(null)
let ro = null
let raf = 0

function niceStep(zoom) {
  for (const s of [8, 16, 32, 64, 128, 256, 512, 1024, 2048]) if (s * zoom >= 56) return s
  return 4096
}

function selectionInfo() {
  const objs = editor.selectedObjects
  if (!objs.length) return null
  const boxes = objs.map((o) => {
    const info = assets.resolveRef(o)
    return objectBounds(o, info.missing ? { size: [128, 128], anchor: [0.5, 1] } : info.variant)
  })
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return { x, y, r: Math.max(...boxes.map((b) => b.x + b.width)), b: Math.max(...boxes.map((b) => b.y + b.height)), anchor: objs.length === 1 ? { x: objs[0].x, y: objs[0].y } : null }
}

function draw(canvas, horizontal) {
  if (!canvas) return
  const dpr = window.devicePixelRatio || 1
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  if (!w || !h) return
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  const c = canvas.getContext('2d')
  c.setTransform(dpr, 0, 0, dpr, 0, 0)
  c.clearRect(0, 0, w, h)
  c.fillStyle = '#1a1d22'
  c.fillRect(0, 0, w, h)
  const { zoom, pan } = editor.view
  // 尺規與畫布左上角對齊，螢幕位置 = 世界 × 縮放 + 平移
  const offset = horizontal ? pan.x : pan.y
  const length = horizontal ? w : h
  const toPx = (world) => world * zoom + offset
  // 選取範圍
  const sel = selectionInfo()
  if (sel) {
    const a = toPx(horizontal ? sel.x : sel.y)
    const b = toPx(horizontal ? sel.r : sel.b)
    c.fillStyle = 'rgba(45, 214, 166, 0.22)'
    horizontal ? c.fillRect(a, 0, b - a, h) : c.fillRect(0, a, w, b - a)
  }
  const step = niceStep(zoom)
  const minor = step / 4
  const startWorld = Math.floor(-offset / zoom / minor) * minor
  c.strokeStyle = '#4b5260'
  c.fillStyle = '#8b93a3'
  c.font = '10px sans-serif'
  c.lineWidth = 1
  c.beginPath()
  for (let wv = startWorld; toPx(wv) <= length; wv += minor) {
    const p = Math.round(toPx(wv)) + 0.5
    const major = Math.abs(wv % step) < 1e-6
    const len = major ? props.size * 0.6 : props.size * 0.25
    if (horizontal) {
      c.moveTo(p, h)
      c.lineTo(p, h - len)
    } else {
      c.moveTo(w, p)
      c.lineTo(w - len, p)
    }
    if (major) {
      if (horizontal) c.fillText(String(Math.round(wv)), p + 3, 10)
      else {
        c.save()
        c.translate(9, p + 3)
        c.rotate(-Math.PI / 2)
        c.fillText(String(Math.round(wv)), -24, 0)
        c.restore()
      }
    }
  }
  c.stroke()
  if (sel?.anchor) {
    const p = Math.round(toPx(horizontal ? sel.anchor.x : sel.anchor.y)) + 0.5
    c.strokeStyle = '#2dd6a6'
    c.lineWidth = 1.5
    c.beginPath()
    horizontal ? (c.moveTo(p, 0), c.lineTo(p, h)) : (c.moveTo(0, p), c.lineTo(w, p))
    c.stroke()
  }
  if (editor.pointer) {
    const p = Math.round(toPx(horizontal ? editor.pointer.x : editor.pointer.y)) + 0.5
    c.strokeStyle = '#e5e7eb'
    c.lineWidth = 1
    c.beginPath()
    horizontal ? (c.moveTo(p, h - 8), c.lineTo(p, h)) : (c.moveTo(w - 8, p), c.lineTo(w, p))
    c.stroke()
  }
  c.strokeStyle = '#343943'
  c.beginPath()
  horizontal ? (c.moveTo(0, h - 0.5), c.lineTo(w, h - 0.5)) : (c.moveTo(w - 0.5, 0), c.lineTo(w - 0.5, h))
  c.stroke()
}

function redraw() {
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(() => {
    draw(top.value, true)
    draw(left.value, false)
  })
}

watch(() => [editor.view.zoom, editor.view.pan.x, editor.view.pan.y, editor.tick, editor.selection, editor.pointer?.x, editor.pointer?.y, assets.versionsTick], redraw)
onMounted(() => {
  ro = new ResizeObserver(redraw)
  ro.observe(top.value)
  ro.observe(left.value)
  redraw()
})
onBeforeUnmount(() => {
  ro?.disconnect()
  cancelAnimationFrame(raf)
})
</script>

<template>
  <div class="corner" :style="{ width: size + 'px', height: size + 'px' }" />
  <canvas ref="top" class="ruler top" :style="{ left: size + 'px', height: size + 'px' }" />
  <canvas ref="left" class="ruler left" :style="{ top: size + 'px', width: size + 'px' }" />
</template>

<style scoped>
.corner { position: absolute; left: 0; top: 0; background: #1a1d22; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); z-index: 3; }
.ruler { position: absolute; display: block; z-index: 3; pointer-events: none; }
.ruler.top { top: 0; right: 0; width: calc(100% - 24px); }
.ruler.left { left: 0; bottom: 0; height: calc(100% - 24px); }
</style>
