import { colliderToWorld } from '../core/transform.js'
import { objectBlocks, DEFAULT_RADIUS } from '../core/gameplay.js'
import JSZip from 'jszip'
import { db } from '../storage/db.js'
import { newId, nowIso, deepClone } from '../core/id.js'
import { SCHEMA_VERSION, assetRefsOfDoc } from '../core/scene.js'
import { sha256Hex } from './hash.js'
import { extOf } from './imageProbe.js'
import { decodeBlob } from './imageTools.js'
import { validateScene, validateManifest } from './schema.js'
import { checkZipEntries, ZIP_LIMITS } from './zipSafety.js'
import { versionKey } from '../storage/assetRepo.js'

const enc = new TextEncoder()

class ZipWriter {
  constructor(kind, projectIds = []) {
    this.zip = new JSZip()
    this.kind = kind
    this.projectIds = projectIds
    this.files = []
  }
  async addJson(path, data) {
    const bytes = enc.encode(JSON.stringify(data, null, 2))
    await this.addBytes(path, bytes)
  }
  async addBytes(path, bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
    this.files.push({ path, size: u8.byteLength, sha256: await sha256Hex(u8) })
    this.zip.file(path, u8)
  }
  async finish(extra = {}) {
    const manifest = {
      kind: this.kind,
      schemaVersion: SCHEMA_VERSION,
      app: 'SceneStudio',
      createdAt: nowIso(),
      projectIds: this.projectIds,
      ...extra,
      files: this.files
    }
    this.zip.file('manifest.json', JSON.stringify(manifest, null, 2))
    return this.zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })
  }
}

function blobPath(hash, type) {
  return `assets/files/${hash}.${extOf(type)}`
}

// 公開用途匯出：移除本機路徑與私人備註
function publicAsset(a) {
  const c = deepClone(a)
  if (c.license) delete c.license.privateNote
  for (const v of Object.values(c.variants || {})) delete v.localPath
  return c
}

async function collectAssetData(assetIds, { includeAllVersions = false, revisionsNeeded = null } = {}) {
  const assets = (await db.assets.bulkGet([...assetIds])).filter(Boolean)
  const versions = []
  for (const a of assets) {
    const all = await db.assetVersions.where('assetId').equals(a.id).toArray()
    const wanted = includeAllVersions ? all : all.filter((v) => v.revision === a.revision || revisionsNeeded?.get(a.id)?.has(v.revision))
    versions.push(...wanted)
  }
  const hashes = new Set(versions.flatMap((v) => Object.values(v.variants).map((x) => x.hash)))
  return { assets, versions, hashes }
}

async function writeBlobs(writer, hashes) {
  const missing = []
  for (const h of hashes) {
    const rec = await db.blobs.get(h)
    if (!rec) {
      missing.push(h)
      continue
    }
    await writer.addBytes(blobPath(h, rec.type), new Uint8Array(await rec.blob.arrayBuffer()))
  }
  return missing
}

function refsFrom(docs, prefabs) {
  const ids = new Set()
  const revs = new Map()
  const add = (assetId, revision) => {
    ids.add(assetId)
    if (!revs.has(assetId)) revs.set(assetId, new Set())
    revs.get(assetId).add(revision)
  }
  for (const d of docs) for (const r of assetRefsOfDoc(d)) add(r.assetId, r.revision)
  for (const p of prefabs) for (const c of p.children || []) add(c.assetId, c.revision)
  return { ids, revs }
}

