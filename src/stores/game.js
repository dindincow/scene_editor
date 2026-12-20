import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useEditorStore } from './editor.js'
import { useAssetStore } from './assets.js'
import { useUiStore } from './ui.js'
import { deepClone, newId } from '../core/id.js'
import { colliderToWorld, displaySize } from '../core/transform.js'
import { validatePolygon, rectPoints, pointInPolygon, nearestVertex, insertVertexNear, distToEdges, translatePoints } from '../core/geometry.js'
import {
  createArea, createSpawn, createNpc, createPortal, createInteraction, interactionStandWorld, worldToLocalStand, findOwner,
  standCheck, nearestStandable, validateScene, entityLocation, defaultPayload, DEFAULT_RADIUS
} from '../core/gameplay.js'
import { listScenes } from '../storage/projectRepo.js'
import { updateVariantGeometry, versionKey } from '../storage/assetRepo.js'

export const KIND_LIST = {
  walkArea: 'walkAreas',
  blockArea: 'blockAreas',
  portal: 'portals',
  spawn: 'spawns',
  npc: 'npcs',
  interaction: 'interactions'
}
export const KIND_LABEL = {
  walkArea: '可走區',
  blockArea: '阻擋區',
  portal: '傳送點',
  spawn: '出生點',
  npc: 'NPC',
  interaction: '互動',
  collider: '物件碰撞',
  object: '物件',
  scene: '場景'
}
const TOOL_HINT = {
  walkRect: '可走區（矩形）：按住拖曳畫出範圍',
  walkPoly: '可走區（多邊形）：逐點點選，雙擊或 Enter 閉合，Backspace 刪上一點',
  blockRect: '阻擋區（矩形）：按住拖曳畫出範圍',
  blockPoly: '阻擋區（多邊形）：逐點點選，雙擊或 Enter 閉合，Backspace 刪上一點',
  portalRect: '傳送點（矩形）：按住拖曳畫出觸發範圍',
  portalPoly: '傳送點（多邊形）：逐點點選，雙擊或 Enter 閉合',
  spawn: '出生點：點選地面放置',
  npc: 'NPC：點選地面放置腳底位置',
  colliderPoly: '物件碰撞（多邊形）：逐點點選，雙擊或 Enter 閉合'
}

