import Konva from 'konva'
import { drawOrder } from '../core/sort.js'
import { applyImageNode } from './SceneRenderer.js'
import { loadImage, getLoadedImage } from './imageCache.js'

// 以 OffscreenCanvas.convertToBlob 編碼，避免 canvas.toBlob 的閒置排程延遲
async function canvasBlob(canvas, mime, quality) {
  if (typeof OffscreenCanvas === 'function') {
    const off = new OffscreenCanvas(canvas.width, canvas.height)
    off.getContext('2d').drawImage(canvas, 0, 0)
    return off.convertToBlob({ type: mime, quality })
  }
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality))
}

export function estimateExport(doc, pixelRatio) {
  const w = Math.round(doc.size[0] * pixelRatio)
  const h = Math.round(doc.size[1] * pixelRatio)
  return { width: w, height: h, bytes: w * h * 4 }
}

/**
 * 以獨立離屏舞台合成整張場景：不含網格、選框、控制點、隱藏圖層與編輯輔助。
 * 與編輯畫面縮放無關。
 */
export async function renderSceneImage(doc, resolve, { pixelRatio = 1, transparent = true, background = '#ffffff', mime = 'image/png', quality = 0.92 } = {}) {
  const container = document.createElement('div')
  container.style.cssText = 'position:fixed;left:-99999px;top:0;'
  document.body.appendChild(container)
  const [W, H] = doc.size
  const stage = new Konva.Stage({ container, width: W, height: H })
  const layer = new Konva.Layer({ listening: false })
  stage.add(layer)
  let missing = 0
  try {
    if (!transparent) layer.add(new Konva.Rect({ x: 0, y: 0, width: W, height: H, fill: background }))
    const items = []
    if (doc.background && doc.background.visible !== false) items.push({ ...doc.background, scale: doc.background.scale || [1, 1], rotation: 0 })
    for (const { layer: l, objects } of drawOrder(doc, { includeNpcs: true })) {
      if (l.visible === false) continue
      for (const o of objects) if (o.visible !== false && (!o.isNpc || o.assetId)) items.push(o)
    }
    for (const obj of items) {
      const info = resolve(obj)
      let img = null
      if (info && !info.missing) img = getLoadedImage(info.hash) || (await loadImage(info.hash))
      if (!img) missing++
      const node = new Konva.Image({ listening: false })
      applyImageNode(node, obj, img ? info : { missing: true }, img)
      layer.add(node)
    }
    layer.draw()
    const blob = await canvasBlob(stage.toCanvas({ pixelRatio }), mime, quality)
    if (!blob) throw new Error('瀏覽器無法產生圖片，請降低倍率後再試')
    return { blob, missing, width: Math.round(W * pixelRatio), height: Math.round(H * pixelRatio) }
  } finally {
    stage.destroy()
    container.remove()
  }
}

// 場景縮圖（最長邊 320）
export async function renderSceneThumbnail(doc, resolve, size = 320) {
  const ratio = Math.min(1, size / Math.max(doc.size[0], doc.size[1]))
  const { blob } = await renderSceneImage(doc, resolve, { pixelRatio: ratio, transparent: false, background: '#2b2e35', mime: 'image/png' })
  return blob
}
