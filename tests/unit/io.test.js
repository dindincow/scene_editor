import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { probeImage, validateProbe, parseDirectionName } from '../../src/io/imageProbe.js'
import { checkZipEntries, checkZipPath } from '../../src/io/zipSafety.js'
import { encodePng } from '../../scripts/png.mjs'

describe('圖片檔頭檢查（解碼前）', () => {
  it('讀出 PNG 尺寸', () => {
    const info = probeImage(new Uint8Array(encodePng(256, 160, () => [0, 0, 0, 0])))
    expect(info).toMatchObject({ format: 'png', width: 256, height: 160, animated: false })
    expect(validateProbe(info, 1000)).toBeNull()
  })
  it('拒絕動畫 PNG、SVG、壞檔、超大尺寸與容量', () => {
    const anim = probeImage(new Uint8Array(encodePng(8, 8, () => [0, 0, 0, 255], { animated: true })))
    expect(validateProbe(anim, 100)).toMatch('動畫')
    expect(validateProbe(probeImage(new TextEncoder().encode('<svg xmlns="x"><script/></svg>          ')), 100)).toMatch('SVG')
    expect(validateProbe(probeImage(new Uint8Array([1, 2, 3])), 3)).toBeTruthy()
    expect(validateProbe({ format: 'png', width: 9000, height: 10 }, 100)).toMatch('8192')
    expect(validateProbe({ format: 'png', width: 8000, height: 8000 }, 100)).toMatch('3200')
    expect(validateProbe({ format: 'png', width: 10, height: 10 }, 26 * 1024 * 1024)).toMatch('25')
  })
  it('辨識 JPEG 與 WebP 檔頭', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 120, 0, 200, 3, 0, 0, 0, 0, 0, 0])
    expect(probeImage(jpeg)).toMatchObject({ format: 'jpeg', width: 200, height: 120 })
    const webp = new Uint8Array(32)
    webp.set(new TextEncoder().encode('RIFF'), 0)
    webp.set(new TextEncoder().encode('WEBPVP8X'), 8)
    webp[20] = 0x02
    webp[24] = 99
    webp[27] = 49
    expect(probeImage(webp)).toMatchObject({ format: 'webp', width: 100, height: 50, animated: true })
  })
  it('測試素材壞檔會被檢出', () => {
    const path = 'fixtures/images/broken.png'
    if (!fs.existsSync(path)) return
    const info = probeImage(new Uint8Array(fs.readFileSync(path)))
    expect(info.error).toBeTruthy()
  })
  it('依檔名推斷方向', () => {
    expect(parseDirectionName('sofa2_front.png')).toEqual({ base: 'sofa2', direction: 'front' })
    expect(parseDirectionName('counter_SE.png')).toEqual({ base: 'counter', direction: 'SE' })
    expect(parseDirectionName('desk_pair.png')).toEqual({ base: 'desk_pair', direction: 'default' })
  })
  it('依檔名推斷動作＋方向', () => {
    expect(parseDirectionName('office_worker_sit_SE.png')).toEqual({ base: 'office_worker', direction: 'sit:SE' })
    expect(parseDirectionName('office_worker_walk1_nw.png')).toEqual({ base: 'office_worker', direction: 'walk1:NW' })
    expect(parseDirectionName('office_worker_stand_SE.png')).toEqual({ base: 'office_worker', direction: 'SE' })
    expect(parseDirectionName('table_set_front.png')).toEqual({ base: 'table_set', direction: 'front' })
  })
})

describe('ZIP 安全檢查（A12）', () => {
  it('拒絕絕對路徑、路徑穿越、腳本、遠端資源', () => {
    expect(checkZipPath('/etc/passwd')).toBeTruthy()
    expect(checkZipPath('C:/x.png')).toBeTruthy()
    expect(checkZipPath('assets/../../x.png')).toBeTruthy()
    expect(checkZipPath('assets/a.js')).toBeTruthy()
    expect(checkZipPath('assets/files/abc.png')).toBeNull()
  })
  it('重複路徑、檔案數與解壓總量上限', () => {
    expect(checkZipEntries([{ path: 'a.png', size: 1 }, { path: 'A.png', size: 1 }]).ok).toBe(false)
    const many = Array.from({ length: 5001 }, (_, i) => ({ path: `f${i}.png`, size: 1 }))
    expect(checkZipEntries(many).ok).toBe(false)
    expect(checkZipEntries([{ path: 'big.png', size: 513 * 1024 * 1024 }]).ok).toBe(false)
    expect(checkZipEntries([{ path: 'scenes/a.json', size: 10 }, { path: 'dir/', dir: true }]).ok).toBe(true)
  })
})
