// 最小 PNG 編碼器（RGBA），供測試素材產生使用
import zlib from 'node:zlib'

const table = new Int32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
function crc32(buf) {
  let c = -1
  for (const b of buf) c = table[(c ^ b) & 255] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

// pixel(x, y) => [r, g, b, a]
export function encodePng(width, height, pixel, { animated = false } = {}) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y)
      const o = y * (width * 4 + 1) + 1 + x * 4
      raw[o] = r
      raw[o + 1] = g
      raw[o + 2] = b
      raw[o + 3] = a
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr)]
  if (animated) parts.push(chunk('acTL', Buffer.alloc(8)))
  parts.push(chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)))
  return Buffer.concat(parts)
}

// 等角方塊色塊：在 w×h 畫布底部畫一個菱形（透明背景）
export function isoDiamond(w, h, color, inset = 0) {
  return encodePng(w, h, (x, y) => {
    const cx = w / 2
    const cy = h - h / 4
    const inside = Math.abs(x - cx) / (w / 2 - inset) + Math.abs(y - cy) / (h / 4 - inset / 2) <= 1 || (y > h * 0.25 && y < cy && Math.abs(x - cx) < w / 2 - inset - (y < h / 2 ? 0 : 0))
    return inside ? [...color, 255] : [0, 0, 0, 0]
  })
}
