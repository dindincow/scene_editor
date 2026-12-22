import 'fake-indexeddb/auto'
import { describe, it, expect } from 'vitest'
import { isOldCoffeeGrid, COFFEE_SHOP_GRID } from '../../src/demo/starterScene.js'

describe('咖啡廳舊網格比對', () => {
  it('只認得舊量測值', () => {
    expect(isOldCoffeeGrid({ type: 'custom', origin: [780.86, 685.83], u: [87.27, 39.04], v: [-88.42, 37.32], step: 1 })).toBe(true)
    expect(isOldCoffeeGrid({ type: 'custom', origin: [765.43, 709.96], u: [64.2, 32.58], v: [-64.2, 32.42], step: 1 })).toBe(true)
    expect(isOldCoffeeGrid(COFFEE_SHOP_GRID)).toBe(false)
    expect(isOldCoffeeGrid({ type: 'custom', origin: [780.86, 685.83], u: [87.27, 39.04], v: [-88, 37], step: 1 })).toBe(false)
    expect(isOldCoffeeGrid(null)).toBe(false)
  })
})
