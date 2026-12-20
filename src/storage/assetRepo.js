import { db } from './db.js'
import { newId, nowIso, deepClone } from '../core/id.js'
import { defaultLicense } from '../core/categories.js'
import { assetRefsOfDoc } from '../core/scene.js'
import { sha256Hex } from '../io/hash.js'
import { probeImage, validateProbe, mimeOf, parseDirectionName, IMPORT_LIMITS } from '../io/imageProbe.js'
import { decodeBlob, makeThumbnail, alphaBounds } from '../io/imageTools.js'

// 預設方向優先順序：正面視角優先
const DEFAULT_PRIORITY = ['default', 'front', 'SE', 'SW', 'right', 'left', 'NE', 'NW', 'back']
export function preferredDefault(keys) {
  return DEFAULT_PRIORITY.find((d) => keys.includes(d)) || keys[0]
}

export function versionKey(assetId, revision) {
  return `${assetId}@${revision}`
}

export async function listAssets() {
  return db.assets.toArray()
}

export async function getAsset(id) {
  return db.assets.get(id)
}

export async function getVersion(assetId, revision) {
  return db.assetVersions.get(versionKey(assetId, revision))
}

export async function getBlobRecord(hash) {
  return db.blobs.get(hash)
}

export async function getThumbBlob(hash) {
  const t = await db.thumbnails.get(hash)
  if (t) return t.blob
  const b = await db.blobs.get(hash)
  return b?.blob || null
}

export async function saveAsset(asset) {
  asset.updatedAt = nowIso()
  await db.assets.put(deepClone(asset))
  return asset
}

export async function bumpUsage(assetId) {
  const a = await db.assets.get(assetId)
  if (!a) return
  a.usageCount = (a.usageCount || 0) + 1
  a.lastUsedAt = nowIso()
  await db.assets.put(a)
}

export function createAssetRecord({ name, originalName, baseKey, category, style, setName, tags = [] }) {
  const now = nowIso()
  return {
    id: newId('a'),
    name,
    originalName,
    baseKey: baseKey || name,
    category: category || '未分類',
    tags: [...tags],
    aliases: [],
    style: style || '',
    setName: setName || '',
    projection: '',
    light: '',
    shadowMode: '',
    footprint: [1, 1],
    favorite: false,
    usageCount: 0,
    lastUsedAt: null,
    revision: 1,
    variants: {},
    defaultVariant: 'default',
    needsCalibration: true,
    archived: false,
    license: defaultLicense(),
    createdAt: now,
    updatedAt: now
  }
}

// 處理單一檔案：檢查、摘要、解碼、縮圖。不寫入資料庫
export async function processFile(file, { autoTrim = true } = {}) {
  if (file.size > IMPORT_LIMITS.maxBytes) throw new Error(`檔案超過 25 MiB 上限`)
  const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer())
  const info = probeImage(head)
  const problem = validateProbe(info, file.size)
  if (problem) throw new Error(problem)
  const buffer = await file.arrayBuffer()
  const hash = await sha256Hex(buffer)
  const type = mimeOf(info.format)
  const blob = new Blob([buffer], { type })
  let bitmap
  try {
    bitmap = await decodeBlob(blob)
  } catch {
    throw new Error('圖片解碼失敗，檔案可能已損壞')
  }
  const width = bitmap.width
  const height = bitmap.height
  const crop = autoTrim && info.format !== 'jpeg' ? alphaBounds(bitmap) : [0, 0, width, height]
  const thumb = await makeThumbnail(bitmap, crop)
  bitmap.close?.()
  return { hash, blob, type, width, height, crop, thumb, format: info.format }
}

async function storeBlob(p) {
  const exists = await db.blobs.get(p.hash)
  if (!exists) {
    await db.blobs.put({ hash: p.hash, blob: p.blob, type: p.type, width: p.width, height: p.height, size: p.blob.size })
    await db.thumbnails.put({ hash: p.hash, blob: p.thumb })
  }
}

export function makeVariant(p, originalName, baseScale = 1) {
  return {
    hash: p.hash,
    size: [p.width, p.height],
    crop: [...p.crop],
    anchor: [0.5, 1],
    baseScale: Number.isFinite(baseScale) && baseScale > 0 ? baseScale : 1,
    collider: null,
    originalName
  }
}

async function findAssetsByHash(hash) {
  const all = await db.assets.toArray()
  return all.filter((a) => Object.values(a.variants || {}).some((v) => v.hash === hash))
}

async function writeVersion(asset) {
  await db.assetVersions.put({
    id: versionKey(asset.id, asset.revision),
    assetId: asset.id,
    revision: asset.revision,
    variants: deepClone(asset.variants),
    createdAt: nowIso()
  })
}

/**
 * 批次匯入。最多 3 檔並行處理；寫入依序提交。
 * 回傳每檔結果：added / variant / duplicate / skipped / error / cancelled
 */
