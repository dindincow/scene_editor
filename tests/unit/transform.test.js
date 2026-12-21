import { describe, it, expect } from 'vitest'
import { objectCorners, objectBounds, colliderToWorld, displaySize, hitObjectRect } from '../../src/core/transform.js'
import { drawOrder, compareFootY } from '../../src/core/sort.js'

describe('方向錨點（A06）', () => {
  it('不同尺寸方向圖切換時腳底（錨點世界位置）不變', () => {
    const obj = { x: 1088, y: 352, scale: [1, 1], rotation: 0 }
    const se = { size: [256, 160], anchor: [0.75, 1], crop: [0, 0, 256, 160] }
    const sw = { size: [240, 180], anchor: [0.25, 1], crop: [0, 0, 240, 180] }
    const bottomSE = objectCorners(obj, se)[2]
    const bottomSW = objectCorners(obj, sw)[3]
    // 各自錨點換算回世界都是 (1088,352)
    expect(bottomSE.x - 0.25 * 256).toBeCloseTo(1088)
    expect(bottomSW.x + 0.25 * 240).toBeCloseTo(1088)
    expect(bottomSE.y).toBeCloseTo(352)
    expect(bottomSW.y).toBeCloseTo(352)
  })
  it('裁切後以裁切區為錨點基準，baseScale 換算顯示尺寸', () => {
    const v = { size: [300, 300], crop: [100, 150, 80, 100], anchor: [0.5, 1], baseScale: 2 }
    expect(displaySize(v)).toEqual([160, 200])
    const b = objectBounds({ x: 0, y: 0, scale: [1, 1] }, v)
    expect(b).toEqual({ x: -80, y: -200, width: 160, height: 200 })
  })
  it('以錨點為中心縮放、翻轉、旋轉', () => {
    const v = { size: [100, 50], anchor: [0.5, 1] }
    const flipped = objectBounds({ x: 10, y: 10, scale: [2, 2], flipX: true }, v)
    expect(flipped.x).toBeCloseTo(-90)
    expect(flipped.width).toBeCloseTo(200)
    const rot = objectCorners({ x: 0, y: 0, scale: [1, 1], rotation: 90 }, v)
    // 順時針 90°：原左上 (-50,-50) → (50,-50)
    expect(rot[0].x).toBeCloseTo(50)
    expect(rot[0].y).toBeCloseTo(-50)
  })
  it('碰撞多邊形隨物件變換', () => {
    const pts = colliderToWorld({ x: 100, y: 100, scale: [2, 1], flipX: true }, [[-96, -36], [0, 0]])
    expect(pts[0]).toEqual([292, 64])
    expect(pts[1]).toEqual([100, 100])
  })
  it('矩形命中測試', () => {
    const v = { size: [100, 50], anchor: [0.5, 1] }
    expect(hitObjectRect({ x: 0, y: 0, scale: [1, 1] }, v, 0, -10)).toBe(true)
    expect(hitObjectRect({ x: 0, y: 0, scale: [1, 1] }, v, 0, 10)).toBe(false)
  })
})

describe('排序', () => {
  it('footY：Y+depthOffset、order、id', () => {
    const a = { id: 'a', y: 100, depthOffset: 0, order: 0 }
    const b = { id: 'b', y: 90, depthOffset: 20, order: 0 }
    const c = { id: 'c', y: 100, depthOffset: 0, order: 1 }
    expect([c, b, a].sort(compareFootY).map((o) => o.id)).toEqual(['a', 'c', 'b'])
  })
  it('圖層由下而上，固定層以 order 排序', () => {
    const doc = {
      layers: [
        { id: 'w', order: 30, sort: 'footY' },
        { id: 'g', order: 10, sort: 'fixed' }
      ],
      objects: [
        { id: 'o1', layerId: 'w', y: 500 },
        { id: 'o2', layerId: 'w', y: 100 },
        { id: 'o3', layerId: 'g', y: 900, order: 2 },
        { id: 'o4', layerId: 'g', y: 0, order: 1 }
      ]
    }
    const order = drawOrder(doc).flatMap((x) => x.objects.map((o) => o.id))
    expect(order).toEqual(['o4', 'o3', 'o2', 'o1'])
  })
})

import { splitVariant, joinVariant, variantLabel, actionsOf } from '../../src/core/transform.js'
describe('動作方向 key', () => {
  it('拆合與標籤', () => {
    expect(splitVariant('SE')).toEqual({ action: 'stand', dir: 'SE' })
    expect(splitVariant('sit:SE')).toEqual({ action: 'sit', dir: 'SE' })
    expect(joinVariant('stand', 'NE')).toBe('NE')
    expect(joinVariant('doze', 'SE')).toBe('doze:SE')
    expect(variantLabel('sit:SE')).toBe('坐著・東南 SE')
    expect(actionsOf({ 'sit:SE': 1, SE: 1, 'walk1:SE': 1 })).toEqual(['stand', 'walk1', 'sit'])
  })
})