// ---------- 專案備份 ----------
export async function exportProjectZip(projectId) {
  const project = await db.projects.get(projectId)
  const scenes = (await db.scenes.where('projectId').equals(projectId).toArray()).filter((s) => !s.deletedAt)
  const prefabIds = new Set(scenes.flatMap((s) => s.doc.groups.map((g) => g.sourcePrefabId).filter(Boolean)))
  const prefabs = (await db.prefabs.bulkGet([...prefabIds])).filter(Boolean)
  const { ids, revs } = refsFrom(scenes.map((s) => s.doc), prefabs)
  const { assets, versions, hashes } = await collectAssetData(ids, { revisionsNeeded: revs })
  const writer = new ZipWriter('project', [projectId])
  await writer.addJson('metadata/projects.json', [project])
  await writer.addJson('metadata/assets.json', assets)
  await writer.addJson('metadata/assetVersions.json', versions)
  await writer.addJson('metadata/profiles.json', await db.profiles.toArray())
  await writer.addJson('metadata/settings.json', { customCategories: (await db.settings.get('customCategories'))?.value || [] })
  for (const s of scenes) await writer.addJson(`scenes/${s.id}.json`, s)
  for (const p of prefabs) await writer.addJson(`prefabs/${p.id}.json`, p)
  for (const p of prefabs) {
    const t = p.thumbHash && (await db.thumbnails.get(p.thumbHash))
    if (t) await writer.addBytes(`prefabs/thumbs/${p.id}.png`, new Uint8Array(await t.blob.arrayBuffer()))
  }
  const missing = await writeBlobs(writer, hashes)
  const blob = await writer.finish({ name: project.name, sceneCount: scenes.length })
  return { blob, missing, sceneCount: scenes.length, assetCount: assets.length }
}

// ---------- 工作區備份（不含快照與回收筒） ----------
export async function exportWorkspaceZip() {
  const projects = (await db.projects.toArray()).filter((p) => !p.deletedAt)
  const pids = new Set(projects.map((p) => p.id))
  const scenes = (await db.scenes.toArray()).filter((s) => !s.deletedAt && pids.has(s.projectId))
  const prefabs = await db.prefabs.toArray()
  const allAssetIds = new Set((await db.assets.toArray()).map((a) => a.id))
  const { assets, versions, hashes } = await collectAssetData(allAssetIds, { includeAllVersions: true })
  const writer = new ZipWriter('workspace', [...pids])
  await writer.addJson('metadata/projects.json', projects)
  await writer.addJson('metadata/assets.json', assets)
  await writer.addJson('metadata/assetVersions.json', versions)
  await writer.addJson('metadata/profiles.json', await db.profiles.toArray())
  await writer.addJson('metadata/settings.json', { customCategories: (await db.settings.get('customCategories'))?.value || [] })
  for (const s of scenes) await writer.addJson(`scenes/${s.id}.json`, s)
  for (const p of prefabs) {
    await writer.addJson(`prefabs/${p.id}.json`, p)
    const t = p.thumbHash && (await db.thumbnails.get(p.thumbHash))
    if (t) await writer.addBytes(`prefabs/thumbs/${p.id}.png`, new Uint8Array(await t.blob.arrayBuffer()))
  }
  const missing = await writeBlobs(writer, hashes)
  const blob = await writer.finish({ excluded: ['snapshots', 'trash'] })
  return { blob, missing, projectCount: projects.length, sceneCount: scenes.length, assetCount: assets.length }
}