export async function importFiles(files, options = {}, onProgress = () => {}, signal = null) {
  const { category = '未分類', style = '', setName = '', tags = [], autoTrim = true, mergeDirections = true, baseScale = 1 } = options
  const list = [...files]
  const results = list.map((f) => ({ name: f.name, status: 'pending', message: '等待中' }))
  const batchByBase = new Map()
  let cursor = 0

  const commit = async (idx, processed) => {
    const file = list[idx]
    const r = results[idx]
    const dupes = await findAssetsByHash(processed.hash)
    const { base, direction } = mergeDirections ? parseDirectionName(file.name) : { base: file.name.replace(/\.[^.]+$/, ''), direction: 'default' }
    if (dupes.length) {
      const target = dupes[0]
      const alias = file.name.replace(/\.[^.]+$/, '')
      if (alias !== target.name && !target.aliases.includes(alias)) {
        target.aliases.push(alias)
        await saveAsset(target)
        Object.assign(r, { status: 'duplicate', message: `同圖異名：已沿用「${target.name}」並加入別名`, assetId: target.id })
      } else {
        Object.assign(r, { status: 'duplicate', message: `重複圖片：已存在於「${target.name}」`, assetId: target.id })
      }
      return
    }
    await storeBlob(processed)
    // 方向合併：同批次或既有同 baseKey 素材缺此方向時加入
    if (mergeDirections && direction !== 'default') {
      let target = batchByBase.get(base)
      if (!target) {
        const existing = await db.assets.where('baseKey').equals(base).toArray()
        // 只合併進「方向素材」；有 default 的是獨立單張圖，不混入，結果與檔案處理順序無關
        target = existing.find((a) => !a.archived && !a.variants[direction] && !a.variants.default) || null
      } else {
        target = await db.assets.get(target)
        if (target?.variants[direction]) target = null
      }
      if (target) {
        target.variants[direction] = makeVariant(processed, file.name, baseScale)
        target.defaultVariant = preferredDefault(Object.keys(target.variants))
        await saveAsset(target)
        await writeVersion(target)
        batchByBase.set(base, target.id)
        Object.assign(r, { status: 'variant', message: `已加入「${target.name}」的${direction}方向`, assetId: target.id })
        return
      }
    }
    const sameName = await db.assets.where('name').equals(base).count()
    const asset = createAssetRecord({ name: base, originalName: file.name, baseKey: base, category, style, setName, tags })
    asset.variants[direction] = makeVariant(processed, file.name, baseScale)
    asset.defaultVariant = direction
    await saveAsset(asset)
    await writeVersion(asset)
    if (direction !== 'default') batchByBase.set(base, asset.id)
    Object.assign(r, {
      status: 'added',
      message: sameName ? '同名不同圖：已另建新素材，不覆蓋既有素材' : '已新增',
      assetId: asset.id
    })
  }

  // 3 個 worker 並行解碼；寫入依「檔案原始順序」串行提交，統計與去重結果與處理快慢無關
  const slots = list.map(() => {
    let resolve
    const promise = new Promise((r) => (resolve = r))
    return { promise, resolve }
  })
  const worker = async () => {
    while (cursor < list.length) {
      const idx = cursor++
      const r = results[idx]
      if (signal?.aborted) {
        Object.assign(r, { status: 'cancelled', message: '已取消' })
        slots[idx].resolve(null)
        onProgress(results)
        continue
      }
      r.status = 'processing'
      r.message = '處理中'
      onProgress(results)
      try {
        slots[idx].resolve(await processFile(list[idx], { autoTrim }))
      } catch (err) {
        const skipped = /不支援|SVG|GIF|動畫/.test(err.message)
        Object.assign(r, { status: skipped ? 'skipped' : 'error', message: err.message })
        slots[idx].resolve(null)
      }
      onProgress(results)
    }
  }
  const committer = async () => {
    for (let idx = 0; idx < list.length; idx++) {
      const processed = await slots[idx].promise
      if (!processed) continue
      const r = results[idx]
      try {
        await commit(idx, processed)
      } catch (err) {
        Object.assign(r, { status: 'error', message: `寫入失敗：${err.message}` })
        if (err?.name === 'QuotaExceededError') r.message = '儲存空間不足，請先備份並清理'
      }
      onProgress(results)
    }
  }
  await Promise.all([worker(), worker(), worker(), committer()])
  return results
}

// 為既有素材補一個方向圖（不改變已存在的方向，不建立新版本）
export async function addVariantFromFile(assetId, direction, file, options = {}) {
  const asset = await db.assets.get(assetId)
  if (!asset) throw new Error('找不到素材')
  const processed = await processFile(file, options)
  await storeBlob(processed)
  if (asset.variants[direction]) {
    return replaceVariantImage(assetId, direction, file, options, processed)
  }
  asset.variants[direction] = makeVariant(processed, file.name)
  await saveAsset(asset)
  await writeVersion(asset)
  return asset
}

