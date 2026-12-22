import 'fake-indexeddb/auto'
import { describe, it, expect } from 'vitest'
import { isOldCharAsset, DEFAULT_ASSETS } from '../../src/demo/defaultAssets.js'

describe('移除舊上班族與主角（女）的比對', () => {
  it('命中舊 office_worker 與 boss', () => {
    expect(isOldCharAsset({ name: '上班族', baseKey: 'office_worker', aliases: ['office_worker_SE'] })).toBe(true)
    expect(isOldCharAsset({ name: '主角（女）', baseKey: 'boss', aliases: ['boss_front', 'boss_back'] })).toBe(true)
    // 使用者改過 baseKey 也能靠別名命中
    expect(isOldCharAsset({ name: 'x', baseKey: 'x', aliases: ['office_worker_doze_SW'] })).toBe(true)
  })
  it('不誤刪 office_worker2、ad_boss 等', () => {
    expect(isOldCharAsset({ name: '上班族', baseKey: 'office_worker2', aliases: ['office_worker2_SE', 'office_worker2_walk1_SE'] })).toBe(false)
    expect(isOldCharAsset({ name: '廣告公司老闆', baseKey: 'ad_boss', aliases: ['ad_boss_SE'] })).toBe(false)
    expect(isOldCharAsset({ name: 'boss2', baseKey: 'boss2', aliases: ['boss2_front'] })).toBe(false)
    expect(isOldCharAsset({ name: 'a', baseKey: 'a' })).toBe(false)
  })
  it('內建素材清單沒有舊檔，有 office_worker2', () => {
    const files = DEFAULT_ASSETS.map((d) => d.file)
    expect(files.some((f) => /^office_worker_/.test(f) || /^boss_/.test(f))).toBe(false)
    expect(files.filter((f) => f.startsWith('office_worker2_'))).toHaveLength(22)
  })
})
