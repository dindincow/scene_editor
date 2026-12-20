import { defineStore } from 'pinia'
import { ref, shallowRef, computed, reactive } from 'vue'
import { History } from '../core/history.js'
import { deepClone, newId } from '../core/id.js'
import { createObject, worldLayerId, assetRefsOfDoc } from '../core/scene.js'
import { groupObjects, ungroup as ungroupDoc, cleanupGroups, expandSelection } from '../core/group.js'
import { instantiatePrefab } from '../core/prefab.js'
import { objectBounds, displaySize, objectMatrix, applyMatrix } from '../core/transform.js'
import { drawOrder } from '../core/sort.js'
import { snapPoint, isDegenerateBasis, fitView } from '../core/grid.js'
import { validNumber } from '../core/sanitize.js'
import * as sceneRepo from '../storage/projectRepo.js'
import { createSnapshot } from '../storage/snapshotRepo.js'
import { getAsset, versionKey, updateVariantGeometry } from '../storage/assetRepo.js'
import { isQuotaError } from '../storage/db.js'
import { useAssetStore } from './assets.js'
import { useUiStore } from './ui.js'
import { claimScene, releaseScene } from '../storage/tabLock.js'

const SAVE_DEBOUNCE = 800
const SAVE_MAX_WAIT = 5000
const SNAPSHOT_INTERVAL = 5 * 60 * 1000

let clipboard = null