export const useGameStore = defineStore('game', () => {
  const editor = useEditorStore()
  const assets = useAssetStore()
  const ui = useUiStore()

  const active = ref(false) // 右側「遊戲」分頁開啟中
  const show = ref(true) // 顯示遊戲輔助線
  const tool = ref(null)
  const sel = ref(null) // { kind, id }
  const draft = ref(null) // { points, cursor } 或 { rect: [x1,y1,x2,y2] }
  const issues = ref([])
  const checkedAt = ref(null)
  const scenes = ref(new Map()) // 專案內其他場景摘要
  const tick = ref(0)
  let drag = null
  let centerFn = null

  const radius = computed(() => editor.doc?.game?.radius ?? DEFAULT_RADIUS)
  const hint = computed(() => (tool.value ? TOOL_HINT[tool.value] : ''))
  const visible = computed(() => active.value && show.value)

  function bump() {
    tick.value++
  }
  function tol() {
    return 8 / (editor.view.zoom || 1)
  }
  function listOf(d, kind) {
    return d[KIND_LIST[kind]]
  }
  function find(kind, id, d = editor.doc) {
    if (!d || !id) return null
    if (kind === 'collider' || kind === 'object') return d.objects.find((o) => o.id === id) || null
    return listOf(d, kind)?.find((e) => e.id === id) || null
  }
  const selected = computed(() => {
    editor.tick
    tick.value
    return sel.value ? find(sel.value.kind, sel.value.id) : null
  })

  function setCenterFn(fn) {
    centerFn = fn
  }

  function setTool(t) {
    if (editor.readonly && t) return ui.toast('目前為唯讀模式', 'warn')
    if (t === 'colliderPoly' && !(sel.value?.kind === 'collider' || editor.selection.length === 1)) return ui.toast('請先選取一個物件', 'warn')
    if (t === 'colliderPoly' && sel.value?.kind !== 'collider') sel.value = { kind: 'collider', id: editor.selection[0] }
    tool.value = tool.value === t ? null : t
    draft.value = null
    bump()
  }
  function cancel() {
    if (draft.value) draft.value = null
    else if (tool.value) tool.value = null
    else if (sel.value) sel.value = null
    else return false
    bump()
    return true
  }
  function select(target) {
    sel.value = target
    if (target && target.kind !== 'collider') editor.select([])
    bump()
  }

  // ---------- 新增 ----------
  function addPolygon(kind, points) {
    const v = validatePolygon(points)
    if (!v.ok) {
      ui.toast(`無法建立${KIND_LABEL[kind]}：${v.error}`, 'error')
      return null
    }
    const rounded = points.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100])
    let created = null
    editor.commit(`新增${KIND_LABEL[kind]}`, (d) => {
      if (kind === 'portal') created = createPortal(rounded)
      else created = createArea(rounded, kind === 'walkArea' ? 'wa' : 'ba')
      listOf(d, kind).push(created)
    })
    if (created) select({ kind, id: created.id })
    return created
  }

  function setCollider(objId, points, label = '修改物件碰撞') {
    if (points) {
      const v = validatePolygon(points)
      if (!v.ok) {
        ui.toast(`碰撞區無效：${v.error}`, 'error')
        return false
      }
    }
    return editor.commit(label, (d) => {
      const o = d.objects.find((x) => x.id === objId)
      if (!o) return false
      o.collider = points ? points.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]) : null
      o.colliderVariant = o.variant
    })
  }

  function addSpawn(w) {
    let created = null
    editor.commit('新增出生點', (d) => {
      created = createSpawn(Math.round(w.x), Math.round(w.y))
      created.name = `出生點 ${d.spawns.length + 1}`
      d.spawns.push(created)
    })
    if (created) {
      select({ kind: 'spawn', id: created.id })
      const c = standCheck(editor.doc, created.x, created.y, radius.value)
      if (!c.ok) ui.toast(`注意：此出生點${c.reason}`, 'warn', 4000)
    }
    return created
  }

  function addNpc(w) {
    let created = null
    editor.commit('新增 NPC', (d) => {
      created = createNpc(Math.round(w.x), Math.round(w.y))
      created.name = `NPC ${d.npcs.length + 1}`
      d.npcs.push(created)
    })
    if (created) select({ kind: 'npc', id: created.id })
    return created
  }

  function addInteraction(ownerId) {
    const d = editor.doc
    const owner = findOwner(d, ownerId)
    if (!owner) return ui.toast('請先選取一個物件或 NPC', 'warn')
    // 預設站位：物件碰撞區前方（世界 +Y）或腳底前方 40px
    let world = { x: owner.entity.x, y: owner.entity.y + 40 }
    const near = nearestStandable(d, world.x, world.y, radius.value, { ignore: owner.kind === 'npc' ? owner.entity.id : null })
    if (near) world = near
    const local = worldToLocalStand(owner, world.x, world.y).map((n) => Math.round(n * 100) / 100)
    let created = null
    editor.commit('新增互動', (doc) => {
      created = createInteraction(ownerId, local)
      created.name = `${owner.entity.name || KIND_LABEL[owner.kind]} 互動`
      if (owner.kind === 'object') created.standByVariant = { [owner.entity.variant]: [...local] }
      doc.interactions.push(created)
    })
    if (created) select({ kind: 'interaction', id: created.id })
    return created
  }

  // ---------- 修改與刪除 ----------
  function update(kind, id, patch, label) {
    return editor.commit(label || `修改${KIND_LABEL[kind]}`, (d) => {
      const e = find(kind, id, d)
      if (!e) return false
      Object.assign(e, deepClone(patch))
    })
  }

  function setEvent(kind, id, eventId) {
    return update(kind, id, { eventId, payload: defaultPayload(eventId) }, '變更事件類型')
  }

  function remove(kind, id) {
    const ok = editor.commit(`刪除${KIND_LABEL[kind]}`, (d) => {
      const list = listOf(d, kind)
      const i = list.findIndex((e) => e.id === id)
      if (i < 0) return false
      list.splice(i, 1)
      if (kind === 'npc') d.interactions = d.interactions.filter((it) => it.ownerId !== id)
    })
    if (ok && sel.value?.id === id) sel.value = null
    bump()
    return ok
  }

  function deleteSelected() {
    if (!sel.value) return false
    if (sel.value.kind === 'collider') return false
    if (sel.value.vertex != null) return deleteVertex()
    return remove(sel.value.kind, sel.value.id)
  }

  function polygonOf(kind, id, d = editor.doc) {
    const e = find(kind, id, d)
    if (!e) return null
    if (kind === 'collider') return e.collider?.length ? colliderToWorld(e, e.collider) : null
    return e.points || null
  }

  function writePolygon(e, kind, worldPts) {
    if (kind === 'collider') {
      const owner = { kind: 'object', entity: e }
      e.colliderVariant = e.variant
      e.collider = worldPts.map(([x, y]) => worldToLocalStand(owner, x, y).map((n) => Math.round(n * 100) / 100))
    } else e.points = worldPts.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100])
  }

  function deleteVertex() {
    const { kind, id, vertex } = sel.value
    const pts = polygonOf(kind, id)
    if (!pts || pts.length <= 3) {
      ui.toast('多邊形至少需要三個點', 'warn')
      return false
    }
    const next = pts.filter((_, i) => i !== vertex)
    const v = validatePolygon(next)
    if (!v.ok) {
      ui.toast(`無法刪除頂點：${v.error}`, 'error')
      return false
    }
    const ok = editor.commit('刪除頂點', (d) => writePolygon(find(kind, id, d), kind, next))
    sel.value = { kind, id }
    return ok
  }

  // ---------- 物件碰撞 ----------
  function variantOf(o) {
    return assets.resolveRef(o)
  }
  function generateCollider(objId) {
    const o = find('object', objId)
    if (!o) return
    const info = variantOf(o)
    const v = info.missing ? { size: [128, 128], anchor: [0.5, 1] } : info.variant
    const [w, h] = displaySize(v)
    const anchor = v.anchor || [0.5, 1]
    const left = -anchor[0] * w * 0.9
    const right = (1 - anchor[0]) * w * 0.9
    const bottom = (1 - anchor[1]) * h
    const top = bottom - Math.min(h * 0.3, Math.max(16, w * 0.25))
    setCollider(objId, rectPoints(left, top, right, bottom), '產生物件碰撞')
    sel.value = { kind: 'collider', id: objId }
    bump()
  }

  async function saveColliderToAsset(objId) {
    const o = find('object', objId)
    if (!o) return
    if (o.collider?.length) {
      const v = validatePolygon(o.collider)
      if (!v.ok) return ui.toast(`碰撞區無效：${v.error}`, 'error')
    }
    try {
      const { newRevision, asset } = await updateVariantGeometry(o.assetId, o.variant, { collider: o.collider?.length ? deepClone(o.collider) : null })
      assets.replaceInList?.(asset)
      ui.toast(newRevision ? `已存回素材（第 ${asset.revision} 版）；之後放置的「${asset.name}」${o.variant} 方向會帶入此碰撞區，現有場景不受影響` : `已存回素材「${asset.name}」的 ${o.variant} 方向`, 'ok', 6000)
    } catch (err) {
      ui.toast(`存回素材失敗：${err.message}`, 'error')
    }
  }

  // ---------- 畫布指標 ----------
  function hitTest(w) {
    const d = editor.doc
    const t = tol()
    // 1. 已選多邊形的頂點
    if (sel.value && (KIND_LIST[sel.value.kind] || sel.value.kind === 'collider')) {
      const pts = polygonOf(sel.value.kind, sel.value.id)
      if (pts) {
        const nv = nearestVertex(pts, w.x, w.y)
        if (nv.distance <= t * 1.2) return { kind: sel.value.kind, id: sel.value.id, vertex: nv.index }
        if (distToEdges(w.x, w.y, pts) <= t) return { kind: sel.value.kind, id: sel.value.id, edge: true }
      }
    }
    // 2. 點狀實體
    for (const it of [...d.interactions].reverse()) {
      const p = interactionStandWorld(d, it)
      if (p && Math.hypot(p.x - w.x, p.y - w.y) <= Math.max(t * 1.5, 10)) return { kind: 'interaction', id: it.id }
    }
    for (const s of [...d.spawns].reverse()) if (Math.hypot(s.x - w.x, s.y - w.y) <= Math.max(t * 1.5, 14)) return { kind: 'spawn', id: s.id }
    for (const n of [...d.npcs].reverse()) {
      if (Math.abs(n.x - w.x) <= 22 && w.y <= n.y + 10 && w.y >= n.y - 120) return { kind: 'npc', id: n.id }
    }
    // 3. 區域（傳送點 → 阻擋 → 可走）
    for (const kind of ['portal', 'blockArea', 'walkArea']) {
      for (const e of [...listOf(d, kind)].reverse()) if (e.points?.length >= 3 && pointInPolygon(w.x, w.y, e.points)) return { kind, id: e.id }
    }
    return null
  }

  function pointer(type, w, evt = {}, extra = {}) {
    if (!visible.value || !editor.doc) return false
    if (type === 'hover') {
      if (draft.value?.points) {
        draft.value.cursor = [w.x, w.y]
        bump()
      }
      return false
    }
    if (type === 'down') return onDown(w, evt, extra)
    if (type === 'move') return onDragMove(w)
    if (type === 'up') return onUp(w)
    return false
  }

  function onDown(w, evt, extra = {}) {
    const t = tool.value
    if (editor.readonly && t) return true
    if (t === 'spawn') {
      addSpawn(w)
      tool.value = null
      return true
    }
    if (t === 'npc') {
      addNpc(w)
      tool.value = null
      return true
    }
    if (t && t.endsWith('Rect')) {
      draft.value = { rect: [w.x, w.y, w.x, w.y] }
      drag = { type: 'rect' }
      bump()
      return true
    }
    if (t && t.endsWith('Poly')) {
      const pts = draft.value?.points || []
      // 點回第一點即閉合
      if (pts.length >= 3 && Math.hypot(pts[0][0] - w.x, pts[0][1] - w.y) <= tol() * 1.5) {
        finishPolygon()
        return true
      }
      draft.value = { points: [...pts, [w.x, w.y]], cursor: [w.x, w.y] }
      bump()
      return true
    }
    if (editor.readonly) return false
    let hit = hitTest(w)
    // 區域本體範圍大（例如整片地板），點到物件時讓物件優先；頂點與邊仍優先於物件
    const areaBody = hit && ['walkArea', 'blockArea', 'portal'].includes(hit.kind) && hit.vertex == null && !hit.edge
    if (areaBody && extra.pickObject?.()) hit = null
    if (!hit) {
      if (sel.value) {
        sel.value = null
        bump()
      }
      return false
    }
    const d = editor.doc
    // Shift＋點邊：插入頂點；Alt／Ctrl＋點頂點：刪除頂點
    if (hit.edge && evt.shiftKey) {
      const pts = polygonOf(hit.kind, hit.id)
      const r = insertVertexNear(pts, w.x, w.y)
      editor.commit('插入頂點', (doc) => writePolygon(find(hit.kind, hit.id, doc), hit.kind, r.points))
      sel.value = { kind: hit.kind, id: hit.id, vertex: r.index }
      bump()
      return true
    }
    if (hit.vertex != null && (evt.altKey || evt.ctrlKey || evt.metaKey)) {
      sel.value = { kind: hit.kind, id: hit.id, vertex: hit.vertex }
      deleteVertex()
      bump()
      return true
    }
    if (hit.kind !== 'collider') editor.select([])
    sel.value = hit.vertex != null ? { kind: hit.kind, id: hit.id, vertex: hit.vertex } : { kind: hit.kind, id: hit.id }
    drag = { type: hit.vertex != null ? 'vertex' : 'body', hit, start: w, before: deepClone(d), moved: false, orig: deepClone(find(hit.kind, hit.id)) }
    bump()
    return true
  }

  function onDragMove(w) {
    if (!w) return true
    if (drag?.type === 'rect') {
      draft.value.rect[2] = w.x
      draft.value.rect[3] = w.y
      bump()
      return true
    }
    if (!drag?.hit) return true
    const dx = w.x - drag.start.x
    const dy = w.y - drag.start.y
    if (!drag.moved && Math.hypot(dx, dy) * editor.view.zoom < 2) return true
    drag.moved = true
    const { kind, id, vertex } = drag.hit
    const e = find(kind, id)
    if (!e) return true
    const o = drag.orig
    if (drag.type === 'vertex') {
      const base = kind === 'collider' ? colliderToWorld(o, o.collider) : o.points
      const pts = base.map((p, i) => (i === vertex ? [p[0] + dx, p[1] + dy] : [...p]))
      writePolygon(e, kind, pts)
    } else if (kind === 'interaction') {
      const start = interactionStandWorld({ ...editor.doc, interactions: [o] }, o)
      writeStand(e, start.x + dx, start.y + dy)
    } else if (kind === 'collider') {
      writePolygon(e, kind, translatePoints(colliderToWorld(o, o.collider), dx, dy))
    } else if (o.points) {
      e.points = translatePoints(o.points, dx, dy).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100])
    } else {
      e.x = Math.round(o.x + dx)
      e.y = Math.round(o.y + dy)
    }
    editor.touch()
    bump()
    return true
  }

  function writeStand(it, x, y) {
    const owner = findOwner(editor.doc, it.ownerId)
    if (!owner) return
    const local = worldToLocalStand(owner, x, y).map((n) => Math.round(n * 100) / 100)
    if (owner.kind === 'object') {
      const hasOthers = Object.keys(it.standByVariant || {}).some((k) => k !== owner.entity.variant)
      it.standByVariant = { ...(it.standByVariant || {}), [owner.entity.variant]: local }
      if (!hasOthers) it.localStand = [...local]
    } else it.localStand = local
  }

  function onUp() {
    const dr = drag
    drag = null
    if (dr?.type === 'rect') {
      const [x1, y1, x2, y2] = draft.value.rect
      draft.value = null
      if (Math.abs(x2 - x1) < 4 || Math.abs(y2 - y1) < 4) {
        ui.toast('範圍太小，請按住拖曳畫出矩形', 'warn')
        bump()
        return true
      }
      const pts = rectPoints(x1, y1, x2, y2)
      const kind = tool.value.startsWith('walk') ? 'walkArea' : tool.value.startsWith('block') ? 'blockArea' : 'portal'
      tool.value = null
      addPolygon(kind, pts)
      bump()
      return true
    }
    if (!dr?.hit || !dr.moved) return true
    const { kind, id } = dr.hit
    const e = find(kind, id)
    const pts = e && (kind === 'collider' ? e.collider : e.points)
    if (pts && (dr.type === 'vertex' || kind === 'collider')) {
      const v = validatePolygon(pts)
      if (!v.ok) {
        // 無效形狀：還原並提示
        editor.doc[kind === 'collider' ? 'objects' : KIND_LIST[kind]] = dr.before[kind === 'collider' ? 'objects' : KIND_LIST[kind]]
        editor.touch()
        ui.toast(`已還原：${v.error}`, 'error')
        bump()
        return true
      }
    }
    editor.commitFrom(dr.before, dr.type === 'vertex' ? '移動頂點' : `移動${KIND_LABEL[kind]}`)
    bump()
    return true
  }

  function finishPolygon() {
    const pts = draft.value?.points || []
    if (pts.length < 3) {
      ui.toast('至少需要三個點才能閉合', 'warn')
      return false
    }
    const t = tool.value
    draft.value = null
    tool.value = null
    if (t === 'colliderPoly') {
      const objId = sel.value?.id
      const o = find('object', objId)
      if (!o) return false
      const local = pts.map(([x, y]) => worldToLocalStand({ kind: 'object', entity: o }, x, y))
      setCollider(objId, local, '繪製物件碰撞')
      sel.value = { kind: 'collider', id: objId }
    } else addPolygon(t.startsWith('walk') ? 'walkArea' : t.startsWith('block') ? 'blockArea' : 'portal', pts)
    bump()
    return true
  }

  function dblclick() {
    if (draft.value?.points) {
      // 雙擊時第二次 mousedown 已加入一個重複點，先移除
      const pts = draft.value.points
      if (pts.length >= 2) {
        const a = pts[pts.length - 1]
        const b = pts[pts.length - 2]
        if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol()) pts.pop()
      }
      finishPolygon()
      return true
    }
    return visible.value && !!sel.value && sel.value.kind !== 'collider'
  }

  function backspaceDraft() {
    if (!draft.value?.points?.length) return false
    draft.value.points.pop()
    if (!draft.value.points.length) draft.value = null
    bump()
    return true
  }

  // ---------- 檢查清單 ----------
  async function loadScenes() {
    const map = new Map()
    if (editor.projectId) {
      const list = await listScenes(editor.projectId)
      for (const s of list) map.set(s.id, { name: s.name, spawns: s.doc.spawns || [], portals: s.doc.portals || [] })
    }
    if (editor.doc) map.set(editor.sceneId, { name: editor.doc.name, spawns: editor.doc.spawns, portals: editor.doc.portals })
    scenes.value = map
    return map
  }

  async function runCheck() {
    if (!editor.doc) return []
    const map = await loadScenes()
    issues.value = validateScene(editor.doc, {
      sceneId: editor.sceneId,
      scenes: map,
      radius: radius.value,
      variantInfo: (o) => {
        const ver = assets.versions[versionKey(o.assetId, o.revision)]
        if (!ver?.variants) return null
        return { hasCollider: !!ver.variants[o.variant]?.collider?.length || (o.colliderVariant === o.variant && !!o.collider?.length), anyCollider: Object.values(ver.variants).some((v) => v.collider?.length) }
      }
    })
    checkedAt.value = new Date()
    bump()
    return issues.value
  }

  function locate(issue) {
    const t = issue.target
    if (!t?.id) return
    const loc = entityLocation(editor.doc, t)
    if (t.kind === 'object') {
      editor.select([t.id])
      sel.value = null
    } else select({ kind: t.kind, id: t.id })
    if (loc && centerFn) centerFn(loc)
    bump()
  }

  function fix(issue) {
    const t = issue.target
    const d = editor.doc
    const type = issue.fix?.type
    if (type === 'move-spawn') {
      const s = find('spawn', t.id)
      const p = s && nearestStandable(d, s.x, s.y, radius.value)
      if (!p) return ui.toast('附近找不到可站立的位置，請手動移動或調整可走區', 'warn')
      update('spawn', t.id, { x: p.x, y: p.y }, '出生點移到最近可站位置')
    } else if (type === 'move-stand') {
      const it = find('interaction', t.id)
      const stand = it && interactionStandWorld(d, it)
      const owner = it && findOwner(d, it.ownerId)
      const p = stand && nearestStandable(d, stand.x, stand.y, radius.value, { ignore: owner?.kind === 'npc' ? owner.entity.id : null })
      if (!p) return ui.toast('附近找不到可站立的位置，請手動拖曳站位', 'warn')
      editor.commit('互動站位移到最近可站位置', (doc) => writeStand(find('interaction', t.id, doc), p.x, p.y))
    } else if (type === 'disable-collider') {
      editor.setProps([t.id], { enabled: false }, '停用碰撞')
    } else if (type === 'delete') {
      remove(t.kind, t.id)
    } else if (type === 'regenerate-id') {
      const prefix = { object: 'o', group: 'g', walkArea: 'wa', blockArea: 'ba', spawn: 'sp', npc: 'npc', portal: 'pt', interaction: 'it' }[t.kind] || 'x'
      editor.commit('重新產生重複 ID', (doc) => {
        const list = t.kind === 'object' ? doc.objects : t.kind === 'group' ? doc.groups : listOf(doc, t.kind)
        const dupes = list.filter((e) => e.id === t.id)
        if (dupes.length < 2) {
          // 與其他種類撞 ID：把此種類的那一筆換掉
          if (dupes[0]) dupes[0].id = newId(prefix)
        } else dupes.slice(1).forEach((e) => (e.id = newId(prefix)))
      })
    }
    return runCheck()
  }

  function setRadius(r) {
    if (!Number.isFinite(r) || r < 1 || r > 200) return ui.toast('角色腳底半徑需介於 1–200', 'error')
    editor.commit('修改角色腳底半徑', (d) => {
      d.game = { ...(d.game || {}), radius: r }
    })
  }

  function reset() {
    tool.value = null
    sel.value = null
    draft.value = null
    issues.value = []
    checkedAt.value = null
    drag = null
  }

  return {
    active, show, tool, sel, draft, issues, checkedAt, scenes, tick, radius, hint, visible, selected,
    setCenterFn, setTool, cancel, select, find, addPolygon, setCollider, addSpawn, addNpc, addInteraction, update, setEvent, remove, deleteSelected,
    generateCollider, saveColliderToAsset, pointer, dblclick, finishPolygon, backspaceDraft, loadScenes, runCheck, locate, fix, setRadius, reset,
    polygonOf, standCheck: (x, y) => standCheck(editor.doc, x, y, radius.value)
  }
})