// ---------- 遊戲用場景 JSON（只含可見佈局，不含編輯器資料） ----------
export function buildGameScene(doc, versionsMap, assetsMap) {
  const hiddenLayers = new Set(doc.layers.filter((l) => l.visible === false).map((l) => l.id))
  const objects = doc.objects
    .filter((o) => o.visible !== false && !hiddenLayers.has(o.layerId))
    .map((o) => {
      const c = deepClone(o)
      delete c.locked
      delete c.name
      return c
    })
  const layers = doc.layers.filter((l) => l.visible !== false).map(({ id, name, order, sort, role }) => ({ id, name, role, order, sort, visible: true, locked: false }))
  const bg = doc.background && doc.background.visible !== false ? deepClone(doc.background) : null
  if (bg) delete bg.locked
  const refs = [...objects.map((o) => ({ assetId: o.assetId, revision: o.revision, variant: o.variant })), ...(bg ? [bg] : []), ...(doc.npcs || []).filter((n) => n.assetId).map((n) => ({ assetId: n.assetId, revision: n.revision, variant: n.variant }))]
  const assetEntries = new Map()
  const files = []
  const missing = []
  for (const r of refs) {
    const key = versionKey(r.assetId, r.revision)
    const ver = versionsMap.get(key)
    const variant = ver?.variants?.[r.variant]
    if (!variant) {
      missing.push(r)
      continue
    }
    if (!assetEntries.has(key)) assetEntries.set(key, { id: r.assetId, revision: r.revision, name: assetsMap.get(r.assetId)?.name || r.assetId, variants: {} })
    const entry = assetEntries.get(key)
    if (!entry.variants[r.variant]) {
      const blobType = variant.type || 'image/png'
      const src = `assets/${r.assetId}/${r.revision}/${r.variant}.${extOf(blobType)}`
      entry.variants[r.variant] = { src, size: variant.size, anchor: variant.anchor, crop: variant.crop, baseScale: variant.baseScale || 1, collider: variant.collider || null }
      files.push({ src, hash: variant.hash })
    }
  }
  const out = {
    schemaVersion: doc.schemaVersion || SCHEMA_VERSION,
    projectId: doc.projectId,
    sceneId: doc.sceneId,
    name: doc.name,
    size: doc.size,
    background: bg,
    grid: deepClone(doc.grid),
    assets: [...assetEntries.values()],
    layers,
    groups: deepClone(doc.groups || []),
    objects,
    walkAreas: deepClone(doc.walkAreas || []),
    blockAreas: deepClone(doc.blockAreas || []),
    spawns: deepClone(doc.spawns || []),
    npcs: deepClone(doc.npcs || []),
    portals: deepClone(doc.portals || []),
    interactions: deepClone(doc.interactions || []),
    // 隱藏但碰撞仍啟用的物件：不輸出圖片，只保留世界座標碰撞多邊形（隱藏不等於停用）
    hiddenColliders: doc.objects
      .filter((o) => (o.visible === false || hiddenLayers.has(o.layerId)) && objectBlocks(o))
      .map((o) => ({ id: o.id, points: colliderToWorld(o, o.collider) })),
    game: deepClone(doc.game || { radius: DEFAULT_RADIUS })
  }
  return { scene: out, files, missing }
}

async function versionMapsFor(docs) {
  const refs = docs.flatMap(assetRefsOfDoc)
  const keys = [...new Set(refs.map((r) => versionKey(r.assetId, r.revision)))]
  const rows = await db.assetVersions.bulkGet(keys)
  const versionsMap = new Map()
  rows.forEach((r, i) => r && versionsMap.set(keys[i], r))
  // 補上 blob 型別，以決定副檔名
  for (const v of versionsMap.values()) {
    for (const variant of Object.values(v.variants)) {
      const b = await db.blobs.get(variant.hash)
      variant.type = b?.type || 'image/png'
    }
  }
  const assetIds = [...new Set(refs.map((r) => r.assetId))]
  const assetsMap = new Map((await db.assets.bulkGet(assetIds)).filter(Boolean).map((a) => [a.id, a]))
  return { versionsMap, assetsMap }
}

export async function exportSceneJson(doc) {
  const { versionsMap, assetsMap } = await versionMapsFor([doc])
  const { scene, missing } = buildGameScene(doc, versionsMap, assetsMap)
  return { blob: new Blob([JSON.stringify(scene, null, 2)], { type: 'application/json' }), missing }
}

// ---------- 遊戲 runtime 包 ----------
export async function exportRuntimeZip(docs) {
  const { versionsMap, assetsMap } = await versionMapsFor(docs)
  const writer = new ZipWriter('runtime', [...new Set(docs.map((d) => d.projectId))])
  const written = new Set()
  const allMissing = []
  const sceneList = []
  const credits = new Map()
  for (const d of docs) {
    const { scene, files, missing } = buildGameScene(d, versionsMap, assetsMap)
    allMissing.push(...missing)
    await writer.addJson(`scenes/${scene.sceneId}.json`, scene)
    sceneList.push({ id: scene.sceneId, name: scene.name, path: `scenes/${scene.sceneId}.json` })
    for (const f of files) {
      if (written.has(f.src)) continue
      written.add(f.src)
      const rec = await db.blobs.get(f.hash)
      if (rec) await writer.addBytes(f.src, new Uint8Array(await rec.blob.arrayBuffer()))
    }
    for (const a of scene.assets) {
      const meta = assetsMap.get(a.id)
      if (meta) credits.set(a.id, { id: a.id, name: meta.name, author: meta.license?.author || '', attribution: meta.license?.attribution || '', commercial: meta.license?.commercial || 'unknown' })
    }
  }
  await writer.addJson('metadata/credits.json', [...credits.values()])
  const blob = await writer.finish({ scenes: sceneList, complete: allMissing.length === 0 })
  return { blob, missing: allMissing }
}

