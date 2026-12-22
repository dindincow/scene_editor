import { describe, it, expect } from 'vitest'
import { scaleOf, DEFAULT_ASSETS } from '../../src/demo/defaultAssets.js'

describe('scaleOf：人物放大、家具縮小', () => {
  it('人物 0.5 → 0.625（站立 160px）', () => {
    expect(scaleOf({ file: 'barista_SE.png', category: '角色/NPC', baseScale: 0.5 })).toBe(0.625)
  })
  it('家具 ×0.75', () => {
    expect(scaleOf({ file: 'coffee_chair.png', category: '都市/家具', baseScale: 0.235 })).toBe(0.1763)
    expect(scaleOf({ file: 'coffee_counter.png', category: '都市/家具', baseScale: 1.148 })).toBe(0.861)
  })
  it('場景圖與地毯、門口花台、花瓶不變', () => {
    expect(scaleOf({ file: 'coffee_shop_1080.png', category: '場景圖', baseScale: 1 })).toBe(1)
    expect(scaleOf({ file: 'coffee_floral_rug.png', category: '都市/陳設', baseScale: 1.148 })).toBe(1.148)
  })
  it('所有內建人物都放大', () => {
    for (const d of DEFAULT_ASSETS.filter((x) => x.category.startsWith('角色'))) expect(scaleOf(d)).toBeCloseTo(d.baseScale * 1.25)
  })
})
