// 遊戲資料：可走區、阻擋、出生點、NPC、傳送點、互動與事件白名單。
// 純函式，編輯器、檢查清單與未來的遊戲載入頁共用。
import { newId } from './id.js'
import { anchorMatrix, applyMatrix, colliderToWorld, DIRECTIONS } from './transform.js'
import { validatePolygon, pointInPolygon, circleTouchesPolygon, distToEdges, polygonCentroid } from './geometry.js'

export const DEFAULT_RADIUS = 8
export const NPC_RADIUS = 10

// 事件白名單：只儲存類型與資料，不允許任何腳本
export const EVENT_TYPES = {
  'dialogue.open': {
    label: '開啟對話',
    fields: [
      { key: 'speaker', label: '說話者', type: 'text' },
      { key: 'text', label: '對話內容', type: 'textarea', required: true }
    ]
  },
  'ad.offer': {
    label: '洽談通告',
    fields: [
      { key: 'title', label: '通告名稱', type: 'text', required: true },
      { key: 'reward', label: '酬勞', type: 'number', min: 0 },
      { key: 'text', label: '說明', type: 'textarea' }
    ]
  },
  'scene.change': {
    label: '切換場景',
    fields: [
      { key: 'targetSceneId', label: '目標場景', type: 'scene', required: true },
      { key: 'targetSpawnId', label: '目標出生點', type: 'spawn', required: true }
    ]
  }
}

export const PORTAL_TRIGGERS = { enter: '進入區域即觸發', interact: '按互動鍵觸發' }

export function defaultPayload(eventId) {
  const def = EVENT_TYPES[eventId]
  if (!def) return {}
  const p = {}
  for (const f of def.fields) p[f.key] = f.type === 'number' ? 0 : ''
  return p
}

// 依白名單檢查事件資料；回傳錯誤字串陣列
export function validateEvent(eventId, payload, ctx = {}) {
  if (!eventId) return ['未指定事件']
  const def = EVENT_TYPES[eventId]
  if (!def) return [`事件「${eventId}」不在允許清單（${Object.keys(EVENT_TYPES).join('、')}）`]
  const errors = []
  const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null
  if (!data) return ['事件資料格式錯誤']
  for (const key of Object.keys(data)) if (!def.fields.some((f) => f.key === key)) errors.push(`不允許的欄位「${key}」`)
  for (const f of def.fields) {
    const v = data[f.key]
    const empty = v === undefined || v === null || v === ''
    if (f.required && empty) errors.push(`「${f.label}」未填寫`)
    if (!empty && f.type === 'number' && (!Number.isFinite(v) || (f.min !== undefined && v < f.min))) errors.push(`「${f.label}」需為有效數字`)
    if (!empty && (f.type === 'text' || f.type === 'textarea') && typeof v !== 'string') errors.push(`「${f.label}」需為文字`)
  }
  if (eventId === 'scene.change' && ctx.scenes && data.targetSceneId) {
    const target = ctx.scenes.get(data.targetSceneId)
    if (!target) errors.push('目標場景不存在')
    else if (data.targetSpawnId && !target.spawns.some((s) => s.id === data.targetSpawnId)) errors.push(`目標場景「${target.name}」沒有指定的出生點`)
  }
  return errors
}

// ---------- 建立 ----------
export function createArea(points, prefix = 'wa') {
  return { id: newId(prefix), name: '', points: points.map((p) => [...p]), enabled: true }
}
export function createSpawn(x, y) {
  return { id: newId('sp'), name: '', x, y, facing: 'SE' }
}
export function createNpc(x, y) {
  return { id: newId('npc'), name: 'NPC', assetId: null, revision: null, variant: 'default', x, y, facing: 'SE', eventId: '', payload: {} }
}
export function createPortal(points) {
  return { id: newId('pt'), name: '', points: points.map((p) => [...p]), targetSceneId: '', targetSpawnId: '', trigger: 'enter', enabled: true }
}
export function createInteraction(ownerId, localStand = [0, 40]) {
  return { id: newId('it'), name: '', ownerId, localStand: [...localStand], standByVariant: {}, radius: 24, eventId: 'dialogue.open', payload: defaultPayload('dialogue.open') }
}

// ---------- 世界座標 ----------
export function findOwner(doc, ownerId) {
  const o = (doc.objects || []).find((x) => x.id === ownerId)
  if (o) return { kind: 'object', entity: o }
  const n = (doc.npcs || []).find((x) => x.id === ownerId)
  if (n) return { kind: 'npc', entity: n }
  return null
}

