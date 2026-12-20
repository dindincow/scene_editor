// 圖片快取：hash → HTMLImageElement（Object URL）與共用透明遮罩。離開時回收
const entries = new Map()
let blobLoader = null

export function setBlobLoader(fn) {
  blobLoader = fn
}

export function loadImage(hash) {
  if (!hash) return Promise.resolve(null)
  let e = entries.get(hash)
  if (e) return e.promise
  e = { img: null, url: null, mask: null, failed: false }
  e.promise = (async () => {
    const rec = blobLoader ? await blobLoader(hash) : null
    if (!rec?.blob) {
      e.failed = true
      return null
    }
    e.url = URL.createObjectURL(rec.blob)
    const img = new Image()
    img.decoding = 'async'
    await new Promise((resolve) => {
      img.onload = resolve
      img.onerror = resolve
      img.src = e.url
    })
    if (!img.naturalWidth) {
      e.failed = true
      return null
    }
    e.img = img
    return img
  })()
  entries.set(hash, e)
  return e.promise
}

export function getLoadedImage(hash) {
  return entries.get(hash)?.img || null
}

export function isFailed(hash) {
  return !!entries.get(hash)?.failed
}

// 透明遮罩（最長邊 256），供點擊穿透判斷，同一張圖所有實例共用
export function getAlphaMask(hash) {
  const e = entries.get(hash)
  if (!e?.img) return null
  if (e.mask) return e.mask
  const img = e.img
  const ratio = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.max(1, Math.round(img.naturalWidth * ratio))
  const h = Math.max(1, Math.round(img.naturalHeight * ratio))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  const alpha = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) alpha[i] = data[i * 4 + 3]
  e.mask = { w, h, ratio, alpha }
  return e.mask
}

export function releaseImage(hash) {
  const e = entries.get(hash)
  if (e?.url) URL.revokeObjectURL(e.url)
  entries.delete(hash)
}

export function releaseAll() {
  for (const hash of [...entries.keys()]) releaseImage(hash)
}

let placeholder = null
// 醒目的缺圖佔位圖
export function missingPlaceholder() {
  if (placeholder) return placeholder
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')
  ctx.fillStyle = 'rgba(220,38,38,0.35)'
  ctx.fillRect(0, 0, 128, 128)
  ctx.strokeStyle = '#ef4444'
  ctx.lineWidth = 4
  ctx.strokeRect(2, 2, 124, 124)
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(128, 128)
  ctx.moveTo(128, 0)
  ctx.lineTo(0, 128)
  ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.font = 'bold 22px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('⚠ 缺圖', 64, 72)
  placeholder = c
  return c
}
