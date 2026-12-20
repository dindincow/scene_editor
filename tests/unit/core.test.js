import { describe, it, expect } from 'vitest'
import { History } from '../../src/core/history.js'
import { groupObjects, ungroup, expandSelection } from '../../src/core/group.js'
import { buildPrefab, instantiatePrefab } from '../../src/core/prefab.js'
import { createSceneDoc, createObject, duplicateSceneDoc, worldLayerId } from '../../src/core/scene.js'
import { validNumber } from '../../src/core/sanitize.js'
import { validateScene } from '../../src/io/schema.js'

function sampleDoc() {
  const doc = createSceneDoc({ projectId: 'p1', name: '測試' })
  const wl = worldLayerId(doc)
  doc.objects.push(createObject({ assetId: 'a-desk', revision: 1, variant: 'SE', layerId: wl, x: 100, y: 200 }))
  doc.objects.push(createObject({ assetId: 'a-chair', revision: 1, variant: 'front', layerId: wl, x: 140, y: 230 }))
  doc.objects.push(createObject({ assetId: 'a-pc', revision: 1, variant: 'default', layerId: wl, x: 100, y: 190 }))
  return doc
}

describe('指令歷史（A07）', () => {
  it('拖動 50 次只提交一次：一次復原回起點，重做回終點', () => {
    const h = new History(100)
    const start = { x: 0 }
    let state = { ...start }
    // 拖曳中只暫時更新節點，放開時提交一次
    for (let i = 0; i < 50; i++) state.x = i
    h.record(start, '移動')
    state = { x: 49 }
    const u = h.undo(state)
    expect(u.state).toEqual({ x: 0 })
    const r = h.redo(u.state)
    expect(r.state).toEqual({ x: 49 })
  })
  it('只保留最近 100 步，新增指令清除重做', () => {
    const h = new History(100)
    for (let i = 0; i < 150; i++) h.record({ i }, 'x')
    expect(h.undoStack.length).toBe(100)
    h.undo({ i: 150 })
    expect(h.canRedo).toBe(true)
    h.record({ i: 999 }, 'y')
    expect(h.canRedo).toBe(false)
  })
  it('歷史為快照副本，後續修改不影響', () => {
    const h = new History()
    const s = { a: [1] }
    h.record(s)
    s.a.push(2)
    expect(h.undo(s).state).toEqual({ a: [1] })
  })
})

describe('群組', () => {
  it('組合與解組後子件世界位置不變', () => {
    const doc = sampleDoc()
    const ids = doc.objects.map((o) => o.id)
    const before = doc.objects.map((o) => [o.x, o.y])
    const r = groupObjects(doc, ids)
    expect(r.ok).toBe(true)
    expect(doc.objects.every((o) => o.groupId === r.group.id)).toBe(true)
    ungroup(doc, r.group.id)
    expect(doc.objects.map((o) => [o.x, o.y])).toEqual(before)
    expect(doc.groups.length).toBe(0)
  })
  it('V1 單層：合併既有群組時攤平', () => {
    const doc = sampleDoc()
    const [a, b, c] = doc.objects
    groupObjects(doc, [a.id, b.id])
    const r = groupObjects(doc, [a.id, b.id, c.id])
    expect(r.flattened).toBe(true)
    expect(doc.groups.length).toBe(1)
  })
  it('點選子件會擴展為整組，進入群組後不擴展', () => {
    const doc = sampleDoc()
    const [a, b] = doc.objects
    const r = groupObjects(doc, [a.id, b.id])
    expect(expandSelection(doc, [a.id]).sort()).toEqual([a.id, b.id].sort())
    expect(expandSelection(doc, [a.id], r.group.id)).toEqual([a.id])
  })
})

