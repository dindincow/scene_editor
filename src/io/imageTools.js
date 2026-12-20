// 瀏覽器端圖像工具：解碼驗證、縮圖、透明邊界
export const THUMB_SIZE = 192

export async function decodeBlob(blob) {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob)
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('圖片無法解碼'))
    }
    img.src = url
  })
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

async function canvasToBlob(canvas, type = 'image/png', quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality })
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('無法輸出圖片'))), type, quality))
}

// 最長邊 192 px 縮圖（保留透明）
export async function makeThumbnail(source, crop = null, size = THUMB_SIZE) {
  const [cx, cy, cw, ch] = crop || [0, 0, source.width, source.height]
  const ratio = Math.min(1, size / Math.max(cw, ch))
  const w = Math.max(1, Math.round(cw * ratio))
  const h = Math.max(1, Math.round(ch * ratio))
  const canvas = makeCanvas(w, h)
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, cx, cy, cw, ch, 0, 0, w, h)
  return canvasToBlob(canvas, 'image/png')
}

// 透明邊界：回傳非透明像素外接框 [x, y, w, h]；全透明回傳原尺寸
export function alphaBounds(source, threshold = 8) {
  const w = source.width
  const h = source.height
  const canvas = makeCanvas(w, h)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(source, 0, 0)
  const data = ctx.getImageData(0, 0, w, h).data
  let minX = w
  let minY = h
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < h; y++) {
    const row = y * w * 4
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > threshold) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return [0, 0, w, h]
  return [minX, minY, maxX - minX + 1, maxY - minY + 1]
}

export function hasTransparency(source) {
  const [x, y, w, h] = alphaBounds(source, 250)
  return !(x === 0 && y === 0 && w === source.width && h === source.height)
}

export { canvasToBlob, makeCanvas }
