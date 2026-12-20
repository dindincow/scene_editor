import { describe, it, expect } from 'vitest'
import { validatePolygon, pointInPolygon, insertVertexNear, circleInsidePolygon, rectPoints } from '../../src/core/geometry.js'
import {
  validateEvent, standCheck, nearestStandable, validateScene, interactionStandWorld, worldToLocalStand, findOwner,
  createArea, createSpawn, createPortal, createInteraction, createNpc, collectBlockers
} from '../../src/core/gameplay.js'
import { createSceneDoc, createObject, duplicateSceneDoc } from '../../src/core/scene.js'

describe('多邊形驗證', () => {
  it('少於三點、共線、自交、零面積被拒絕', () => {
    expect(validatePolygon([[0, 0], [10, 0]]).ok).toBe(false)
    expect(validatePolygon([[0, 0], [10, 0], [20, 0]]).ok).toBe(false)
    expect(validatePolygon([[0, 0], [10, 10], [10, 0], [0, 10]]).ok).toBe(false)
    expect(validatePolygon([[0, 0], [5, 5], [0, 0]]).ok).toBe(false)
    expect(validatePolygon([[0, 0], [NaN, 0], [5, 5]]).ok).toBe(false)
  })
  it('有效多邊形通過；點內判斷、插入頂點', () => {
    const sq = rectPoints(0, 0, 100, 100)
    expect(validatePolygon(sq).ok).toBe(true)
    expect(validatePolygon([[0, 0], [100, 0], [100, 100], [50, 40], [0, 100]]).ok).toBe(true)
    expect(pointInPolygon(50, 50, sq)).toBe(true)
    expect(pointInPolygon(150, 50, sq)).toBe(false)
    const r = insertVertexNear(sq, 50, -2)
    expect(r.index).toBe(1)
    expect(r.points.length).toBe(5)
    expect(circleInsidePolygon(50, 50, 8, sq)).toBe(true)
    expect(circleInsidePolygon(4, 50, 8, sq)).toBe(false)
  })
})

describe('事件白名單', () => {
  it('拒絕未知事件、多餘欄位與缺必填', () => {
    expect(validateEvent('eval', {})[0]).toContain('不在允許清單')
    expect(validateEvent('dialogue.open', { text: '' })).toContain('「對話內容」未填寫')
    expect(validateEvent('dialogue.open', { text: 'hi', script: 'alert(1)' })[0]).toContain('不允許的欄位')
    expect(validateEvent('ad.offer', { title: '通告', reward: -1 })[0]).toContain('有效數字')
    expect(validateEvent('ad.offer', { title: '通告', reward: 3000, text: '' })).toEqual([])
  })
  it('scene.change 檢查目標場景與出生點', () => {
    const scenes = new Map([['s-b', { name: 'B', spawns: [{ id: 'sp-1' }], portals: [] }]])
    expect(validateEvent('scene.change', { targetSceneId: 's-x', targetSpawnId: 'sp-1' }, { scenes })).toContain('目標場景不存在')
    expect(validateEvent('scene.change', { targetSceneId: 's-b', targetSpawnId: 'sp-9' }, { scenes })[0]).toContain('沒有指定的出生點')
    expect(validateEvent('scene.change', { targetSceneId: 's-b', targetSpawnId: 'sp-1' }, { scenes })).toEqual([])
  })
})

function room() {
  const doc = createSceneDoc({ projectId: 'p', name: '房間', size: [800, 600] })
  doc.walkAreas.push(createArea(rectPoints(100, 100, 700, 500), 'wa'))
  const desk = createObject({ assetId: 'a', revision: 1, variant: 'SE', layerId: doc.layers[3].id, x: 400, y: 300 })
  desk.collider = [[-60, -20], [60, -20], [60, 0], [-60, 0]]
  doc.objects.push(desk)
  return { doc, desk }
}

describe('通行判斷', () => {
  it('未畫可走區時整個畫布可走；畫了以後區外不可站', () => {
    const doc = createSceneDoc({ projectId: 'p', size: [800, 600] })
    expect(standCheck(doc, 400, 300).ok).toBe(true)
    expect(standCheck(doc, 3, 300).ok).toBe(false)
    const { doc: d2 } = room()
    expect(standCheck(d2, 50, 50).reason).toBe('不在可走區內')
    expect(standCheck(d2, 105, 300).ok).toBe(false) // 腳底圓超出邊界
  })
  it('物件碰撞依變換轉成世界座標並阻擋；停用碰撞後可通行；隱藏不等於停用', () => {
    const { doc, desk } = room()
    expect(standCheck(doc, 400, 290).reason).toBe('被物件碰撞區擋住')
    expect(standCheck(doc, 400, 330).ok).toBe(true)
    desk.visible = false
    expect(standCheck(doc, 400, 290).ok).toBe(false)
    desk.enabled = false
    expect(standCheck(doc, 400, 290).ok).toBe(true)
  })
  it('旋轉 90° 後碰撞跟著轉', () => {
    const { doc, desk } = room()
    desk.rotation = 90
    expect(standCheck(doc, 450, 300).ok).toBe(true) // 原本橫向範圍外
    expect(standCheck(doc, 410, 340).ok).toBe(false)
  })
  it('最近可站位置', () => {
    const { doc } = room()
    const p = nearestStandable(doc, 400, 290)
    expect(p).not.toBeNull()
    expect(standCheck(doc, p.x, p.y).ok).toBe(true)
  })
})

