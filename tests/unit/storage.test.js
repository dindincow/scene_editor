import 'fake-indexeddb/auto'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

// 瀏覽器解碼 API 在 Node 中以檔頭尺寸模擬（真實解碼由 e2e 驗證）
vi.mock('../../src/io/imageTools.js', async () => {
  const { probeImage } = await import('../../src/io/imageProbe.js')
  return {
    THUMB_SIZE: 192,
    decodeBlob: async (blob) => {
      const info = probeImage(new Uint8Array(await blob.arrayBuffer()))
      if (info.error) throw new Error('decode failed')
      return { width: info.width, height: info.height, close() {} }
    },
    makeThumbnail: async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
    alphaBounds: (src) => [0, 0, src.width, src.height]
  }
})

const { createDb, useDb, db: _db } = await import('../../src/storage/db.js')
const assetRepo = await import('../../src/storage/assetRepo.js')
const projectRepo = await import('../../src/storage/projectRepo.js')
const zipIO = await import('../../src/io/zipIO.js')
const { createObject, worldLayerId, createSceneDoc } = await import('../../src/core/scene.js')
const { encodePng } = await import('../../scripts/png.mjs')
void _db

let dbIndex = 0
beforeEach(async () => {
  useDb(createDb(`test-${++dbIndex}`))
})

function pngFile(name, w, h, color = [255, 0, 0]) {
  return new File([encodePng(w, h, () => [...color, 255])], name, { type: 'image/png' })
}
function fixtureFiles() {
  const dir = 'fixtures/images'
  const list = []
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f)
    if (fs.statSync(p).isDirectory()) continue
    list.push(new File([fs.readFileSync(p)], f))
  }
  list.push(new File([fs.readFileSync(path.join(dir, 'other', 'box_02.png'))], 'box_02.png'))
  return list
}

describe('批次匯入（A02）', () => {
  it('30 檔：統計相符，同圖異名沿用、同名異圖另建、壞檔逐項列出', async () => {
    const files = fixtureFiles()
    expect(files.length).toBe(30)
    const results = await assetRepo.importFiles(files, { category: '都市/家具' })
    expect(results.length).toBe(30)
    const by = (s) => results.filter((r) => r.status === s)
    const total = ['added', 'variant', 'duplicate', 'skipped', 'error'].reduce((n, s) => n + by(s).length, 0)
    expect(total).toBe(30)
    expect(results.find((r) => r.name === 'box_01_copy.png').status).toBe('duplicate')
    expect(results.find((r) => r.name === 'broken.png').status).toBe('error')
    expect(results.find((r) => r.name === 'anim.png').status).toBe('skipped')
    expect(results.find((r) => r.name === 'evil.svg').status).toBe('skipped')
    const box02 = results.filter((r) => r.name === 'box_02.png')
    expect(box02.every((r) => r.status === 'added')).toBe(true)
    expect(box02[0].assetId).not.toBe(box02[1].assetId)
    // 方向合併：counter_SE + counter_SW → 同一素材
    const counter = (await assetRepo.listAssets()).find((a) => a.name === 'counter')
    expect(Object.keys(counter.variants).sort()).toEqual(['SE', 'SW'])
    // 同圖異名加入別名
    const box01 = (await assetRepo.listAssets()).find((a) => a.name === 'box_01')
    expect(box01.aliases).toContain('box_01_copy')
  })
  it('取消未處理佇列', async () => {
    const ctrl = new AbortController()
    ctrl.abort()
    const r = await assetRepo.importFiles([pngFile('a.png', 4, 4)], {}, () => {}, ctrl.signal)
    expect(r[0].status).toBe('cancelled')
  })
})

async function setupScene() {
  const [res] = await assetRepo.importFiles([pngFile('desk_SE.png', 256, 160)], {})
  const asset = await assetRepo.getAsset(res.assetId)
  const project = await projectRepo.createProject({ name: '現代廣告公司' })
  const doc = createSceneDoc({ projectId: project.id, name: '大廳' })
  doc.objects.push(createObject({ assetId: asset.id, revision: 1, variant: 'SE', layerId: worldLayerId(doc), x: 1088, y: 352 }))
  const rec = await projectRepo.createScene(project.id, { doc })
  return { asset, project, rec }
}

describe('版本與引用保護（A09）', () => {
  it('替換原圖建立新版，舊場景固定舊版；刪除仍被引用的素材受阻並列出位置', async () => {
    const { asset, rec } = await setupScene()
    const oldHash = asset.variants.SE.hash
    const updated = await assetRepo.replaceVariantImage(asset.id, 'SE', pngFile('desk_v2.png', 300, 200, [0, 255, 0]))
    expect(updated.revision).toBe(2)
    const v1 = await assetRepo.getVersion(asset.id, 1)
    expect(v1.variants.SE.hash).toBe(oldHash)
    const scene = await projectRepo.getScene(rec.id)
    expect(scene.doc.objects[0].revision).toBe(1)
    const del = await assetRepo.deleteAsset(asset.id)
    expect(del.ok).toBe(false)
    expect(del.refs[0].label).toContain('大廳')
  })
  it('錨點修改：已被引用時建立新版本', async () => {
    const { asset } = await setupScene()
    const r = await assetRepo.updateVariantGeometry(asset.id, 'SE', { anchor: [0.75, 1] })
    expect(r.newRevision).toBe(true)
    expect((await assetRepo.getVersion(asset.id, 1)).variants.SE.anchor).toEqual([0.5, 1])
  })
  it('未被引用的素材可刪除，並回收無人使用的原圖', async () => {
    const [res] = await assetRepo.importFiles([pngFile('lonely.png', 8, 8)], {})
    const a = await assetRepo.getAsset(res.assetId)
    expect((await assetRepo.deleteAsset(a.id)).ok).toBe(true)
    expect(await assetRepo.getBlobRecord(a.variants.default.hash)).toBeUndefined()
  })
})

