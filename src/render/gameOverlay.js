// 遊戲編輯輔助線：只畫在編輯器的 overlay，不進任何匯出
import { colliderToWorld } from '../core/transform.js'
import { interactionStandWorld, findOwner, entityLocation } from '../core/gameplay.js'
import { polygonCentroid } from '../core/geometry.js'

const COLORS = {
  walkArea: ['rgba(34,197,94,0.14)', '#22c55e'],
  blockArea: ['rgba(239,68,68,0.18)', '#ef4444'],
  portal: ['rgba(168,85,247,0.2)', '#a855f7'],
  collider: ['rgba(249,115,22,0.18)', '#f97316']
}

function poly(c, pts) {
  c.beginPath()
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  c.closePath()
}

function label(c, text, x, y, z, color = '#fff') {
  c.font = `${12 / z}px sans-serif`
  const w = c.measureText(text).width
  c.fillStyle = 'rgba(0,0,0,0.65)'
  c.fillRect(x - 3 / z, y - 12 / z, w + 6 / z, 15 / z)
  c.fillStyle = color
  c.fillText(text, x, y)
}

/**
 * @param c CanvasRenderingContext2D（已套用世界變換）
 * @param state { doc, sel, draft, issues, radius, scenes }
 */
export function drawGameOverlay(c, z, state) {
  const { doc, sel, draft, issues = [], radius = 8 } = state
  if (!doc) return
  c.save()
  c.lineWidth = 1.5 / z
  const isSel = (kind, id) => sel && sel.kind === kind && sel.id === id
  const handles = []

  const drawArea = (kind, e, text) => {
    if (!e.points?.length) return
    const [fill, stroke] = COLORS[kind]
    poly(c, e.points)
    c.fillStyle = fill
    c.fill()
    c.setLineDash(e.enabled === false ? [6 / z, 4 / z] : [])
    c.strokeStyle = stroke
    c.lineWidth = (isSel(kind, e.id) ? 3 : 1.5) / z
    c.stroke()
    c.setLineDash([])
    const [cx, cy] = polygonCentroid(e.points)
    label(c, text + (e.enabled === false ? '（停用）' : ''), cx - 20 / z, cy, z, stroke)
    if (isSel(kind, e.id)) handles.push(...e.points.map((p, i) => ({ p, active: sel.vertex === i, color: stroke })))
  }

  doc.walkAreas.forEach((a, i) => drawArea('walkArea', a, a.name || `可走 ${i + 1}`))
  doc.blockAreas.forEach((a, i) => drawArea('blockArea', a, a.name || `阻擋 ${i + 1}`))

  // 物件碰撞
  for (const o of doc.objects) {
    if (!o.collider?.length) continue
    const pts = colliderToWorld(o, o.collider)
    const selected = isSel('collider', o.id)
    poly(c, pts)
    c.fillStyle = o.enabled === false ? 'rgba(148,163,184,0.12)' : COLORS.collider[0]
    c.fill()
    c.setLineDash(o.enabled === false ? [5 / z, 4 / z] : [])
    c.strokeStyle = o.enabled === false ? '#94a3b8' : COLORS.collider[1]
    c.lineWidth = (selected ? 3 : 1.2) / z
    c.stroke()
    c.setLineDash([])
    if (selected) handles.push(...pts.map((p, i) => ({ p, active: sel.vertex === i, color: COLORS.collider[1] })))
  }

  doc.portals.forEach((p, i) => {
    const target = state.scenes?.get(p.targetSceneId)
    drawArea('portal', p, `${p.name || `傳送 ${i + 1}`} → ${target ? target.name : p.targetSceneId ? '（不存在）' : '未設定'}`)
  })

  // NPC 腳底
  for (const n of doc.npcs) {
    c.beginPath()
    c.ellipse(n.x, n.y, n.radius || 10, (n.radius || 10) / 2, 0, 0, Math.PI * 2)
    c.strokeStyle = isSel('npc', n.id) ? '#fde047' : '#f59e0b'
    c.lineWidth = (isSel('npc', n.id) ? 3 : 1.5) / z
    c.stroke()
    if (isSel('npc', n.id)) {
      c.strokeRect(n.x - 22, n.y - 120, 44, 130)
    }
    label(c, `${n.name || 'NPC'}${n.eventId ? ' 💬' : ''}`, n.x + 14 / z, n.y + 14 / z, z, '#fcd34d')
  }

  // 互動：熱區圓、站位、連線
  for (const it of doc.interactions) {
    const stand = interactionStandWorld(doc, it)
    const owner = findOwner(doc, it.ownerId)
    if (!stand) continue
    const selected = isSel('interaction', it.id)
    if (owner) {
      c.beginPath()
      c.moveTo(owner.entity.x, owner.entity.y)
      c.lineTo(stand.x, stand.y)
      c.setLineDash([4 / z, 3 / z])
      c.strokeStyle = '#facc15'
      c.lineWidth = 1 / z
      c.stroke()
      c.setLineDash([])
    }
    c.beginPath()
    c.arc(stand.x, stand.y, it.radius || 24, 0, Math.PI * 2)
    c.fillStyle = selected ? 'rgba(250,204,21,0.22)' : 'rgba(250,204,21,0.1)'
    c.fill()
    c.strokeStyle = '#facc15'
    c.lineWidth = (selected ? 2.5 : 1) / z
    c.stroke()
    c.beginPath()
    c.arc(stand.x, stand.y, radius, 0, Math.PI * 2)
    c.fillStyle = '#facc15'
    c.fill()
    label(c, `${it.name || '互動'}：${it.eventId || '未設定'}`, stand.x + 10 / z, stand.y - 10 / z, z, '#fde68a')
  }

  // 出生點
  for (const s of doc.spawns) {
    const selected = isSel('spawn', s.id)
    c.beginPath()
    c.arc(s.x, s.y, radius, 0, Math.PI * 2)
    c.fillStyle = 'rgba(56,189,248,0.35)'
    c.fill()
    c.strokeStyle = selected ? '#fff' : '#38bdf8'
    c.lineWidth = (selected ? 3 : 2) / z
    c.stroke()
    const ang = { SE: 0.46, SW: 2.68, NE: -0.46, NW: -2.68, front: 1.57, back: -1.57, left: 3.14, right: 0, default: 1.57 }[s.facing] ?? 1.57
    c.beginPath()
    c.moveTo(s.x, s.y)
    c.lineTo(s.x + Math.cos(ang) * 22, s.y + Math.sin(ang) * 22)
    c.stroke()
    label(c, s.name || '出生點', s.x + 12 / z, s.y - 12 / z, z, '#7dd3fc')
  }

  // 已選多邊形的頂點把手
  for (const h of handles) {
    c.beginPath()
    c.arc(h.p[0], h.p[1], (h.active ? 6 : 4.5) / z, 0, Math.PI * 2)
    c.fillStyle = h.active ? '#fff' : h.color
    c.fill()
    c.strokeStyle = '#111'
    c.lineWidth = 1 / z
    c.stroke()
  }

  // 繪製中
  if (draft?.rect) {
    const [x1, y1, x2, y2] = draft.rect
    c.setLineDash([6 / z, 4 / z])
    c.strokeStyle = '#fff'
    c.lineWidth = 1.5 / z
    c.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1))
    c.setLineDash([])
  }
  if (draft?.points?.length) {
    c.beginPath()
    draft.points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
    if (draft.cursor) c.lineTo(draft.cursor[0], draft.cursor[1])
    c.strokeStyle = '#fff'
    c.lineWidth = 1.5 / z
    c.stroke()
    draft.points.forEach(([x, y], i) => {
      c.beginPath()
      c.arc(x, y, (i === 0 ? 6 : 4) / z, 0, Math.PI * 2)
      c.fillStyle = i === 0 ? '#facc15' : '#fff'
      c.fill()
    })
  }

  // 檢查清單錯誤位置
  for (const iss of issues) {
    const loc = entityLocation(doc, iss.target)
    if (!loc) continue
    c.beginPath()
    c.arc(loc.x, loc.y - 26 / z, 9 / z, 0, Math.PI * 2)
    c.fillStyle = iss.level === 'error' ? '#dc2626' : '#d97706'
    c.fill()
    c.fillStyle = '#fff'
    c.font = `bold ${12 / z}px sans-serif`
    c.fillText('!', loc.x - 2 / z, loc.y - 22 / z)
  }
  c.restore()
}
