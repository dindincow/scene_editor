import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { customGridFromPoints, angleToNearestGridAxis } from '../core/grid.js'
import { useEditorStore } from './editor.js'
import { useUiStore } from './ui.js'

// 背景地板校準：O、A、B 三點 + 兩段格數；家具底邊角度檢查（> 3° 標黃）
export const ANGLE_WARN = 3

export const useCalibrationStore = defineStore('calibration', () => {
  const mode = ref(null) // null | 'grid' | 'measure'
  const points = ref([])
  const measure = ref([])
  const countA = ref(4)
  const countB = ref(4)
  const angle = ref(null)

  const active = computed(() => !!mode.value)
  const overlay = computed(() => {
    if (!mode.value && !points.value.length && !measure.value.length) return null
    const warn = angle.value !== null && angle.value > ANGLE_WARN
    return {
      points: points.value,
      measure: measure.value,
      measureWarn: warn,
      measureText: angle.value !== null ? `與格線差 ${angle.value.toFixed(1)}°${warn ? '（偏差過大）' : ''}` : ''
    }
  })

  function start(m) {
    mode.value = m
    if (m === 'grid') points.value = []
    if (m === 'measure') {
      measure.value = []
      angle.value = null
    }
  }
  function stop() {
    mode.value = null
  }
  function clear() {
    mode.value = null
    points.value = []
    measure.value = []
    angle.value = null
  }

  function click(w) {
    const editor = useEditorStore()
    if (mode.value === 'grid') {
      if (points.value.length >= 3) points.value = []
      points.value = [...points.value, { x: w.x, y: w.y }]
      if (points.value.length === 3) mode.value = null
    } else if (mode.value === 'measure') {
      if (measure.value.length >= 2) measure.value = []
      measure.value = [...measure.value, { x: w.x, y: w.y }]
      if (measure.value.length === 2) {
        angle.value = angleToNearestGridAxis(editor.doc.grid, measure.value[0], measure.value[1])
        mode.value = null
      }
    }
  }

  function apply() {
    const editor = useEditorStore()
    const ui = useUiStore()
    if (points.value.length < 3) return ui.toast('請先在背景上依序點選 O、A、B 三點', 'warn')
    const [O, A, B] = points.value
    const r = customGridFromPoints(O, A, B, countA.value, countB.value)
    if (!r.ok) {
      ui.toast(r.error, 'error', 6000)
      return false
    }
    editor.setGrid(r.grid, '自訂斜網格校準')
    ui.toast('已套用自訂網格。若背景有明顯消失點，單一平行網格無法全圖吻合，建議分區校準或改用自由擺放。', 'ok', 7000)
    return true
  }

  return { mode, points, measure, countA, countB, angle, active, overlay, start, stop, clear, click, apply }
})