describe('儲存衝突（A13）', () => {
  it('revision 不符時拒絕寫入，不靜默覆蓋', async () => {
    const { rec } = await setupScene()
    const r2 = await projectRepo.saveSceneDoc(rec.id, { ...rec.doc, name: '第一次' }, 1)
    expect(r2).toBe(2)
    await expect(projectRepo.saveSceneDoc(rec.id, { ...rec.doc, name: '舊分頁' }, 1)).rejects.toThrow(/其他分頁/)
    expect((await projectRepo.getScene(rec.id)).name).toBe('第一次')
  })
  it('未知新版格式拒絕寫入', async () => {
    const { rec } = await setupScene()
    await expect(projectRepo.saveSceneDoc(rec.id, { ...rec.doc, schemaVersion: 99 }, 1)).rejects.toThrow(/較新/)
  })
})

describe('ZIP 往返（A10／A12／A15）', () => {
  it('專案備份匯出後，在全新資料庫匯入：圖層、變體、座標完整', async () => {
    const { project, rec } = await setupScene()
    const { blob } = await zipIO.exportProjectZip(project.id)
    useDb(createDb(`fresh-${dbIndex}`))
    const r = await zipIO.importBackupZip(blob)
    expect(r.sceneCount).toBe(1)
    expect(r.assetsAdded).toBe(1)
    const scenes = await projectRepo.listScenes(r.projects[0].id)
    const doc = scenes[0].doc
    expect(doc.objects[0]).toMatchObject({ x: 1088, y: 352, variant: 'SE', revision: 1 })
    expect(doc.layers.map((l) => l.name)).toEqual(rec.doc.layers.map((l) => l.name))
    const v = await assetRepo.getVersion(doc.objects[0].assetId, 1)
    expect(v.variants.SE.size).toEqual([256, 160])
    expect(await assetRepo.getBlobRecord(v.variants.SE.hash)).toBeTruthy()
  })
  it('匯入相同備份兩次：圖片去重、專案互不污染（新增副本）', async () => {
    const { project } = await setupScene()
    const { blob } = await zipIO.exportProjectZip(project.id)
    const r = await zipIO.importBackupZip(blob)
    expect(r.assetsReused).toBe(1)
    expect(r.projects[0].id).not.toBe(project.id)
    expect((await projectRepo.listProjects()).length).toBe(2)
    expect((await assetRepo.listAssets()).length).toBe(1)
  })
  it('損壞 ZIP、竄改內容與未知新版都被拒絕，原資料不變', async () => {
    const { project } = await setupScene()
    await expect(zipIO.importBackupZip(new Blob(['not a zip']))).rejects.toThrow(/損壞/)
    const JSZip = (await import('jszip')).default
    const { blob } = await zipIO.exportProjectZip(project.id)
    const zip = await JSZip.loadAsync(blob)
    const m = JSON.parse(await zip.file('manifest.json').async('string'))
    m.schemaVersion = 99
    zip.file('manifest.json', JSON.stringify(m))
    await expect(zipIO.importBackupZip(await zip.generateAsync({ type: 'blob' }))).rejects.toThrow(/較新/)
    const zip2 = await JSZip.loadAsync(blob)
    const scenePath = Object.keys(zip2.files).find((p) => /^scenes\/.+\.json$/.test(p))
    zip2.file(scenePath, '{"tampered":true}')
    await expect(zipIO.importBackupZip(await zip2.generateAsync({ type: 'blob' }))).rejects.toThrow(/不符/)
    const zip3 = new JSZip()
    zip3.file('assets/evil.js', 'alert(1)')
    zip3.file('manifest.json', '{}')
    await expect(zipIO.importBackupZip(await zip3.generateAsync({ type: 'blob' }))).rejects.toThrow(/安全檢查/)
    expect((await projectRepo.listProjects()).length).toBe(1)
  })
  it('遊戲包只含可見物件與實際引用的圖片', async () => {
    const { rec } = await setupScene()
    const doc = rec.doc
    doc.objects.push({ ...doc.objects[0], id: 'o-hidden', visible: false })
    const { blob, missing } = await zipIO.exportRuntimeZip([doc])
    expect(missing.length).toBe(0)
    const JSZip = (await import('jszip')).default
    const zip = await JSZip.loadAsync(blob)
    const scene = JSON.parse(await zip.file(`scenes/${doc.sceneId}.json`).async('string'))
    expect(scene.objects.length).toBe(1)
    expect(scene.view).toBeUndefined()
    expect(scene.assets[0].variants.SE.src).toMatch(/^assets\/.+\/1\/SE\.png$/)
    expect(zip.file(scene.assets[0].variants.SE.src)).toBeTruthy()
  })
  it('單獨開啟缺圖 JSON：可讀入並回報缺圖', async () => {
    const { rec, project } = await setupScene()
    const { blob } = await zipIO.exportSceneJson(rec.doc)
    const text = await blob.text()
    useDb(createDb(`empty-${dbIndex}`))
    const r = await zipIO.importSceneJson(text, project.id)
    expect(r.missing.length).toBe(1)
    await expect(zipIO.importSceneJson(JSON.stringify({ ...JSON.parse(text), schemaVersion: 5 }), 'p')).rejects.toThrow(/較新/)
  })
})