// ---------- 匯入 ----------
export class ImportError extends Error {
  constructor(message, details = []) {
    super(message)
    this.name = 'ImportError'
    this.details = details
  }
}

export async function readZipSafely(fileOrBlob, limits = ZIP_LIMITS) {
  let zip
  try {
    zip = await JSZip.loadAsync(fileOrBlob)
  } catch {
    throw new ImportError('ZIP 檔案損壞或不是有效的 ZIP 格式，原有資料未變更')
  }
  const entries = []
  zip.forEach((path, file) => entries.push({ path, dir: file.dir, size: file._data?.uncompressedSize || 0, file }))
  const check = checkZipEntries(entries, limits)
  if (!check.ok) throw new ImportError('ZIP 內容未通過安全檢查，已中止匯入', check.errors)
  const files = new Map()
  let actual = 0
  for (const e of entries) {
    if (e.dir) continue
    const bytes = await e.file.async('uint8array')
    actual += bytes.byteLength
    if (actual > limits.maxTotalBytes) throw new ImportError('實際解壓量超過 512 MiB 上限，已中止，請分包匯入')
    files.set(e.path.replace(/\\/g, '/'), bytes)
  }
  return files
}

const dec = new TextDecoder()
function parseJson(files, path) {
  const bytes = files.get(path)
  if (!bytes) return null
  try {
    return JSON.parse(dec.decode(bytes))
  } catch {
    throw new ImportError(`${path} 不是有效的 JSON`)
  }
}

/**
 * 匯入專案或工作區備份：先暫存驗證，再於交易內一次提交；失敗回滾。
 * 衝突 ID 一致重映射，預設新增為副本。
 */
