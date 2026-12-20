import { describe, it, expect } from 'vitest'
import { worldToGrid, gridToWorld, snapPoint, customGridFromPoints, pointerToWorld, worldToScreen, zoomAround, isDegenerateBasis, angleToNearestGridAxis, defaultGrid } from '../../src/core/grid.js'
import { objectCorners } from '../../src/core/transform.js'

const grid = { type: 'iso', origin: [960, 160], u: [64, 32], v: [-64, 32], step: 1 }

describe('座標測試向量（PRD 7.2）', () => {
  it('i=4, j=2 → 錨點 (1088, 352)', () => {
    expect(gridToWorld(grid, 4, 2)).toEqual({ x: 1088, y: 352 })
  })
  it('反算回同一格，誤差 < 0.01', () => {
    const g = worldToGrid(grid, 1088, 352)
    expect(Math.abs(g.i - 4)).toBeLessThan(0.01)
    expect(Math.abs(g.j - 2)).toBeLessThan(0.01)
  })
  it('256×160、錨點 [0.5,1] 的未旋轉圖像左上為 (960, 192)', () => {
    const obj = { x: 1088, y: 352, scale: [1, 1], rotation: 0 }
    const variant = { size: [256, 160], anchor: [0.5, 1], crop: [0, 0, 256, 160] }
    const tl = objectCorners(obj, variant)[0]
    expect(tl.x).toBeCloseTo(960, 6)
    expect(tl.y).toBeCloseTo(192, 6)
  })
  it('平移 (30,20)、zoom 0.5 時畫布位置為 (574,196)，反算回世界無漂移', () => {
    const pan = { x: 30, y: 20 }
    const s = worldToScreen({ x: 1088, y: 352 }, pan, 0.5)
    expect(s).toEqual({ x: 574, y: 196 })
    const w = pointerToWorld(s, pan, 0.5)
    expect(Math.abs(w.x - 1088)).toBeLessThan(0.01)
    expect(Math.abs(w.y - 352)).toBeLessThan(0.01)
    const g = worldToGrid(grid, w.x, w.y)
    expect(Math.round(g.i)).toBe(4)
    expect(Math.round(g.j)).toBe(2)
  })
  it('反覆縮放平移 1000 次無累積漂移', () => {
    let view = { zoom: 1, pan: { x: 0, y: 0 } }
    for (let k = 0; k < 1000; k++) view = zoomAround(view, { x: 400 + (k % 7), y: 300 - (k % 5) }, view.zoom * (k % 2 ? 1.1 : 1 / 1.1))
    const s = worldToScreen({ x: 1088, y: 352 }, view.pan, view.zoom)
    const w = pointerToWorld(s, view.pan, view.zoom)
    expect(Math.abs(w.x - 1088)).toBeLessThan(0.01)
    expect(Math.abs(w.y - 352)).toBeLessThan(0.01)
  })
})

describe('吸附', () => {
  it('整格吸附對 i、j 各自取整', () => {
    const p = gridToWorld(grid, 4.3, 1.8)
    expect(snapPoint(grid, p.x, p.y, 'full')).toEqual(gridToWorld(grid, 4, 2))
  })
  it('半格吸附取最接近 0.5 的倍數', () => {
    const p = gridToWorld(grid, 4.3, 1.8)
    const s = snapPoint(grid, p.x, p.y, 'half')
    const g = worldToGrid(grid, s.x, s.y)
    expect(g.i).toBeCloseTo(4.5)
    expect(g.j).toBeCloseTo(2)
  })
  it('自由模式與關閉吸附不改座標', () => {
    expect(snapPoint({ ...grid, type: 'free' }, 10.3, 20.7)).toEqual({ x: 10.3, y: 20.7 })
    expect(snapPoint(grid, 10.3, 20.7, 'off')).toEqual({ x: 10.3, y: 20.7 })
  })
  it('縮放限制在 10%–800%', () => {
    expect(zoomAround({ zoom: 1, pan: { x: 0, y: 0 } }, { x: 0, y: 0 }, 100).zoom).toBe(8)
    expect(zoomAround({ zoom: 1, pan: { x: 0, y: 0 } }, { x: 0, y: 0 }, 0.001).zoom).toBe(0.1)
  })
})

describe('自訂斜網格校準（A05）', () => {
  it('共線三點被拒絕', () => {
    const r = customGridFromPoints({ x: 0, y: 0 }, { x: 100, y: 50 }, { x: 200, y: 100 }, 4, 4)
    expect(r.ok).toBe(false)
  })
  it('格數 ≤ 0 被拒絕', () => {
    expect(customGridFromPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }, 0, 4).ok).toBe(false)
  })
  it('有效三點：U=(A−O)/格數、V=(B−O)/格數，且 A、B 落在格線上', () => {
    const O = { x: 500, y: 300 }
    const A = { x: 820, y: 440 }
    const B = { x: 260, y: 420 }
    const r = customGridFromPoints(O, A, B, 5, 4)
    expect(r.ok).toBe(true)
    expect(r.grid.u).toEqual([64, 28])
    expect(r.grid.v).toEqual([-60, 30])
    const ga = worldToGrid(r.grid, A.x, A.y)
    expect(ga.i).toBeCloseTo(5)
    expect(ga.j).toBeCloseTo(0)
    const gb = worldToGrid(r.grid, B.x, B.y)
    expect(gb.i).toBeCloseTo(0)
    expect(gb.j).toBeCloseTo(4)
  })
  it('零向量與近乎共線判定', () => {
    expect(isDegenerateBasis([0, 0], [1, 1])).toBe(true)
    expect(isDegenerateBasis([64, 32], [64, 33])).toBe(true)
    expect(isDegenerateBasis([64, 32], [-64, 32])).toBe(false)
  })
  it('家具底邊角度差', () => {
    expect(angleToNearestGridAxis(grid, { x: 0, y: 0 }, { x: 64, y: 32 })).toBeCloseTo(0)
    expect(angleToNearestGridAxis(grid, { x: 0, y: 0 }, { x: 100, y: 0 })).toBeGreaterThan(3)
  })
  it('預設等角網格 128×64', () => {
    const g = defaultGrid('iso')
    expect(g.u).toEqual([64, 32])
    expect(g.v).toEqual([-64, 32])
  })
})
