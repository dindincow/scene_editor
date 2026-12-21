import { ACTIONS, joinVariant } from '../core/transform.js'
// 解碼前檢查：由檔頭讀取格式、尺寸與動畫標記（不執行任何內容）
export const IMPORT_LIMITS = {
  maxBytes: 25 * 1024 * 1024,
  maxSide: 8192,
  maxPixels: 32_000_000
}

const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }

function u32be(b, o) {
  return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]
}
function u16be(b, o) {
  return (b[o] << 8) + b[o + 1]
}
function u16le(b, o) {
  return b[o] + (b[o + 1] << 8)
}
function u24le(b, o) {
  return b[o] + (b[o + 1] << 8) + (b[o + 2] << 16)
}
function ascii(b, o, n) {
  return String.fromCharCode(...b.slice(o, o + n))
}

function probePng(b) {
  if (b.length < 33 || ascii(b, 12, 4) !== 'IHDR') return { error: 'PNG 檔頭損壞' }
  const width = u32be(b, 16)
  const height = u32be(b, 20)
  // 搜尋 acTL（APNG 動畫）直到 IDAT
  let o = 8
  let animated = false
  while (o + 8 <= b.length) {
    const len = u32be(b, o)
    const type = ascii(b, o + 4, 4)
    if (type === 'acTL') animated = true
    if (type === 'IDAT' || type === 'IEND') break
    o += 12 + len
  }
  return { format: 'png', width, height, animated }
}

function probeJpeg(b) {
  let o = 2
  while (o + 9 < b.length) {
    if (b[o] !== 0xff) return { error: 'JPEG 結構損壞' }
    const marker = b[o + 1]
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      o += 2
      continue
    }
    const len = u16be(b, o + 2)
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      return { format: 'jpeg', height: u16be(b, o + 5), width: u16be(b, o + 7), animated: false }
    }
    o += 2 + len
  }
  return { error: '找不到 JPEG 尺寸資訊' }
}

function probeWebp(b) {
  const chunk = ascii(b, 12, 4)
  if (chunk === 'VP8X') {
    const flags = b[20]
    return { format: 'webp', width: u24le(b, 24) + 1, height: u24le(b, 27) + 1, animated: !!(flags & 0x02) }
  }
  if (chunk === 'VP8L') {
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)
    return { format: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, animated: false }
  }
  if (chunk === 'VP8 ') {
    return { format: 'webp', width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff, animated: false }
  }
  return { error: 'WebP 結構無法辨識' }
}

// bytes: Uint8Array（至少前 64KB）
export function probeImage(bytes) {
  const b = bytes
  if (!b || b.length < 16) return { error: '檔案太小或內容為空' }
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return probePng(b)
  if (b[0] === 0xff && b[1] === 0xd8) return probeJpeg(b)
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return probeWebp(b)
  const head = ascii(b, 0, Math.min(64, b.length)).trim().toLowerCase()
  if (head.startsWith('<svg') || head.startsWith('<?xml') || head.startsWith('<!doctype') || head.startsWith('<html')) {
    return { error: '不支援 SVG／HTML 等文字格式（不會執行其內容）' }
  }
  if (ascii(b, 0, 3) === 'GIF') return { error: '不支援 GIF 格式' }
  return { error: '不支援的檔案格式（首版接受 PNG、靜態 WebP、JPEG）' }
}

export function validateProbe(info, byteSize, limits = IMPORT_LIMITS) {
  if (byteSize > limits.maxBytes) return `檔案超過 ${Math.round(limits.maxBytes / 1048576)} MiB 上限`
  if (info.error) return info.error
  if (info.animated) return '不支援動畫圖檔'
  if (!info.width || !info.height) return '圖片尺寸無效'
  if (info.width > limits.maxSide || info.height > limits.maxSide) return `單邊超過 ${limits.maxSide} px 上限`
  if (info.width * info.height > limits.maxPixels) return '總像素超過 3200 萬上限'
  return null
}

export function mimeOf(format) {
  return MIME[format] || 'application/octet-stream'
}

export function extOf(mime) {
  return mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png'
}

// 依檔名推斷方向變體：sofa_front.png → { base: 'sofa', direction: 'front' }
const SUFFIX = { front: 'front', back: 'back', left: 'left', right: 'right', ne: 'NE', se: 'SE', sw: 'SW', nw: 'NW' }
export function parseDirectionName(fileName) {
  const stem = fileName.replace(/\.[^.]+$/, '')
  const m = stem.match(/^(.*?)[_\-\s](front|back|left|right|ne|se|sw|nw)$/i)
  if (m && m[1]) {
    // 動作：office_sit_SE.png → { base: 'office', direction: 'sit:SE' }
    const a = m[1].match(new RegExp(`^(.+?)[_\\-\\s](${ACTIONS.join('|')})$`, 'i'))
    if (a) return { base: a[1], direction: joinVariant(a[2].toLowerCase(), SUFFIX[m[2].toLowerCase()]) }
    return { base: m[1], direction: SUFFIX[m[2].toLowerCase()] }
  }
  return { base: stem, direction: 'default' }
}