// 互動局部站位（相對擁有者錨點）。物件優先使用目前方向的站位，再套用縮放／翻轉／旋轉
export function localStandOf(doc, it) {
  const owner = findOwner(doc, it.ownerId)
  if (owner?.kind === 'object') {
    const byV = it.standByVariant?.[owner.entity.variant]
    if (byV) return byV
  }
  return it.localStand || [0, 0]
}

export function interactionStandWorld(doc, it) {
  const owner = findOwner(doc, it.ownerId)
  if (!owner) return null
  const local = localStandOf(doc, it)
  if (owner.kind === 'npc') return { x: owner.entity.x + local[0], y: owner.entity.y + local[1] }
  return applyMatrix(anchorMatrix(owner.entity), local[0], local[1])
}

// 世界座標 → 擁有者局部站位
export function worldToLocalStand(owner, x, y) {
  if (owner.kind === 'npc') return [x - owner.entity.x, y - owner.entity.y]
  const m = anchorMatrix(owner.entity)
  const det = m[0] * m[3] - m[1] * m[2]
  if (Math.abs(det) < 1e-12) return [0, 0]
  const dx = x - m[4]
  const dy = y - m[5]
  return [(m[3] * dx - m[2] * dy) / det, (-m[1] * dx + m[0] * dy) / det]
}

export function objectBlocks(obj) {
  return obj.enabled !== false && Array.isArray(obj.collider) && obj.collider.length >= 3
}

// 所有阻擋：固定阻擋區、啟用中的物件碰撞（不論是否隱藏）、NPC 腳底
export function collectBlockers(doc) {
  const polys = []
  for (const a of doc.blockAreas || []) if (a.enabled !== false && a.points?.length >= 3) polys.push({ kind: 'blockArea', id: a.id, points: a.points })
  for (const o of doc.objects || []) if (objectBlocks(o)) polys.push({ kind: 'object', id: o.id, points: colliderToWorld(o, o.collider) })
  const circles = (doc.npcs || []).map((n) => ({ kind: 'npc', id: n.id, x: n.x, y: n.y, r: n.radius || NPC_RADIUS }))
  return { polys, circles }
}

export function walkPolygons(doc) {
  const list = (doc.walkAreas || []).filter((a) => a.enabled !== false && a.points?.length >= 3).map((a) => a.points)
  if (list.length) return list
  const [W, H] = doc.size
  return [[[0, 0], [W, 0], [W, H], [0, H]]]
}

/**
 * 腳底圓形是否可站立：整個圓在可走區（聯集）內且不接觸任何障礙。
 * 回傳 { ok, reason, blocker }
 */
export function standCheck(doc, x, y, r = DEFAULT_RADIUS, { ignore = null, blockers = null } = {}) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, reason: '座標無效' }
  const walks = walkPolygons(doc)
  const samples = [[x, y]]
  for (let k = 0; k < 8; k++) samples.push([x + Math.cos((k * Math.PI) / 4) * r, y + Math.sin((k * Math.PI) / 4) * r])
  for (const [sx, sy] of samples) {
    if (!walks.some((p) => pointInPolygon(sx, sy, p))) return { ok: false, reason: '不在可走區內' }
  }
  const b = blockers || collectBlockers(doc)
  for (const p of b.polys) {
    if (p.id === ignore) continue
    if (circleTouchesPolygon(x, y, r, p.points)) return { ok: false, reason: p.kind === 'object' ? '被物件碰撞區擋住' : '在阻擋區內', blocker: p }
  }
  for (const c of b.circles) {
    if (c.id === ignore) continue
    if (Math.hypot(c.x - x, c.y - y) < c.r + r) return { ok: false, reason: '與 NPC 重疊', blocker: c }
  }
  return { ok: true }
}

// 以螺旋搜尋最近的可站位置（供「修復」使用）
export function nearestStandable(doc, x, y, r = DEFAULT_RADIUS, { step = 8, maxRadius = 600, ignore = null } = {}) {
  const blockers = collectBlockers(doc)
  if (standCheck(doc, x, y, r, { ignore, blockers }).ok) return { x, y }
  for (let rad = step; rad <= maxRadius; rad += step) {
    const n = Math.max(8, Math.round((2 * Math.PI * rad) / step))
    let best = null
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2
      const px = Math.round(x + Math.cos(a) * rad)
      const py = Math.round(y + Math.sin(a) * rad)
      if (standCheck(doc, px, py, r, { ignore, blockers }).ok) {
        const d = Math.hypot(px - x, py - y)
        if (!best || d < best.d) best = { x: px, y: py, d }
      }
    }
    if (best) return { x: best.x, y: best.y }
  }
  return null
}