export async function importBackupZip(file, { onProgress = () => {} } = {}) {
  onProgress('讀取 ZIP')
  const files = await readZipSafely(file)
  const manifest = parseJson(files, 'manifest.json')
  if (!manifest) throw new ImportError('缺少 manifest.json，無法辨識備份內容')
  const mv = validateManifest(manifest)
  if (!mv.ok) throw new ImportError('manifest.json 格式錯誤', mv.errors)
  if (manifest.schemaVersion > SCHEMA_VERSION) throw new ImportError(`此備份使用較新的格式版本（${manifest.schemaVersion}），請先更新應用程式。原有資料未變更`)
  if (manifest.kind === 'runtime') throw new ImportError('這是遊戲 runtime 包，不是可重編的專案備份。請匯入 project.zip 或 workspace.zip')

  onProgress('驗證檔案摘要')
  const errors = []
  for (const f of manifest.files) {
    const bytes = files.get(f.path)
    if (!bytes) {
      errors.push(`${f.path}：manifest 列出但 ZIP 內不存在`)
      continue
    }
    if (bytes.byteLength !== f.size || (await sha256Hex(bytes)) !== f.sha256) errors.push(`${f.path}：內容摘要不符，檔案可能損壞`)
  }
  const listed = new Set(manifest.files.map((f) => f.path))
  for (const p of files.keys()) if (p !== 'manifest.json' && !listed.has(p)) errors.push(`${p}：未列在 manifest 中`)
  if (errors.length) throw new ImportError('備份檔內容與清單不符', errors)

  const projects = parseJson(files, 'metadata/projects.json') || []
  const assets = parseJson(files, 'metadata/assets.json') || []
  const versions = parseJson(files, 'metadata/assetVersions.json') || []
  const profiles = parseJson(files, 'metadata/profiles.json') || []
  const settings = parseJson(files, 'metadata/settings.json') || {}
  const scenes = [...files.keys()].filter((p) => /^scenes\/[^/]+\.json$/.test(p)).map((p) => parseJson(files, p))
  const prefabs = [...files.keys()].filter((p) => /^prefabs\/[^/]+\.json$/.test(p)).map((p) => parseJson(files, p))

  onProgress('驗證場景結構')
  for (const s of scenes) {
    if (!s?.doc) throw new ImportError('場景資料缺少 doc 欄位')
    if ((s.doc.schemaVersion || 1) > SCHEMA_VERSION) throw new ImportError(`場景「${s.name}」使用較新的格式版本，請先更新應用程式`)
    const v = validateScene(s.doc)
    if (!v.ok) throw new ImportError(`場景「${s.name}」格式錯誤`, v.errors)
  }

  onProgress('檢查圖片可解碼性')
  const blobFiles = [...files.keys()].filter((p) => p.startsWith('assets/files/'))
  const blobs = new Map()
  for (const p of blobFiles) {
    const bytes = files.get(p)
    const hash = await sha256Hex(bytes)
    const expected = p.split('/').pop().split('.')[0]
    if (hash !== expected) throw new ImportError(`${p}：圖片摘要與檔名不符`)
    const ext = p.split('.').pop()
    const type = ext === 'jpg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png'
    const blob = new Blob([bytes], { type })
    try {
      const bmp = await decodeBlob(blob)
      blobs.set(hash, { hash, blob, type, width: bmp.width, height: bmp.height, size: bytes.byteLength })
      bmp.close?.()
    } catch {
      throw new ImportError(`${p}：圖片無法解碼`)
    }
  }

  // 引用檢查：版本記錄的圖片是否存在（ZIP 或本機）
  const warnings = []
  for (const v of versions) {
    for (const [dir, variant] of Object.entries(v.variants || {})) {
      if (!blobs.has(variant.hash) && !(await db.blobs.get(variant.hash))) warnings.push(`素材 ${v.assetId} 第 ${v.revision} 版 ${dir} 方向缺少圖檔`)
    }
  }

  onProgress('建立 ID 對應')
  const assetMap = new Map()
  const existingAssets = new Map((await db.assets.bulkGet(assets.map((a) => a.id))).filter(Boolean).map((a) => [a.id, a]))
  const versionsByAsset = new Map()
  for (const v of versions) {
    if (!versionsByAsset.has(v.assetId)) versionsByAsset.set(v.assetId, [])
    versionsByAsset.get(v.assetId).push(v)
  }
  const assetsToPut = []
  const versionsToPut = []
  let reused = 0
  for (const a of assets) {
    const local = existingAssets.get(a.id)
    const incomingVersions = versionsByAsset.get(a.id) || []
    if (local) {
      const localVersions = await db.assetVersions.where('assetId').equals(a.id).toArray()
      const same = incomingVersions.every((iv) => {
        const lv = localVersions.find((x) => x.revision === iv.revision)
        return lv && JSON.stringify(Object.values(lv.variants).map((x) => x.hash).sort()) === JSON.stringify(Object.values(iv.variants).map((x) => x.hash).sort())
      })
      if (same) {
        assetMap.set(a.id, a.id)
        reused++
        continue
      }
      const nid = newId('a')
      assetMap.set(a.id, nid)
      assetsToPut.push({ ...a, id: nid })
      for (const iv of incomingVersions) versionsToPut.push({ ...iv, id: versionKey(nid, iv.revision), assetId: nid })
    } else {
      assetMap.set(a.id, a.id)
      assetsToPut.push(a)
      versionsToPut.push(...incomingVersions)
    }
  }
  const mapAsset = (id) => assetMap.get(id) || id

  const projectMap = new Map()
  const projectsToPut = []
  for (const p of projects) {
    const exists = await db.projects.get(p.id)
    const nid = exists ? newId('p') : p.id
    projectMap.set(p.id, nid)
    projectsToPut.push({ ...p, id: nid, name: exists ? `${p.name}（匯入）` : p.name, deletedAt: null, openedAt: nowIso() })
  }
  const prefabMap = new Map()
  const prefabsToPut = []
  for (const p of prefabs) {
    const exists = await db.prefabs.get(p.id)
    const nid = exists ? newId(p.kind === 'sceneTemplate' ? 'tpl' : 'pf') : p.id
    prefabMap.set(p.id, nid)
    const copy = deepClone(p)
    copy.id = nid
    if (copy.children) for (const c of copy.children) c.assetId = mapAsset(c.assetId)
    if (copy.doc) remapDocAssets(copy.doc, mapAsset)
    const thumb = files.get(`prefabs/thumbs/${p.id}.png`)
    if (thumb) copy.thumbHash = `prefab:${nid}:${copy.version}`
    prefabsToPut.push({ rec: copy, thumb })
  }
  const scenesToPut = []
  for (const s of scenes) {
    const exists = await db.scenes.get(s.id)
    const nid = exists ? newId('s') : s.id
    const rec = deepClone(s)
    rec.id = nid
    rec.projectId = projectMap.get(s.projectId) || s.projectId
    rec.doc.sceneId = nid
    rec.doc.projectId = rec.projectId
    rec.deletedAt = null
    rec.revision = 1
    remapDocAssets(rec.doc, mapAsset)
    for (const g of rec.doc.groups || []) if (g.sourcePrefabId) g.sourcePrefabId = prefabMap.get(g.sourcePrefabId) || g.sourcePrefabId
    scenesToPut.push(rec)
  }
  // 場景間的傳送點目標一起重映射（不跨專案產生依賴）
  const sceneIdMap = new Map(scenes.map((s, i) => [s.id, scenesToPut[i].id]))
  for (const s of scenesToPut) for (const p of s.doc.portals || []) if (sceneIdMap.has(p.targetSceneId)) p.targetSceneId = sceneIdMap.get(p.targetSceneId)

  onProgress('寫入資料庫')
  await db.transaction('rw', [db.projects, db.scenes, db.assets, db.assetVersions, db.blobs, db.thumbnails, db.prefabs, db.profiles, db.settings], async () => {
    for (const b of blobs.values()) if (!(await db.blobs.get(b.hash))) await db.blobs.put(b)
    await db.assets.bulkPut(assetsToPut)
    await db.assetVersions.bulkPut(versionsToPut)
    await db.projects.bulkPut(projectsToPut)
    await db.scenes.bulkPut(scenesToPut)
    for (const { rec, thumb } of prefabsToPut) {
      await db.prefabs.put(rec)
      if (thumb) await db.thumbnails.put({ hash: rec.thumbHash, blob: new Blob([thumb], { type: 'image/png' }) })
    }
    for (const p of profiles) if (!(await db.profiles.get(p.id))) await db.profiles.put(p)
    if (settings.customCategories?.length) {
      const cur = (await db.settings.get('customCategories'))?.value || []
      await db.settings.put({ key: 'customCategories', value: [...new Set([...cur, ...settings.customCategories])] })
    }
  })
  return {
    kind: manifest.kind,
    projects: projectsToPut,
    sceneCount: scenesToPut.length,
    assetsAdded: assetsToPut.length,
    assetsReused: reused,
    prefabCount: prefabsToPut.length,
    warnings
  }
}