// 替換原圖：建立新版本，既有場景固定使用舊版本
export async function replaceVariantImage(assetId, direction, file, options = {}, preprocessed = null) {
  const asset = await db.assets.get(assetId)
  if (!asset) throw new Error('找不到素材')
  const processed = preprocessed || (await processFile(file, options))
  await storeBlob(processed)
  const old = asset.variants[direction]
  const variant = makeVariant(processed, file.name)
  if (old) variant.anchor = [...old.anchor]
  asset.revision += 1
  asset.variants = { ...deepClone(asset.variants), [direction]: variant }
  await saveAsset(asset)
  await writeVersion(asset)
  return asset
}

// 修改錨點／裁切／基準比例：目前版本若已被引用則建立新版本，避免改變既有場景外觀
export async function updateVariantGeometry(assetId, direction, patch) {
  const asset = await db.assets.get(assetId)
  if (!asset?.variants[direction]) throw new Error('找不到方向圖')
  const refs = await findReferences(assetId, { revision: asset.revision })
  const next = { ...asset.variants[direction], ...deepClone(patch) }
  asset.variants = { ...deepClone(asset.variants), [direction]: next }
  let newRevision = false
  if (refs.length) {
    asset.revision += 1
    newRevision = true
  }
  await saveAsset(asset)
  await writeVersion(asset)
  return { asset, newRevision }
}

export async function removeVariant(assetId, direction) {
  const asset = await db.assets.get(assetId)
  if (!asset?.variants[direction]) return asset
  if (Object.keys(asset.variants).length <= 1) throw new Error('素材至少需要保留一個方向圖')
  const refs = await findReferences(assetId, { revision: asset.revision })
  const variants = deepClone(asset.variants)
  delete variants[direction]
  asset.variants = variants
  if (refs.length) asset.revision += 1
  if (asset.defaultVariant === direction) asset.defaultVariant = Object.keys(variants)[0]
  await saveAsset(asset)
  await writeVersion(asset)
  return asset
}

// 引用統計：場景（含回收筒）、背景、預製、快照、目前開啟的復原歷史
export async function findReferences(assetId, { revision = null, extraHistory = [] } = {}) {
  const refs = []
  const match = (r) => r.assetId === assetId && (revision === null || r.revision === revision)
  const scenes = await db.scenes.toArray()
  const projects = new Map((await db.projects.toArray()).map((p) => [p.id, p]))
  for (const s of scenes) {
    const hits = assetRefsOfDoc(s.doc).filter(match)
    if (hits.length) {
      refs.push({
        kind: s.deletedAt ? 'trashScene' : 'scene',
        id: s.id,
        label: `${projects.get(s.projectId)?.name || '未知專案'} / ${s.name}${s.deletedAt ? '（回收筒）' : ''}`,
        count: hits.length,
        background: hits.some((h) => h.where === 'background'),
        revisions: [...new Set(hits.map((h) => h.revision))]
      })
    }
  }
  for (const p of await db.prefabs.toArray()) {
    const hits = (p.children || []).filter(match)
    if (hits.length) refs.push({ kind: 'prefab', id: p.id, label: `預製物件 / ${p.name}`, count: hits.length })
  }
  for (const snap of await db.snapshots.toArray()) {
    const hits = assetRefsOfDoc(snap.doc).filter(match)
    if (hits.length) refs.push({ kind: 'snapshot', id: snap.id, label: `快照 / ${snap.sceneName} ${new Date(snap.createdAt).toLocaleString('zh-TW')}`, count: hits.length })
  }
  for (const h of extraHistory) {
    if (h.includes(`"assetId":"${assetId}"`)) {
      refs.push({ kind: 'history', id: null, label: '目前編輯器的復原歷史', count: 1 })
      break
    }
  }
  return refs
}

// 刪除素材：仍被引用時阻擋，回傳引用清單
export async function deleteAsset(assetId, { extraHistory = [] } = {}) {
  const refs = await findReferences(assetId, { extraHistory })
  if (refs.length) return { ok: false, refs }
  const versions = await db.assetVersions.where('assetId').equals(assetId).toArray()
  const hashes = new Set(versions.flatMap((v) => Object.values(v.variants).map((x) => x.hash)))
  await db.transaction('rw', db.assets, db.assetVersions, db.blobs, db.thumbnails, async () => {
    await db.assets.delete(assetId)
    await db.assetVersions.where('assetId').equals(assetId).delete()
    const remaining = await db.assetVersions.toArray()
    const used = new Set(remaining.flatMap((v) => Object.values(v.variants).map((x) => x.hash)))
    for (const h of hashes) {
      if (!used.has(h)) {
        await db.blobs.delete(h)
        await db.thumbnails.delete(h)
      }
    }
  })
  return { ok: true }
}

export async function setArchived(assetId, archived) {
  const a = await db.assets.get(assetId)
  if (!a) return
  a.archived = archived
  await saveAsset(a)
}

// 清除縮圖快取（不刪原圖），之後需要時會從原圖重建
export async function clearThumbnails() {
  await db.thumbnails.clear()
}

export async function rebuildThumbnail(hash) {
  const rec = await db.blobs.get(hash)
  if (!rec) return null
  const bmp = await decodeBlob(rec.blob)
  const thumb = await makeThumbnail(bmp)
  bmp.close?.()
  await db.thumbnails.put({ hash, blob: thumb })
  return thumb
}
