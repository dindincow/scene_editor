// 多邊形幾何：編輯器檢查、遊戲執行與匯出共用。點格式一律為 [x, y]（世界像素或局部像素）
const EPS = 1e-9

export function polygonArea(points) {
  let s = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i]
    const [x2, y2] = points[(i + 1) % points.length]
    s += x1 * y2 - x2 * y1
  }
  return s / 2
}

function cross(o, a, b) {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
}

function onSegment(p, a, b) {
  return Math.min(a[0], b[0]) - EPS <= p[0] && p[0] <= Math.max(a[0], b[0]) + EPS && Math.min(a[1], b[1]) - EPS <= p[1] && p[1] <= Math.max(a[1], b[1]) + EPS
}

export function segmentsIntersect(a, b, c, d) {
  const d1 = cross(c, d, a)
  const d2 = cross(c, d, b)
  const d3 = cross(a, b, c)
  const d4 = cross(a, b, d)
  if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) return true
  if (Math.abs(d1) <= EPS && onSegment(a, c, d)) return true
  if (Math.abs(d2) <= EPS && onSegment(b, c, d)) return true
  if (Math.abs(d3) <= EPS && onSegment(c, a, b)) return true
  if (Math.abs(d4) <= EPS && onSegment(d, a, b)) return true
  return false
}

export function isSelfIntersecting(points) {
  const n = points.length
  for (let i = 0; i < n; i++) {
    const a = points[i]
    const b = points[(i + 1) % n]
    for (let j = i + 1; j < n; j++) {
      // 跳過相鄰邊（共用頂點）
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue
      if (segmentsIntersect(a, b, points[j], points[(j + 1) % n])) return true
    }
  }
  return false
}

// 區域規則：至少三個不共線點、無 NaN、不自交、面積不為零
export function validatePolygon(points) {
  if (!Array.isArray(points) || points.length < 3) return { ok: false, error: '至少需要三個點' }
  if (!points.every((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))) return { ok: false, error: '座標含無效數值' }
  if (Math.abs(polygonArea(points)) < 1) return { ok: false, error: '所有點共線或面積為零' }
  if (isSelfIntersecting(points)) return { ok: false, error: '多邊形的邊互相交叉（自交）' }
  return { ok: true }
}

export function pointInPolygon(x, y, points) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]
    const [xj, yj] = points[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function distPointSegment(px, py, a, b) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  let t = len2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / len2 : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy))
}

export function distToEdges(x, y, points) {
  let best = Infinity
  for (let i = 0; i < points.length; i++) best = Math.min(best, distPointSegment(x, y, points[i], points[(i + 1) % points.length]))
  return best
}

// 圓形是否接觸多邊形（圓心在內或邊在半徑內）
export function circleTouchesPolygon(x, y, r, points) {
  return pointInPolygon(x, y, points) || distToEdges(x, y, points) < r
}

// 圓形是否完整落在多邊形內
export function circleInsidePolygon(x, y, r, points) {
  return pointInPolygon(x, y, points) && distToEdges(x, y, points) >= r
}

export function rectPoints(x1, y1, x2, y2) {
  const l = Math.min(x1, x2)
  const r = Math.max(x1, x2)
  const t = Math.min(y1, y2)
  const b = Math.max(y1, y2)
  return [[l, t], [r, t], [r, b], [l, b]]
}

export function polygonCentroid(points) {
  const n = points.length || 1
  return [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n]
}

// 在距離最近的邊上插入頂點，回傳新陣列與插入索引
export function insertVertexNear(points, x, y) {
  let best = Infinity
  let at = 0
  for (let i = 0; i < points.length; i++) {
    const d = distPointSegment(x, y, points[i], points[(i + 1) % points.length])
    if (d < best) {
      best = d
      at = i + 1
    }
  }
  const next = points.map((p) => [...p])
  next.splice(at, 0, [x, y])
  return { points: next, index: at, distance: best }
}

export function nearestVertex(points, x, y) {
  let best = Infinity
  let index = -1
  points.forEach((p, i) => {
    const d = Math.hypot(p[0] - x, p[1] - y)
    if (d < best) {
      best = d
      index = i
    }
  })
  return { index, distance: best }
}

export function translatePoints(points, dx, dy) {
  return points.map(([x, y]) => [x + dx, y + dy])
}
