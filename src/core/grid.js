// 座標與吸附合約（PRD 6.1）
// world = (pointer - pan) / zoom；P = O + iU + jV
export const ZOOM_MIN = 0.1
export const ZOOM_MAX = 8

export const GRID_TYPE_LABELS = {
  free: '自由',
  ortho: '正交',
  iso: '等角 2:1',
  custom: '自訂斜網格'
}

export function defaultGrid(type = 'iso', size = [1920, 1080]) {
  if (type === 'ortho') return { type, origin: [0, 0], u: [64, 0], v: [0, 64], step: 1 }
  if (type === 'free') return { type, origin: [0, 0], u: [64, 0], v: [0, 64], step: 1 }
  return { type: 'iso', origin: [Math.round(size[0] / 2), 160], u: [64, 32], v: [-64, 32], step: 1 }
}

export function pointerToWorld(pointer, pan, zoom) {
  return { x: (pointer.x - pan.x) / zoom, y: (pointer.y - pan.y) / zoom }
}

export function worldToScreen(world, pan, zoom) {
  return { x: world.x * zoom + pan.x, y: world.y * zoom + pan.y }
}

export function clampZoom(z) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z))
}

// 以螢幕點為中心縮放，保持游標下世界點不動
export function zoomAround(view, screenPoint, nextZoom) {
  const zoom = clampZoom(nextZoom)
  const world = pointerToWorld(screenPoint, view.pan, view.zoom)
  return { zoom, pan: { x: screenPoint.x - world.x * zoom, y: screenPoint.y - world.y * zoom } }
}

export function fitView(sceneSize, viewport, padding = 40) {
  const zoom = clampZoom(Math.min((viewport.width - padding * 2) / sceneSize[0], (viewport.height - padding * 2) / sceneSize[1]))
  return {
    zoom,
    pan: { x: (viewport.width - sceneSize[0] * zoom) / 2, y: (viewport.height - sceneSize[1] * zoom) / 2 }
  }
}

export function determinant(u, v) {
  return u[0] * v[1] - u[1] * v[0]
}

// 基向量為零或近乎共線：|sin θ| < 0.02
export function isDegenerateBasis(u, v) {
  const lu = Math.hypot(u[0], u[1])
  const lv = Math.hypot(v[0], v[1])
  if (lu < 1e-6 || lv < 1e-6) return true
  return Math.abs(determinant(u, v)) / (lu * lv) < 0.02
}

export function worldToGrid(grid, x, y) {
  const [ox, oy] = grid.origin
  const { u, v } = grid
  const det = determinant(u, v)
  if (Math.abs(det) < 1e-12) return null
  const dx = x - ox
  const dy = y - oy
  return { i: (dx * v[1] - dy * v[0]) / det, j: (u[0] * dy - u[1] * dx) / det }
}

export function gridToWorld(grid, i, j) {
  const [ox, oy] = grid.origin
  return { x: ox + i * grid.u[0] + j * grid.v[0], y: oy + i * grid.u[1] + j * grid.v[1] }
}

// mode: 'full' 整格、'half' 半格、'off' 不吸附。自由網格永不改座標
export function snapPoint(grid, x, y, mode = 'full') {
  if (!grid || grid.type === 'free' || mode === 'off') return { x, y }
  const g = worldToGrid(grid, x, y)
  if (!g) return { x, y }
  const step = (grid.step || 1) * (mode === 'half' ? 0.5 : 1)
  const i = Math.round(g.i / step) * step
  const j = Math.round(g.j / step) * step
  return gridToWorld(grid, i, j)
}

// 由背景上點 O、A、B 與格數建立自訂網格。失敗時回傳 error，不改動呼叫端設定
export function customGridFromPoints(O, A, B, countA, countB) {
  const ca = Number(countA)
  const cb = Number(countB)
  if (!Number.isFinite(ca) || !Number.isFinite(cb) || ca <= 0 || cb <= 0) {
    return { ok: false, error: '格數必須是大於零的數字' }
  }
  const u = [(A.x - O.x) / ca, (A.y - O.y) / ca]
  const v = [(B.x - O.x) / cb, (B.y - O.y) / cb]
  if (isDegenerateBasis(u, v)) {
    return { ok: false, error: '三點近乎共線或距離為零，無法建立網格，已保留上一個設定' }
  }
  return { ok: true, grid: { type: 'custom', origin: [O.x, O.y], u, v, step: 1 } }
}

// 線段與最近格線方向的角度差（度）
export function angleToNearestGridAxis(grid, p1, p2) {
  const seg = Math.atan2(p2.y - p1.y, p2.x - p1.x)
  const axes = [grid.u, grid.v].map((a) => Math.atan2(a[1], a[0]))
  let best = Infinity
  for (const a of axes) {
    let d = Math.abs(seg - a) % Math.PI
    if (d > Math.PI / 2) d = Math.PI - d
    best = Math.min(best, d)
  }
  return (best * 180) / Math.PI
}

// 在可視範圍內產生格線段，用於繪製
export function gridLines(grid, bounds, maxLines = 400) {
  const lines = []
  if (!grid || grid.type === 'free') return lines
  const corners = [
    [bounds.x, bounds.y],
    [bounds.x + bounds.width, bounds.y],
    [bounds.x, bounds.y + bounds.height],
    [bounds.x + bounds.width, bounds.y + bounds.height]
  ].map(([x, y]) => worldToGrid(grid, x, y))
  if (corners.some((c) => !c)) return lines
  const iMin = Math.floor(Math.min(...corners.map((c) => c.i)))
  const iMax = Math.ceil(Math.max(...corners.map((c) => c.i)))
  const jMin = Math.floor(Math.min(...corners.map((c) => c.j)))
  const jMax = Math.ceil(Math.max(...corners.map((c) => c.j)))
  if (iMax - iMin + jMax - jMin > maxLines) return lines
  for (let i = iMin; i <= iMax; i++) {
    const a = gridToWorld(grid, i, jMin)
    const b = gridToWorld(grid, i, jMax)
    lines.push([a.x, a.y, b.x, b.y])
  }
  for (let j = jMin; j <= jMax; j++) {
    const a = gridToWorld(grid, iMin, j)
    const b = gridToWorld(grid, iMax, j)
    lines.push([a.x, a.y, b.x, b.y])
  }
  return lines
}
