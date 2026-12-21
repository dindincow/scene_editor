// 物件變換：先裁切、扣除錨點、以錨點為中心縮放／翻轉、旋轉，再平移（PRD 6.1-5）
// 仿射矩陣以 [a, b, c, d, e, f] 表示：x' = a*x + c*y + e, y' = b*x + d*y + f

export const DIRECTIONS = ['default', 'front', 'back', 'left', 'right', 'NE', 'SE', 'SW', 'NW']
export const DIRECTION_LABELS = {
  default: '預設',
  front: '正面',
  back: '背面',
  left: '左側',
  right: '右側',
  NE: '東北 NE',
  SE: '東南 SE',
  SW: '西南 SW',
  NW: '西北 NW'
}

// 動作：方向圖的 key 為「方向」（站立）或「動作:方向」，例如 sit:SE
export const ACTIONS = ['stand', 'walk1', 'walk2', 'sit', 'type', 'drink', 'doze', 'phone', 'arms', 'tray', 'work']
export const ACTION_LABELS = { stand: '站立', walk1: '走路 1', walk2: '走路 2', sit: '坐著', type: '打字', drink: '喝咖啡', doze: '打瞌睡', phone: '講手機', arms: '抱胸', tray: '端盤子', work: '吧台工作' }
export function splitVariant(key = '') {
  const i = key.indexOf(':')
  return i < 0 ? { action: 'stand', dir: key } : { action: key.slice(0, i), dir: key.slice(i + 1) }
}
export function joinVariant(action, dir) {
  return !action || action === 'stand' ? dir : `${action}:${dir}`
}
export function variantLabel(key) {
  const { action, dir } = splitVariant(key)
  const d = DIRECTION_LABELS[dir] || dir
  return action === 'stand' ? d : `${ACTION_LABELS[action] || action}・${d}`
}
// 素材有哪些動作（依 ACTIONS 順序）
export function actionsOf(variants = {}) {
  const set = new Set(Object.keys(variants).map((k) => splitVariant(k).action))
  return [...ACTIONS.filter((a) => set.has(a)), ...[...set].filter((a) => !ACTIONS.includes(a))]
}

export function variantCrop(variant) {
  if (variant?.crop && variant.crop.length === 4) return variant.crop
  const [w, h] = variant?.size || [64, 64]
  return [0, 0, w, h]
}

// 顯示基準尺寸：裁切後寬高 × 方向圖自己的基準比例
export function displaySize(variant) {
  const c = variantCrop(variant)
  const s = variant?.baseScale || 1
  return [c[2] * s, c[3] * s]
}

export function multiply(m1, m2) {
  const [a1, b1, c1, d1, e1, f1] = m1
  const [a2, b2, c2, d2, e2, f2] = m2
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1
  ]
}

export function applyMatrix(m, x, y) {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] }
}

export function invertMatrix(m) {
  const [a, b, c, d, e, f] = m
  const det = a * d - b * c
  if (Math.abs(det) < 1e-12) return null
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

// 錨點座標系 → 世界（不含錨點偏移）
export function anchorMatrix(obj) {
  const rad = ((obj.rotation || 0) * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const sx = (obj.scale?.[0] ?? 1) * (obj.flipX ? -1 : 1)
  const sy = (obj.scale?.[1] ?? 1) * (obj.flipY ? -1 : 1)
  return [cos * sx, sin * sx, -sin * sy, cos * sy, obj.x, obj.y]
}

// 圖像局部像素（裁切後左上為 0,0）→ 世界
export function objectMatrix(obj, variant) {
  const [w, h] = displaySize(variant)
  const anchor = variant?.anchor || [0.5, 1]
  return multiply(anchorMatrix(obj), [1, 0, 0, 1, -anchor[0] * w, -anchor[1] * h])
}

export function objectCorners(obj, variant) {
  const [w, h] = displaySize(variant)
  const m = objectMatrix(obj, variant)
  return [applyMatrix(m, 0, 0), applyMatrix(m, w, 0), applyMatrix(m, w, h), applyMatrix(m, 0, h)]
}

export function boundsOfPoints(points) {
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

export function objectBounds(obj, variant) {
  return boundsOfPoints(objectCorners(obj, variant))
}

// 碰撞多邊形：相對錨點的局部像素 → 世界
export function colliderToWorld(obj, points) {
  const m = anchorMatrix(obj)
  return (points || []).map(([x, y]) => {
    const p = applyMatrix(m, x, y)
    return [p.x, p.y]
  })
}

// 世界點是否落在物件圖像矩形內（透明判斷由渲染器處理）
export function hitObjectRect(obj, variant, wx, wy) {
  const inv = invertMatrix(objectMatrix(obj, variant))
  if (!inv) return false
  const p = applyMatrix(inv, wx, wy)
  const [w, h] = displaySize(variant)
  return p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h
}