export const useEditorStore = defineStore('editor', () => {
  const assets = useAssetStore()
  const ui = useUiStore()

  const sceneId = ref(null)
  const projectId = ref(null)
  const doc = ref(null)
  const tick = ref(0)
  const selection = ref([])
  const enteredGroupId = ref(null)
  const history = shallowRef(new History(100))
  const historyTick = ref(0)
  const view = reactive({ zoom: 1, pan: { x: 0, y: 0 } })
  const tool = ref('select')
  const saveStatus = ref('saved') // saved | dirty | saving | failed | conflict | readonly
  const saveError = ref('')
  const readonly = ref(false)
  const pointer = ref(null)
  const refPerson = reactive({ visible: false, x: 960, y: 600, height: 170 })
  const lastSnapshotTick = ref(0)

  let baseRevision = 0
  let saveTimer = null
  let firstDirtyAt = 0
  let saveChain = Promise.resolve()
  let snapshotTimer = null
  let dirtyVersion = 0
  let savedVersion = 0

  const selectedObjects = computed(() => {
    tick.value
    if (!doc.value) return []
    const set = new Set(selection.value)
    return doc.value.objects.filter((o) => set.has(o.id))
  })
  const canUndo = computed(() => (historyTick.value, history.value.canUndo))
  const canRedo = computed(() => (historyTick.value, history.value.canRedo))
  const hasPendingWrites = () => dirtyVersion !== savedVersion || saveStatus.value === 'saving'

  function touch() {
    tick.value++
  }

  // ---------- 開啟與關閉 ----------
  async function openScene(id) {
    await closeScene()
    const rec = await sceneRepo.getScene(id)
    if (!rec || rec.deletedAt) throw new Error('找不到場景，可能已被刪除')
    sceneId.value = rec.id
    projectId.value = rec.projectId
    baseRevision = rec.revision
    doc.value = deepClone(rec.doc)
    normalizeDoc(doc.value)
    history.value = new History(100)
    historyTick.value++
    selection.value = []
    enteredGroupId.value = null
    dirtyVersion = savedVersion = 0
    lastSnapshotTick.value = 0
    readonly.value = false
    saveStatus.value = 'saved'
    if (doc.value.schemaVersion > 1) {
      readonly.value = true
      saveStatus.value = 'readonly'
      ui.alert('此場景使用較新的格式版本，為避免資料損壞已改為唯讀。請更新應用程式。')
    }
    await assets.ensureVersions(assetRefsOfDoc(doc.value))
    const held = await claimScene(rec.id)
    if (held) {
      readonly.value = true
      saveStatus.value = 'readonly'
      ui.toast('此場景已在其他分頁開啟，本分頁為唯讀。可使用「另存副本」繼續編輯。', 'warn', 8000)
    }
    snapshotTimer = setInterval(autoSnapshot, SNAPSHOT_INTERVAL)
    touch()
  }

  function normalizeDoc(d) {
    d.view = d.view || { showGrid: true, snapMode: 'full' }
    d.groups = d.groups || []
    d.objects = d.objects || []
    for (const k of ['walkAreas', 'blockAreas', 'spawns', 'npcs', 'portals', 'interactions']) d[k] = d[k] || []
  }

  async function closeScene() {
    if (!sceneId.value) return
    clearTimeout(saveTimer)
    clearInterval(snapshotTimer)
    if (hasPendingWrites() && !readonly.value) await saveNow()
    await saveChain
    releaseScene(sceneId.value)
    sceneId.value = null
    doc.value = null
    selection.value = []
    history.value = new History(100)
  }

  // ---------- 指令提交 ----------
  function commit(label, mutator) {
    if (!doc.value) return false
    if (readonly.value) {
      ui.toast('目前為唯讀模式，無法修改此場景', 'warn')
      return false
    }
    const before = deepClone(doc.value)
    const result = mutator(doc.value)
    if (result === false) return false
    history.value.record(before, label)
    historyTick.value++
    markDirty()
    touch()
    return true
  }

  // 以事先保存的狀態記錄一步（拖曳期間直接修改文件，放開時提交）
  function commitFrom(before, label) {
    if (!doc.value || readonly.value) return false
    history.value.record(before, label)
    historyTick.value++
    markDirty()
    touch()
    return true
  }

  function undo() {
    if (readonly.value) return
    const r = history.value.undo(doc.value)
    if (!r) return
    doc.value = r.state
    selection.value = selection.value.filter((id) => doc.value.objects.some((o) => o.id === id))
    historyTick.value++
    markDirty()
    assets.ensureVersions(assetRefsOfDoc(doc.value)).then(touch)
    touch()
    ui.toast(`已復原：${r.label}`, 'info', 1500)
  }

  function redo() {
    if (readonly.value) return
    const r = history.value.redo(doc.value)
    if (!r) return
    doc.value = r.state
    selection.value = selection.value.filter((id) => doc.value.objects.some((o) => o.id === id))
    historyTick.value++
    markDirty()
    assets.ensureVersions(assetRefsOfDoc(doc.value)).then(touch)
    touch()
    ui.toast(`已重做：${r.label}`, 'info', 1500)
  }

  // ---------- 自動存檔：800ms 防抖、最多 5 秒提交一次、串行寫入 ----------
  function markDirty() {
    dirtyVersion++
    if (saveStatus.value !== 'conflict') saveStatus.value = 'dirty'
    const now = Date.now()
    if (!firstDirtyAt) firstDirtyAt = now
    clearTimeout(saveTimer)
    const wait = Math.max(0, Math.min(SAVE_DEBOUNCE, SAVE_MAX_WAIT - (now - firstDirtyAt)))
    saveTimer = setTimeout(() => saveNow(), wait)
  }

  function saveNow() {
    clearTimeout(saveTimer)
    if (!doc.value || readonly.value || saveStatus.value === 'conflict') return saveChain
    const id = sceneId.value
    const version = dirtyVersion
    const snapshot = deepClone(doc.value)
    saveChain = saveChain.then(async () => {
      if (version <= savedVersion) return
      saveStatus.value = 'saving'
      try {
        baseRevision = await sceneRepo.saveSceneDoc(id, snapshot, baseRevision)
        savedVersion = Math.max(savedVersion, version)
        firstDirtyAt = 0
        saveStatus.value = dirtyVersion === savedVersion ? 'saved' : 'dirty'
        saveError.value = ''
      } catch (err) {
        if (err.name === 'ConflictError') {
          saveStatus.value = 'conflict'
          saveError.value = err.message
          ui.alert('偵測到此場景在其他分頁被修改。為避免覆蓋，本分頁停止儲存。請使用「另存副本」保留你目前的編輯。', { title: '儲存衝突' })
        } else {
          saveStatus.value = 'failed'
          saveError.value = isQuotaError(err) ? '儲存空間不足：編輯內容仍保留在畫面中，請立即匯出備份或清理快取' : `儲存失敗：${err.message}`
          ui.toast(saveError.value, 'error', 8000)
        }
      }
    })
    return saveChain
  }

  // 另存副本：衝突或唯讀時保留目前編輯
  async function saveAsCopy(name) {
    const copy = deepClone(doc.value)
    const { duplicateSceneDoc } = await import('../core/scene.js')
    const { doc: d } = duplicateSceneDoc(copy, { name: name || `${copy.name}（副本）` })
    const rec = await sceneRepo.createScene(projectId.value, { doc: d })
    return rec
  }

  async function autoSnapshot() {
    if (!doc.value || tick.value === lastSnapshotTick.value || history.value.undoStack.length === 0) return
    lastSnapshotTick.value = tick.value
    try {
      await createSnapshot(doc.value, { reason: '自動（每 5 分鐘）' })
    } catch (err) {
      console.warn('快照失敗', err)
    }
  }

  async function manualSnapshot(reason = '手動') {
    await saveNow()
    return createSnapshot(doc.value, { reason })
  }

  // ---------- 選取 ----------
  function select(ids, { additive = false, toggle = false } = {}) {
    if (!doc.value) return []
    let next
    const expanded = expandSelection(doc.value, ids, enteredGroupId.value)
    if (toggle) {
      const set = new Set(selection.value)
      const allIn = expanded.every((id) => set.has(id))
      for (const id of expanded) allIn ? set.delete(id) : set.add(id)
      next = [...set]
    } else if (additive) next = [...new Set([...selection.value, ...expanded])]
    else next = expanded
    if (!ids.length && !additive) {
      next = []
      enteredGroupId.value = null
    }
    selection.value = next
    return next
  }

  function enterGroup(objectId) {
    const o = doc.value?.objects.find((x) => x.id === objectId)
    if (o?.groupId) {
      enteredGroupId.value = o.groupId
      selection.value = [o.id]
      ui.toast('已進入群組編輯：可單獨調整子件，點空白處離開', 'info', 2500)
    }
  }

  function selectAll() {
    selection.value = doc.value.objects.filter((o) => !o.locked && o.visible !== false).map((o) => o.id)
  }

  // ---------- 物件操作 ----------
  async function addAsset(assetId, world, { variant = null, snap = true } = {}) {
    const asset = assets.byId.get(assetId) || (await getAsset(assetId))
    if (!asset) return
    const v = variant && asset.variants[variant] ? variant : asset.defaultVariant in asset.variants ? asset.defaultVariant : Object.keys(asset.variants)[0]
    await assets.ensureVersions([{ assetId, revision: asset.revision }])
    const p = snap ? snapPoint(doc.value.grid, world.x, world.y, doc.value.view.snapMode) : world
    let newObj
    const ok = commit(`放置 ${asset.name}`, (d) => {
      newObj = createObject({ assetId, revision: asset.revision, variant: v, layerId: worldLayerId(d), x: p.x, y: p.y, name: asset.name })
      newObj.collider = asset.variants[v]?.collider ? deepClone(asset.variants[v].collider) : null
      if (newObj.collider) newObj.colliderVariant = v
      d.objects.push(newObj)
    })
    if (ok) {
      selection.value = [newObj.id]
      assets.markUsed(assetId)
    }
    return newObj
  }

  // 看起來像場景底圖：分類含「底圖／背景／場景」，或尺寸達場景一半以上
  function looksLikeBackground(asset) {
    const v = asset.variants[asset.defaultVariant] || Object.values(asset.variants)[0]
    if (!v) return false
    const [w, h] = displaySize(v)
    const [W, H] = doc.value.size
    return /底圖|背景|場景/.test(asset.category || '') || (w >= W * 0.5 && h >= H * 0.5)
  }

  /**
   * 從素材面板放入：底圖會先詢問是否設為背景。
   * 回傳 'background' | 'object' | null（取消）
   */
  async function dropAsset(assetId, world, opts = {}) {
    const asset = assets.byId.get(assetId) || (await getAsset(assetId))
    if (!asset || !doc.value) return null
    if (looksLikeBackground(asset)) {
      const v = asset.variants[asset.defaultVariant] || Object.values(asset.variants)[0]
      const [w, h] = displaySize(v)
      const r = await ui.confirm(`「${asset.name}」看起來是一張場景底圖（${Math.round(w)}×${Math.round(h)}）。\n設為背景後會鎖定在最底層，家具可以直接放在上面，也可以用「📐 校準」讓網格對齊地板。`, {
        title: '要設為背景嗎？',
        okText: '設為背景（建議）',
        altText: '當成物件放置',
        cancelText: '取消'
      })
      if (r === true) {
        await useAsBackground(assetId)
        return 'background'
      }
      if (r !== 'alt') return null
    }
    await addAsset(assetId, world, opts)
    return 'object'
  }

  // 設為背景；場景還沒有物件時，場景尺寸自動配合背景
  async function useAsBackground(assetId) {
    const had = !!doc.value.background
    await setBackground(assetId, 'original')
    const autoSize = doc.value.objects.length === 0
    if (autoSize) sizeToBackground()
    ui.toast(`已${had ? '更換' : '設為'}背景${autoSize ? '，場景尺寸已配合背景' : '（場景已有物件，尺寸未變；需要時到右側場景設定按「場景尺寸配合背景」）'}。接著把家具拖到上面即可`, 'ok', 6000)
  }

  // 把誤放成物件的底圖轉為背景
  async function objectToBackground(id) {
    const o = doc.value.objects.find((x) => x.id === id)
    if (!o) return
    commit('移除物件（改為背景）', (d) => {
      d.objects = d.objects.filter((x) => x.id !== id)
      d.interactions = d.interactions.filter((it) => it.ownerId !== id)
      cleanupGroups(d)
    })
    selection.value = []
    await useAsBackground(o.assetId)
  }

  // 圖層清單的「往前／往後一層」：越過相鄰物件，到圖層邊界時移到相鄰圖層
  function stepOrder(id, dir) {
    const flat = drawOrder(doc.value).flatMap(({ objects }) => objects)
    const i = flat.findIndex((o) => o.id === id)
    if (i < 0) return
    const nb = flat[i + dir]
    if (!nb) return ui.toast(dir > 0 ? '已經在最上面' : '已經在最下面', 'info', 1500)
    placeRelative(id, nb.id, dir > 0, dir > 0 ? '往前一層' : '往後一層')
  }

  // 把物件放到目標物件的正上方（above）或正下方，必要時換到目標的圖層；腳底位置不變
  function placeRelative(id, targetId, above, label = '調整前後順序') {
    if (id === targetId) return
    commit(label, (d) => {
      const o = d.objects.find((x) => x.id === id)
      const n = d.objects.find((x) => x.id === targetId)
      if (!o || !n) return false
      const layer = d.layers.find((l) => l.id === n.layerId)
      o.layerId = n.layerId
      const step = above ? 1 : -1
      if (layer?.sort === 'footY') {
        o.depthOffset = n.y + (n.depthOffset || 0) - o.y + step * 0.5
        o.order = n.order || 0
      } else {
        // 固定順序：重新編號，插在目標上／下
        const peers = d.objects.filter((x) => x.layerId === n.layerId && x.id !== o.id).sort((a, b) => (a.order || 0) - (b.order || 0) || (a.id < b.id ? -1 : 1))
        const at = peers.indexOf(n) + (above ? 1 : 0)
        peers.splice(at, 0, o)
        peers.forEach((x, k) => (x.order = k))
      }
    })
  }

  async function addPrefab(prefab, world) {
    await assets.ensureVersions(prefab.children.map((c) => ({ assetId: c.assetId, revision: c.revision })))
    const p = snapPoint(doc.value.grid, world.x, world.y, doc.value.view.snapMode)
    let result
    commit(`套用預製物件 ${prefab.name}`, (d) => {
      result = instantiatePrefab(prefab, p.x, p.y, d.layers)
      if (result.group) d.groups.push(result.group)
      d.objects.push(...result.objects)
    })
    if (result) {
      selection.value = result.objects.map((o) => o.id)
      if (result.warnings.length) ui.toast(result.warnings.join('；'), 'warn', 6000)
      const missing = prefab.children.filter((c) => assets.resolveRef({ ...c }).missing)
      if (missing.length) ui.toast(`有 ${missing.length} 個子件缺圖，已以佔位圖顯示，可於屬性欄重新連結`, 'warn', 6000)
    }
    return result
  }

  function moveObjects(moves) {
    commit(moves.length > 1 ? `移動 ${moves.length} 個物件` : '移動物件', (d) => {
      for (const m of moves) {
        const o = d.objects.find((x) => x.id === m.id)
        if (o) {
          o.x = m.x
          o.y = m.y
        }
      }
      cleanupGroups(d)
    })
  }

  function transformObjects(updates) {
    commit('變形物件', (d) => {
      for (const u of updates) {
        const o = d.objects.find((x) => x.id === u.id)
        if (!o) continue
        if (![u.x, u.y, u.rotation, ...u.scale].every(Number.isFinite) || u.scale.some((s) => s < 1e-4)) continue
        Object.assign(o, { x: u.x, y: u.y, scale: u.scale, flipX: u.flipX, flipY: u.flipY, rotation: u.rotation })
      }
      cleanupGroups(d)
    })
  }

  function nudge(dx, dy) {
    const ids = selectedObjects.value.filter((o) => !o.locked).map((o) => o.id)
    if (!ids.length) return
    commit('微調位置', (d) => {
      for (const o of d.objects) if (ids.includes(o.id)) {
        o.x += dx
        o.y += dy
      }
      cleanupGroups(d)
    })
  }

  // 屬性修改：拒絕 NaN、無限值與零尺寸
  function setProps(ids, patch, label = '修改屬性') {
    for (const key of ['x', 'y', 'rotation', 'depthOffset', 'order']) {
      if (key in patch && !validNumber(patch[key]).ok) {
        ui.toast('請輸入有效數字', 'error')
        return false
      }
    }
    if ('opacity' in patch && !validNumber(patch.opacity, { min: 0, max: 1 }).ok) {
      ui.toast('透明度需介於 0 到 1', 'error')
      return false
    }
    if ('scale' in patch && !patch.scale.every((s) => validNumber(s, { nonZero: true, min: 0.0001 }).ok)) {
      ui.toast('縮放不可為零、負數或無效值', 'error')
      return false
    }
    return commit(label, (d) => {
      for (const o of d.objects) if (ids.includes(o.id)) Object.assign(o, deepClone(patch))
      cleanupGroups(d)
    })
  }

  // 切換方向：使用該方向自己的錨點與尺寸，保持原世界落點；缺圖方向停用
  async function setVariant(ids, variantKey) {
    const objs = doc.value.objects.filter((o) => ids.includes(o.id))
    for (const o of objs) {
      const v = assets.versions[versionKey(o.assetId, o.revision)]
      if (!v?.variants?.[variantKey]) {
        ui.toast(`「${o.name || '物件'}」沒有 ${variantKey} 方向圖，已停用該方向`, 'warn')
        return false
      }
    }
    const missingCollider = []
    const ok = commit(`切換方向為 ${variantKey}`, (d) => {
      for (const o of d.objects) if (ids.includes(o.id)) {
        o.variant = variantKey
        const v = assets.versions[versionKey(o.assetId, o.revision)]
        if (v.variants[variantKey].collider) {
          o.collider = deepClone(v.variants[variantKey].collider)
          o.colliderVariant = variantKey
        }
        else if (o.collider?.length) missingCollider.push(o.name || '物件')
      }
    })
    if (ok && missingCollider.length) ui.toast(`${missingCollider.join('、')} 的 ${variantKey} 方向沒有碰撞資料，暫用原方向的碰撞區，請到「遊戲」分頁補畫`, 'warn', 6000)
    return ok
  }

  function deleteSelection() {
    const ids = selectedObjects.value.filter((o) => !o.locked).map((o) => o.id)
    if (!ids.length) return
    commit(`刪除 ${ids.length} 個物件`, (d) => {
      d.objects = d.objects.filter((o) => !ids.includes(o.id))
      d.interactions = d.interactions.filter((it) => !ids.includes(it.ownerId))
      cleanupGroups(d)
    })
    selection.value = []
  }

  function cloneObjects(objs, dx, dy) {
    const groupMap = new Map()
    const newGroups = []
    const copies = objs.map((o) => {
      const c = deepClone(o)
      c.id = newId('o')
      c.x += dx
      c.y += dy
      c.locked = false
      if (o.groupId) {
        if (!groupMap.has(o.groupId)) {
          const g = doc.value.groups.find((x) => x.id === o.groupId) || clipboard?.groups?.find((x) => x.id === o.groupId)
          const ng = { ...(g ? deepClone(g) : { name: '群組', pivot: [0, 0], sourcePrefabId: null, sourcePrefabVersion: null }), id: newId('g') }
          groupMap.set(o.groupId, ng)
          newGroups.push(ng)
        }
        c.groupId = groupMap.get(o.groupId).id
      }
      return c
    })
    return { copies, newGroups }
  }

  function duplicateSelection() {
    const objs = selectedObjects.value
    if (!objs.length) return
    const g = doc.value.grid
    const off = g.type === 'free' ? { x: 16, y: 16 } : { x: g.u[0] + g.v[0], y: g.u[1] + g.v[1] }
    const { copies, newGroups } = cloneObjects(objs, off.x, off.y)
    commit(`原位複製 ${copies.length} 個物件`, (d) => {
      d.groups.push(...newGroups)
      d.objects.push(...copies)
      cleanupGroups(d)
    })
    selection.value = copies.map((c) => c.id)
  }

  function copySelection() {
    const objs = selectedObjects.value
    if (!objs.length) return
    clipboard = {
      objects: deepClone(objs),
      groups: deepClone(doc.value.groups.filter((g) => objs.some((o) => o.groupId === g.id))),
      layers: deepClone(doc.value.layers)
    }
    ui.toast(`已複製 ${objs.length} 個物件`, 'info', 1500)
  }

  async function paste(world = null) {
    if (!clipboard?.objects?.length) return
    await assets.ensureVersions(clipboard.objects)
    const src = clipboard.objects
    let dx = 24
    let dy = 24
    if (world) {
      const minX = Math.min(...src.map((o) => o.x))
      const maxY = Math.max(...src.map((o) => o.y))
      const p = snapPoint(doc.value.grid, world.x, world.y, doc.value.view.snapMode)
      dx = p.x - minX
      dy = p.y - maxY
    }
    const { copies, newGroups } = cloneObjects(src, dx, dy)
    // 不同場景的圖層 ID 依語義對應
    const layerById = new Map(clipboard.layers.map((l) => [l.id, l]))
    for (const c of copies) {
      if (!doc.value.layers.some((l) => l.id === c.layerId)) {
        const old = layerById.get(c.layerId)
        c.layerId = (old && (doc.value.layers.find((l) => l.role === old.role) || doc.value.layers.find((l) => l.name === old.name)))?.id || worldLayerId(doc.value)
      }
    }
    commit(`貼上 ${copies.length} 個物件`, (d) => {
      d.groups.push(...newGroups)
      d.objects.push(...copies)
      cleanupGroups(d)
    })
    selection.value = copies.map((c) => c.id)
  }

  function boundsOf(o) {
    const info = assets.resolveRef(o)
    return objectBounds(o, info.missing ? { size: [128, 128], anchor: [0.5, 1] } : info.variant)
  }

  function align(mode) {
    const objs = selectedObjects.value.filter((o) => !o.locked)
    if (objs.length < 2) return ui.toast('至少選取兩個物件才能對齊', 'warn')
    const boxes = objs.map((o) => ({ o, b: boundsOf(o) }))
    const minX = Math.min(...boxes.map((x) => x.b.x))
    const maxX = Math.max(...boxes.map((x) => x.b.x + x.b.width))
    const minY = Math.min(...boxes.map((x) => x.b.y))
    const maxY = Math.max(...boxes.map((x) => x.b.y + x.b.height))
    const moves = boxes.map(({ o, b }) => {
      let dx = 0
      let dy = 0
      if (mode === 'left') dx = minX - b.x
      if (mode === 'right') dx = maxX - (b.x + b.width)
      if (mode === 'centerX') dx = (minX + maxX) / 2 - (b.x + b.width / 2)
      if (mode === 'top') dy = minY - b.y
      if (mode === 'bottom') dy = maxY - (b.y + b.height)
      if (mode === 'centerY') dy = (minY + maxY) / 2 - (b.y + b.height / 2)
      if (mode === 'footY') dy = Math.max(...objs.map((x) => x.y)) - o.y
      return { id: o.id, x: o.x + dx, y: o.y + dy }
    })
    moveObjects(moves)
  }

  function distribute(axis) {
    const objs = selectedObjects.value.filter((o) => !o.locked)
    if (objs.length < 3) return ui.toast('至少選取三個物件才能等距分布', 'warn')
    const items = objs.map((o) => ({ o, b: boundsOf(o) }))
    const key = axis === 'h' ? 'x' : 'y'
    const size = axis === 'h' ? 'width' : 'height'
    items.sort((a, b) => a.b[key] - b.b[key])
    const start = items[0].b[key]
    const end = Math.max(...items.map((i) => i.b[key] + i.b[size]))
    const total = items.reduce((s, i) => s + i.b[size], 0)
    const gap = (end - start - total) / (items.length - 1)
    let cursor = start
    const moves = items.map(({ o, b }) => {
      const delta = cursor - b[key]
      cursor += b[size] + gap
      return { id: o.id, x: o.x + (axis === 'h' ? delta : 0), y: o.y + (axis === 'v' ? delta : 0) }
    })
    moveObjects(moves)
  }

  function toggleFlag(ids, flag) {
    const objs = doc.value.objects.filter((o) => ids.includes(o.id))
    if (!objs.length) return
    const value = flag === 'visible' ? !objs.every((o) => o.visible !== false) : !objs.every((o) => o[flag])
    setProps(ids, { [flag]: value }, flag === 'locked' ? (value ? '鎖定' : '解除鎖定') : value ? '顯示' : '隱藏')
  }

  function group() {
    const ids = selection.value
    let res
    commit('組合', (d) => {
      res = groupObjects(d, ids)
      if (!res.ok) return false
    })
    if (res && !res.ok) ui.toast(res.error, 'warn')
    else if (res?.flattened) ui.toast('V1 僅支援單層群組：已將原有群組攤平後合併', 'info', 4000)
  }

  function ungroup() {
    const groupIds = [...new Set(selectedObjects.value.map((o) => o.groupId).filter(Boolean))]
    if (!groupIds.length) return ui.toast('選取中沒有群組', 'warn')
    commit('解組', (d) => groupIds.forEach((g) => ungroupDoc(d, g)))
    enteredGroupId.value = null
  }

  function renameGroup(groupId, name) {
    commit('重新命名群組', (d) => {
      const g = d.groups.find((x) => x.id === groupId)
      if (g) g.name = name
    })
  }

  // 套用素材新版本（只影響所選副本）
  async function applyLatestRevision(ids) {
    const objs = doc.value.objects.filter((o) => ids.includes(o.id))
    const latest = new Map()
    for (const o of objs) {
      const a = await getAsset(o.assetId)
      if (a) latest.set(o.assetId, a)
    }
    await assets.ensureVersions([...latest.values()].map((a) => ({ assetId: a.id, revision: a.revision })))
    let count = 0
    commit('套用素材新版', (d) => {
      for (const o of d.objects) {
        const a = latest.get(o.assetId)
        if (ids.includes(o.id) && a && a.revision !== o.revision) {
          o.revision = a.revision
          if (!a.variants[o.variant]) o.variant = a.defaultVariant in a.variants ? a.defaultVariant : Object.keys(a.variants)[0]
          count++
        }
      }
      if (!count) return false
    })
    ui.toast(count ? `已將 ${count} 個物件更新為最新版本` : '所選物件已是最新版本', 'info')
  }

  // 修改錨點（腳底／排序基準點）：寫入素材此方向（必要時建立新版本），
  // 並調整物件座標讓圖片停在原位，只有錨點移動
  async function changeAnchor(id, anchor) {
    const o = doc.value.objects.find((x) => x.id === id)
    if (!o || readonly.value) return
    const oldVariant = assets.versions[versionKey(o.assetId, o.revision)]?.variants?.[o.variant]
    if (!oldVariant) return ui.toast('缺圖物件無法修改錨點', 'warn')
    const cur = oldVariant.anchor || [0.5, 1]
    if (Math.abs(cur[0] - anchor[0]) < 1e-6 && Math.abs(cur[1] - anchor[1]) < 1e-6) return
    const [w, h] = displaySize(oldVariant)
    const p = applyMatrix(objectMatrix(o, oldVariant), anchor[0] * w, anchor[1] * h)
    let res
    try {
      res = await updateVariantGeometry(o.assetId, o.variant, { anchor: [...anchor] })
    } catch (err) {
      return ui.toast(`修改錨點失敗：${err.message}`, 'error')
    }
    assets.replaceInList?.(res.asset)
    // 未被引用時是原版本就地更新，需清掉快取重讀
    if (!res.newRevision) assets.invalidateVersions(o.assetId)
    await assets.ensureVersions([...assetRefsOfDoc(doc.value), { assetId: o.assetId, revision: res.asset.revision }])
    commit('修改錨點', (d) => {
      const t = d.objects.find((x) => x.id === id)
      if (!t) return false
      t.revision = res.asset.revision
      t.x = Math.round(p.x * 100) / 100
      t.y = Math.round(p.y * 100) / 100
    })
    const others = doc.value.objects.filter((x) => x.id !== id && x.assetId === o.assetId && x.revision !== res.asset.revision).length
    ui.toast(`已更新「${res.asset.name}」${o.variant} 方向的錨點${res.newRevision ? `（素材第 ${res.asset.revision} 版）` : ''}${others ? `；場景中另有 ${others} 件仍用舊版，可選取後「套用新版」` : ''}`, 'ok', 5000)
  }

  // 缺圖重新連結
  async function relink(ids, assetId) {
    const a = await getAsset(assetId)
    if (!a) return
    await assets.ensureVersions([{ assetId: a.id, revision: a.revision }])
    commit('重新連結素材', (d) => {
      for (const o of d.objects) if (ids.includes(o.id)) {
        o.assetId = a.id
        o.revision = a.revision
        o.variant = a.variants[o.variant] ? o.variant : a.defaultVariant in a.variants ? a.defaultVariant : Object.keys(a.variants)[0]
      }
    })
  }

  // ---------- 圖層 ----------
  function addLayer(name = '新圖層', sort = 'fixed') {
    commit('新增圖層', (d) => {
      const max = Math.max(0, ...d.layers.map((l) => l.order))
      d.layers.push({ id: newId('l'), name, role: 'custom', order: max + 10, sort, visible: true, locked: false })
    })
  }

  function updateLayer(layerId, patch, label = '修改圖層') {
    commit(label, (d) => {
      const l = d.layers.find((x) => x.id === layerId)
      if (l) Object.assign(l, patch)
    })
  }

  function moveLayer(layerId, dir) {
    commit('調整圖層順序', (d) => {
      const sorted = [...d.layers].sort((a, b) => a.order - b.order)
      const i = sorted.findIndex((l) => l.id === layerId)
      const j = i + dir
      if (j < 0 || j >= sorted.length) return false
      const t = sorted[i].order
      sorted[i].order = sorted[j].order
      sorted[j].order = t
    })
  }

  function deleteLayer(layerId) {
    if (doc.value.layers.length <= 1) return ui.toast('至少需保留一個圖層', 'warn')
    const count = doc.value.objects.filter((o) => o.layerId === layerId).length
    commit('刪除圖層', (d) => {
      const target = d.layers.find((l) => l.id !== layerId && l.role === 'world') || d.layers.find((l) => l.id !== layerId)
      for (const o of d.objects) if (o.layerId === layerId) o.layerId = target.id
      d.layers = d.layers.filter((l) => l.id !== layerId)
    })
    if (count) ui.toast(`圖層中的 ${count} 個物件已移到其他圖層`, 'info')
  }

  function moveToLayer(ids, layerId) {
    setProps(ids, { layerId }, '移到圖層')
  }

  function changeOrder(ids, mode) {
    if ((mode === 'forward' || mode === 'backward') && ids.length === 1) return stepOrder(ids[0], mode === 'forward' ? 1 : -1)
    commit('調整排序', (d) => {
      const objs = d.objects.filter((o) => ids.includes(o.id))
      for (const o of objs) {
        const layer = d.layers.find((l) => l.id === o.layerId)
        const peers = d.objects.filter((p) => p.layerId === o.layerId && !ids.includes(p.id))
        if (layer?.sort === 'footY') {
          // 動態深度層：用深度偏移排到同層最前／最後，腳底位置不變
          const keys = peers.map((p) => p.y + (p.depthOffset || 0))
          if (!keys.length) continue
          if (mode === 'front') o.depthOffset = Math.max(...keys) - o.y + 1
          if (mode === 'back') o.depthOffset = Math.min(...keys) - o.y - 1
          if (mode === 'forward') o.depthOffset = (o.depthOffset || 0) + 1
          if (mode === 'backward') o.depthOffset = (o.depthOffset || 0) - 1
          continue
        }
        const orders = peers.map((p) => p.order || 0)
        if (mode === 'front') o.order = Math.max(0, ...orders) + 1
        if (mode === 'back') o.order = Math.min(0, ...orders) - 1
        if (mode === 'forward') o.order = (o.order || 0) + 1
        if (mode === 'backward') o.order = (o.order || 0) - 1
      }
    })
  }

  // ---------- 場景設定 ----------
  async function setBackground(assetId, mode = 'original') {
    const a = await getAsset(assetId)
    if (!a) return
    await assets.ensureVersions([{ assetId, revision: a.revision }])
    const variantKey = a.defaultVariant in a.variants ? a.defaultVariant : Object.keys(a.variants)[0]
    const v = a.variants[variantKey]
    const crop = v.crop || [0, 0, ...v.size]
    const [W, H] = doc.value.size
    const s = mode === 'fit' ? Math.min(W / crop[2], H / crop[3]) : 1
    const w = crop[2] * s
    const h = crop[3] * s
    const left = mode === 'fit' ? (W - w) / 2 : 0
    const top = mode === 'fit' ? (H - h) / 2 : 0
    const anchor = v.anchor || [0.5, 1]
    commit('設定背景', (d) => {
      d.background = {
        assetId,
        revision: a.revision,
        variant: variantKey,
        x: left + anchor[0] * w,
        y: top + anchor[1] * h,
        scale: [s, s],
        opacity: 1,
        visible: true,
        locked: true
      }
    })
    assets.markUsed(assetId)
  }

  function sizeToBackground() {
    const bg = doc.value.background
    if (!bg) return
    const info = assets.resolveRef(bg)
    if (info.missing) return
    const crop = info.variant.crop || [0, 0, ...info.variant.size]
    const w = crop[2] * bg.scale[0]
    const h = crop[3] * bg.scale[1]
    const anchor = info.variant.anchor || [0.5, 1]
    commit('場景尺寸配合背景', (d) => {
      d.size = [Math.round(w), Math.round(h)]
      d.background.x = anchor[0] * w
      d.background.y = anchor[1] * h
    })
  }

  function updateBackground(patch, label = '修改背景') {
    commit(label, (d) => {
      if (patch === null) d.background = null
      else if (d.background) Object.assign(d.background, patch)
    })
  }

  function setGrid(grid, label = '修改網格') {
    if (grid.type !== 'free' && isDegenerateBasis(grid.u, grid.v)) {
      ui.toast('網格基向量為零或近乎共線，已保留上一個設定', 'error')
      return false
    }
    return commit(label, (d) => {
      d.grid = deepClone(grid)
    })
  }

  function setViewFlags(patch) {
    commit('切換網格／吸附', (d) => {
      Object.assign(d.view, patch)
    })
  }

  function setSceneProps(patch) {
    if (patch.size && !patch.size.every((n) => validNumber(n, { min: 1, max: 16384 }).ok)) {
      ui.toast('場景尺寸需為 1–16384 的數字', 'error')
      return false
    }
    return commit('修改場景設定', (d) => Object.assign(d, deepClone(patch)))
  }

  function fit(viewport) {
    if (!doc.value) return
    const v = fitView(doc.value.size, viewport)
    view.zoom = v.zoom
    view.pan = v.pan
  }

  return {
    sceneId, projectId, doc, tick, selection, enteredGroupId, history, historyTick, view, tool, saveStatus, saveError, readonly, pointer, refPerson,
    selectedObjects, canUndo, canRedo, hasPendingWrites,
    openScene, closeScene, commit, commitFrom, undo, redo, saveNow, saveAsCopy, manualSnapshot, touch,
    select, selectAll, enterGroup, addAsset, dropAsset, useAsBackground, objectToBackground, stepOrder, placeRelative, looksLikeBackground, addPrefab, moveObjects, transformObjects, nudge, setProps, setVariant,
    deleteSelection, duplicateSelection, copySelection, paste, align, distribute, toggleFlag, group, ungroup, renameGroup,
    applyLatestRevision, changeAnchor, relink, addLayer, updateLayer, moveLayer, deleteLayer, moveToLayer, changeOrder,
    setBackground, sizeToBackground, updateBackground, setGrid, setViewFlags, setSceneProps, fit
  }
})