describe('預製物件（A08）', () => {
  it('兩個副本與預製庫互相獨立，所有實體 ID 唯一', () => {
    const doc = sampleDoc()
    const prefab = buildPrefab(doc.objects, doc.layers, { name: '接待區 A' })
    const snapshot = JSON.stringify(prefab)
    const roomA = createSceneDoc({ projectId: 'p1', name: 'A' })
    const roomB = createSceneDoc({ projectId: 'p1', name: 'B' })
    const i1 = instantiatePrefab(prefab, 500, 500, roomA.layers)
    const i2 = instantiatePrefab(prefab, 800, 300, roomB.layers)
    roomA.objects.push(...i1.objects)
    roomB.objects.push(...i2.objects)
    // 拆掉其中一張椅子
    roomA.objects = roomA.objects.filter((o) => o.assetId !== 'a-chair')
    expect(roomB.objects.some((o) => o.assetId === 'a-chair')).toBe(true)
    expect(JSON.stringify(prefab)).toBe(snapshot)
    const ids = [...i1.objects, ...i2.objects].map((o) => o.id).concat([i1.group.id, i2.group.id])
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('以樞紐落點換算位置，保持相對關係與圖層語義', () => {
    const doc = sampleDoc()
    const prefab = buildPrefab(doc.objects, doc.layers, { name: 'x' })
    const target = createSceneDoc({ projectId: 'p2' })
    const r = instantiatePrefab(prefab, 1000, 1000, target.layers)
    const dx = r.objects[1].x - r.objects[0].x
    const dy = r.objects[1].y - r.objects[0].y
    expect(dx).toBeCloseTo(40)
    expect(dy).toBeCloseTo(30)
    expect(r.objects.every((o) => o.layerId === worldLayerId(target))).toBe(true)
    expect(Math.max(...r.objects.map((o) => o.y))).toBeCloseTo(1000)
  })
  it('缺少對應圖層時提示並放入世界物件層', () => {
    const doc = sampleDoc()
    const prefab = buildPrefab(doc.objects, doc.layers, { name: 'x' })
    prefab.children[0].layerRole = 'nope'
    prefab.children[0].layerName = '不存在'
    const target = createSceneDoc({ projectId: 'p2' })
    const r = instantiatePrefab(prefab, 0, 0, target.layers)
    expect(r.warnings.length).toBe(1)
  })
})

describe('場景副本', () => {
  it('所有實體換新 ID，改動副本不影響原場景', () => {
    const doc = sampleDoc()
    groupObjects(doc, doc.objects.slice(0, 2).map((o) => o.id))
    const { doc: copy } = duplicateSceneDoc(doc, { name: '四人版' })
    expect(copy.sceneId).not.toBe(doc.sceneId)
    const origIds = new Set([...doc.objects.map((o) => o.id), ...doc.layers.map((l) => l.id), ...doc.groups.map((g) => g.id)])
    for (const o of copy.objects) expect(origIds.has(o.id)).toBe(false)
    for (const o of copy.objects) expect(copy.layers.some((l) => l.id === o.layerId)).toBe(true)
    expect(copy.objects.filter((o) => o.groupId).every((o) => o.groupId === copy.groups[0].id)).toBe(true)
    copy.objects[0].x = 9999
    expect(doc.objects[0].x).toBe(100)
  })
  it('可選擇不帶入 NPC 與事件', () => {
    const doc = sampleDoc()
    doc.npcs.push({ id: 'n1' })
    expect(duplicateSceneDoc(doc, { includeGameData: false }).doc.npcs).toEqual([])
    expect(duplicateSceneDoc(doc).doc.npcs[0].id).not.toBe('n1')
  })
})

describe('輸入驗證', () => {
  it('拒絕 NaN、無限值、零尺寸', () => {
    expect(validNumber('abc').ok).toBe(false)
    expect(validNumber(Infinity).ok).toBe(false)
    expect(validNumber('').ok).toBe(false)
    expect(validNumber(0, { nonZero: true }).ok).toBe(false)
    expect(validNumber('12.5').value).toBe(12.5)
  })
})

describe('JSON Schema', () => {
  it('PRD 範例場景通過驗證，空背景合法', () => {
    const doc = {
      schemaVersion: 1, projectId: 'p-modern', sceneId: 's-lobby', name: '廣告公司大廳', size: [1920, 1080], background: null,
      grid: { type: 'iso', origin: [960, 160], u: [64, 32], v: [-64, 32], step: 1 },
      assets: [{ id: 'a-desk', revision: 1, name: '木質接待櫃檯', variants: { SE: { src: 'assets/a-desk/1/SE.png', size: [256, 160], anchor: [0.5, 1], crop: [0, 0, 256, 160] } } }],
      layers: [{ id: 'l-world', name: '世界物件', order: 10, sort: 'footY', visible: true, locked: false }],
      groups: [],
      objects: [{ id: 'o-desk', assetId: 'a-desk', revision: 1, variant: 'SE', layerId: 'l-world', groupId: null, x: 1088, y: 352, scale: [1, 1], rotation: 0, flipX: false, flipY: false, opacity: 1, order: 0, depthOffset: 0, visible: true, locked: false, enabled: true, collider: [[-96, -36], [0, -76], [96, -36], [0, 0]] }],
      walkAreas: [], blockAreas: [], spawns: [], npcs: [], portals: [], interactions: []
    }
    expect(validateScene(doc)).toEqual({ ok: true, errors: [] })
  })
  it('錯誤資料被拒絕並列出錯誤', () => {
    const r = validateScene({ schemaVersion: 1, sceneId: 'x', name: 'x', size: [0, 10], grid: {}, layers: [], objects: [{ id: 'o' }] })
    expect(r.ok).toBe(false)
    expect(r.errors.length).toBeGreaterThan(0)
  })
})