function remapDocAssets(doc, mapAsset) {
  if (doc.background?.assetId) doc.background.assetId = mapAsset(doc.background.assetId)
  for (const o of doc.objects || []) o.assetId = mapAsset(o.assetId)
  for (const n of doc.npcs || []) if (n.assetId) n.assetId = mapAsset(n.assetId)
}

// 單獨開啟 scene.json：缺圖以佔位圖顯示，可再重新連結
export async function importSceneJson(text, projectId) {
  let doc
  try {
    doc = JSON.parse(text)
  } catch {
    throw new ImportError('不是有效的 JSON 檔案')
  }
  if ((doc.schemaVersion || 1) > SCHEMA_VERSION) throw new ImportError(`此場景使用較新的格式版本（${doc.schemaVersion}），請更新應用程式`)
  const v = validateScene(doc)
  if (!v.ok) throw new ImportError('場景 JSON 格式錯誤', v.errors)
  const copy = deepClone(doc)
  delete copy.assets
  copy.sceneId = newId('s')
  copy.projectId = projectId
  copy.view = copy.view || { showGrid: true, snapMode: 'full' }
  copy.groups = copy.groups || []
  const missing = []
  for (const r of assetRefsOfDoc(copy)) {
    if (!(await db.assetVersions.get(versionKey(r.assetId, r.revision)))) missing.push(r)
  }
  return { doc: copy, missing }
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export function safeFileName(name) {
  return String(name || 'export').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80)
}