describe('互動站位跟隨物件', () => {
  it('移動、翻轉與方向專屬站位', () => {
    const { doc, desk } = room()
    const it = createInteraction(desk.id, [0, 30])
    doc.interactions.push(it)
    expect(interactionStandWorld(doc, it)).toEqual({ x: 400, y: 330 })
    desk.x = 500
    expect(interactionStandWorld(doc, it)).toEqual({ x: 500, y: 330 })
    it.localStand = [20, 30]
    desk.flipX = true
    expect(interactionStandWorld(doc, it).x).toBeCloseTo(480)
    desk.flipX = false
    it.standByVariant = { SW: [-20, 30] }
    desk.variant = 'SW'
    expect(interactionStandWorld(doc, it).x).toBeCloseTo(480)
    const local = worldToLocalStand(findOwner(doc, desk.id), 470, 340)
    expect(local[0]).toBeCloseTo(-30)
    expect(local[1]).toBeCloseTo(40)
  })
})

describe('檢查清單', () => {
  function twoRooms() {
    const { doc: a } = room()
    a.sceneId = 's-a'
    const spA = createSpawn(200, 400)
    a.spawns.push(spA)
    const b = createSceneDoc({ projectId: 'p', name: 'B', size: [800, 600] })
    b.sceneId = 's-b'
    const spB = createSpawn(300, 300)
    b.spawns.push(spB)
    const toB = createPortal(rectPoints(600, 380, 690, 480))
    toB.targetSceneId = 's-b'
    toB.targetSpawnId = spB.id
    a.portals.push(toB)
    const toA = createPortal(rectPoints(0, 0, 60, 60))
    toA.targetSceneId = 's-a'
    toA.targetSpawnId = spA.id
    b.portals.push(toA)
    const scenes = new Map([[a.sceneId, { name: a.name, spawns: a.spawns, portals: a.portals }], [b.sceneId, { name: b.name, spawns: b.spawns, portals: b.portals }]])
    return { a, b, scenes, spB, toB }
  }
  it('正確資料沒有錯誤', () => {
    const { a, b, scenes } = twoRooms()
    expect(validateScene(a, { scenes }).filter((i) => i.level === 'error')).toEqual([])
    expect(validateScene(b, { scenes }).filter((i) => i.level === 'error')).toEqual([])
  })
  it('刪除目標出生點後攔截並定位到傳送點（A18）', () => {
    const { a, b, scenes, toB } = twoRooms()
    b.spawns = []
    scenes.set('s-b', { name: 'B', spawns: [], portals: b.portals })
    const errs = validateScene(a, { scenes }).filter((i) => i.level === 'error')
    expect(errs[0].code).toBe('portal-missing-spawn')
    expect(errs[0].target).toEqual({ kind: 'portal', id: toB.id })
  })
  it('門指向不存在場景、重複 ID、站位被擋、錯誤事件、孤立出生點、隱藏仍阻擋', () => {
    const { a, scenes, toB } = twoRooms()
    toB.targetSceneId = 's-gone'
    a.spawns.push({ ...createSpawn(400, 290) })
    a.spawns.push({ ...a.spawns[0] })
    const desk = a.objects[0]
    const it = createInteraction(desk.id, [0, -10])
    it.eventId = 'ad.offer'
    it.payload = { title: '' }
    a.interactions.push(it)
    desk.visible = false
    const codes = validateScene(a, { scenes }).map((i) => i.code)
    for (const c of ['portal-missing-scene', 'duplicate-id', 'spawn-blocked', 'stand-blocked', 'bad-event', 'orphan-spawn', 'hidden-blocking']) expect(codes).toContain(c)
  })
  it('NPC 也會阻擋', () => {
    const { doc } = room()
    doc.npcs.push(createNpc(200, 200))
    expect(collectBlockers(doc).circles.length).toBe(1)
    expect(standCheck(doc, 205, 200).reason).toBe('與 NPC 重疊')
  })
  it('場景副本的互動擁有者同步換新 ID', () => {
    const { doc, desk } = room()
    doc.interactions.push(createInteraction(desk.id))
    const { doc: copy } = duplicateSceneDoc(doc, { name: '副本' })
    expect(copy.interactions[0].ownerId).toBe(copy.objects[0].id)
    expect(copy.objects[0].id).not.toBe(desk.id)
  })
})
