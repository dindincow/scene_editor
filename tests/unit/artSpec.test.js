import { describe, it, expect } from 'vitest'
import { computeArtSpec, sizeInCells, specMarkdown, aiPrompt } from '../../src/core/artSpec.js'
import { defaultGrid } from '../../src/core/grid.js'

describe('artSpec', () => {
  it('standard iso grid', () => {
    const s = computeArtSpec(defaultGrid('iso'), { cmPerCell: 50, personCm: 170 })
    expect(s.isStandard).toBe(true)
    expect(s.angleU).toBeCloseTo(26.565, 2)
    expect(s.cellW).toBe(128)
    expect(s.cellH).toBe(64)
    expect(s.slopeU).toBe('1:2.00')
    expect(s.personPx).toBe(Math.round(170 * Math.hypot(64, 32) / 50))
  })
  it('custom calibrated grid ~20°', () => {
    const s = computeArtSpec({ type: 'custom', origin: [0, 0], u: [80, 30], v: [-80, 30] })
    expect(s.isStandard).toBe(false)
    expect(s.angleU).toBeCloseTo(20.56, 1)
    expect(aiPrompt(s)).toContain('20.6 degrees')
  })
  it('ortho is flat', () => {
    expect(computeArtSpec(defaultGrid('ortho')).isFlat).toBe(true)
  })
  it('furniture size and markdown', () => {
    const s = computeArtSpec(defaultGrid('iso'), { cmPerCell: 50 })
    const f = sizeInCells(s, 200, 90, 85)
    expect(f.cellsLong).toBe(4)
    expect(f.cellsDeep).toBe(1.8)
    expect(specMarkdown(s, '大廳')).toContain('出圖規格：大廳')
  })
})