// ---------- 檢查清單 ----------
/**
 * @param doc 目前場景
 * @param ctx { sceneId, scenes: Map<id,{name,spawns,portals}>, radius, variantInfo(obj) => {hasCollider, anyCollider} }
 * @returns [{ level: 'error'|'warn', code, message, target: {kind,id}, fix? }]
 */
export function validateScene(doc, ctx = {}) {
  const issues = []
  const r = ctx.radius ?? doc.game?.radius ?? DEFAULT_RADIUS
  const add = (level, code, message, target, fix = null) => issues.push({ level, code, message, target, fix })
  const blockers = collectBlockers(doc)
  const scenes = ctx.scenes || new Map()
  const sceneId = ctx.sceneId || doc.sceneId

  // 重複 ID
  const seen = new Map()
  const all = [
    ...(doc.objects || []).map((e) => ['object', e]),
    ...(doc.groups || []).map((e) => ['group', e]),
    ...(doc.walkAreas || []).map((e) => ['walkArea', e]),
    ...(doc.blockAreas || []).map((e) => ['blockArea', e]),
    ...(doc.spawns || []).map((e) => ['spawn', e]),
    ...(doc.npcs || []).map((e) => ['npc', e]),
    ...(doc.portals || []).map((e) => ['portal', e]),
    ...(doc.interactions || []).map((e) => ['interaction', e])
  ]
  for (const [kind, e] of all) {
    if (!e.id) add('error', 'missing-id', '有實體缺少 ID', { kind, id: null })
    else if (seen.has(e.id)) add('error', 'duplicate-id', `ID「${e.id}」重複`, { kind, id: e.id }, { type: 'regenerate-id' })
    else seen.set(e.id, kind)
  }

  // 幾何
  const checkPoly = (kind, e, label) => {
    const v = validatePolygon(e.points)
    if (!v.ok) add('error', 'bad-polygon', `${label}：${v.error}`, { kind, id: e.id })
  }
  ;(doc.walkAreas || []).forEach((a, i) => checkPoly('walkArea', a, `可走區 ${a.name || i + 1}`))
  ;(doc.blockAreas || []).forEach((a, i) => checkPoly('blockArea', a, `阻擋區 ${a.name || i + 1}`))
  ;(doc.portals || []).forEach((p, i) => checkPoly('portal', p, `傳送點 ${p.name || i + 1}`))
  for (const o of doc.objects || []) {
    if (o.collider && o.collider.length) {
      const v = validatePolygon(o.collider)
      if (!v.ok) add('error', 'bad-collider', `物件「${o.name || o.id}」碰撞區：${v.error}`, { kind: 'object', id: o.id })
    }
    if (objectBlocks(o) && o.visible === false) add('warn', 'hidden-blocking', `物件「${o.name || o.id}」已隱藏但碰撞仍啟用，遊戲中會擋路`, { kind: 'object', id: o.id }, { type: 'disable-collider' })
    if (ctx.variantInfo) {
      const vi = ctx.variantInfo(o)
      if (vi && !vi.hasCollider && vi.anyCollider) add('warn', 'variant-no-collider', `物件「${o.name || o.id}」的 ${o.variant} 方向沒有碰撞資料，請補畫`, { kind: 'object', id: o.id })
    }
  }

  // 出生點
  const spawns = doc.spawns || []
  if (!spawns.length && ((doc.portals || []).length || (doc.npcs || []).length || (doc.interactions || []).length)) add('warn', 'no-spawn', '場景有遊戲資料但沒有出生點，主角無法進入', { kind: 'scene', id: null })
  const inbound = new Set()
  for (const [id, s] of scenes) {
    if (id === sceneId) continue
    for (const p of s.portals || []) if (p.targetSceneId === sceneId && p.targetSpawnId) inbound.add(p.targetSpawnId)
  }
  for (const p of doc.portals || []) if (p.targetSceneId === sceneId && p.targetSpawnId) inbound.add(p.targetSpawnId)
  spawns.forEach((s, i) => {
    const c = standCheck(doc, s.x, s.y, r, { blockers })
    if (!c.ok) add('error', 'spawn-blocked', `出生點 ${s.name || s.id}：${c.reason}`, { kind: 'spawn', id: s.id }, { type: 'move-spawn' })
    if (i > 0 && !inbound.has(s.id)) add('warn', 'orphan-spawn', `出生點 ${s.name || s.id} 不是預設出生點，也沒有任何傳送點指向它（孤立出生點）`, { kind: 'spawn', id: s.id })
    for (const p of doc.portals || []) {
      if (p.enabled !== false && p.trigger === 'enter' && p.points?.length >= 3 && pointInPolygon(s.x, s.y, p.points)) add('warn', 'spawn-in-portal', `出生點 ${s.name || s.id} 位於「進入即觸發」的傳送點內，可能造成來回傳送`, { kind: 'spawn', id: s.id })
    }
  })

  // 傳送點
  for (const p of doc.portals || []) {
    const label = `傳送點 ${p.name || p.id}`
    if (!PORTAL_TRIGGERS[p.trigger]) add('error', 'bad-trigger', `${label}：觸發方式無效`, { kind: 'portal', id: p.id })
    if (!p.targetSceneId) add('error', 'portal-no-target', `${label}：未指定目標場景`, { kind: 'portal', id: p.id })
    else {
      const target = p.targetSceneId === sceneId ? { name: doc.name, spawns } : scenes.get(p.targetSceneId)
      if (!target) add('error', 'portal-missing-scene', `${label}：目標場景不存在（可能已刪除或在其他專案）`, { kind: 'portal', id: p.id })
      else if (!p.targetSpawnId) add('error', 'portal-no-spawn', `${label}：未指定目標出生點`, { kind: 'portal', id: p.id })
      else if (!target.spawns.some((s) => s.id === p.targetSpawnId)) add('error', 'portal-missing-spawn', `${label}：目標場景「${target.name}」沒有這個出生點`, { kind: 'portal', id: p.id })
    }
  }

  // NPC
  for (const n of doc.npcs || []) {
    if (n.eventId) {
      const errs = validateEvent(n.eventId, n.payload, { scenes })
      for (const e of errs) add('error', 'bad-event', `NPC「${n.name || n.id}」事件：${e}`, { kind: 'npc', id: n.id })
    }
    if (!DIRECTIONS.includes(n.facing)) add('warn', 'bad-facing', `NPC「${n.name || n.id}」朝向無效`, { kind: 'npc', id: n.id })
  }

  // 互動
  for (const it of doc.interactions || []) {
    const label = `互動 ${it.name || it.id}`
    const owner = findOwner(doc, it.ownerId)
    if (!owner) {
      add('error', 'interaction-orphan', `${label}：來源物件不存在`, { kind: 'interaction', id: it.id }, { type: 'delete' })
      continue
    }
    for (const e of validateEvent(it.eventId, it.payload, { scenes })) add('error', 'bad-event', `${label}事件：${e}`, { kind: 'interaction', id: it.id })
    if (!Number.isFinite(it.radius) || it.radius <= 0) add('error', 'bad-radius', `${label}：觸發距離需大於 0`, { kind: 'interaction', id: it.id })
    const stand = interactionStandWorld(doc, it)
    const c = stand && standCheck(doc, stand.x, stand.y, r, { blockers, ignore: owner.kind === 'npc' ? owner.entity.id : null })
    if (c && !c.ok) add('error', 'stand-blocked', `${label}：站位${c.reason}，主角無法抵達`, { kind: 'interaction', id: it.id }, { type: 'move-stand' })
  }

  issues.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1))
  return issues
}

// 實體的代表位置（供定位）
export function entityLocation(doc, target) {
  if (!target?.id) return null
  const { kind, id } = target
  const list = { walkArea: doc.walkAreas, blockArea: doc.blockAreas, portal: doc.portals, spawn: doc.spawns, npc: doc.npcs, interaction: doc.interactions, object: doc.objects }[kind]
  const e = (list || []).find((x) => x.id === id)
  if (!e) return null
  if (kind === 'interaction') return interactionStandWorld(doc, e)
  if (e.points) {
    const [x, y] = polygonCentroid(e.points)
    return { x, y }
  }
  return { x: e.x, y: e.y }
}

export { distToEdges }
