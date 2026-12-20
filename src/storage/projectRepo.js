import { db } from './db.js'
import { newId, nowIso, deepClone } from '../core/id.js'
import { createSceneDoc, duplicateSceneDoc, SCHEMA_VERSION } from '../core/scene.js'

export class ConflictError extends Error {
  constructor(message = '場景已在其他分頁或視窗被修改，為避免覆蓋已停止儲存') {
    super(message)
    this.name = 'ConflictError'
  }
}

export async function listProjects({ includeDeleted = false } = {}) {
  const all = await db.projects.toArray()
  return all.filter((p) => includeDeleted || !p.deletedAt).sort((a, b) => (b.openedAt || b.updatedAt).localeCompare(a.openedAt || a.updatedAt))
}

export async function createProject({ name = '新專案', profileId = null, isDemo = false } = {}) {
  const now = nowIso()
  const project = { id: newId('p'), name, profileId, archived: false, deletedAt: null, isDemo, createdAt: now, updatedAt: now, openedAt: now }
  await db.projects.put(project)
  return project
}

export async function updateProject(id, patch) {
  const p = await db.projects.get(id)
  if (!p) throw new Error('找不到專案')
  Object.assign(p, patch, { updatedAt: nowIso() })
  await db.projects.put(p)
  return p
}

export async function touchProject(id) {
  const p = await db.projects.get(id)
  if (p) {
    p.openedAt = nowIso()
    await db.projects.put(p)
  }
}

export async function listScenes(projectId, { includeDeleted = false } = {}) {
  const all = await db.scenes.where('projectId').equals(projectId).toArray()
  return all.filter((s) => includeDeleted || !s.deletedAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function getScene(id) {
  return db.scenes.get(id)
}

export function sceneRecordFromDoc(doc) {
  const now = nowIso()
  return { id: doc.sceneId, projectId: doc.projectId, name: doc.name, revision: 1, createdAt: now, updatedAt: now, deletedAt: null, thumbKey: null, doc }
}

export async function createScene(projectId, options = {}) {
  const doc = options.doc ? deepClone(options.doc) : createSceneDoc({ projectId, ...options })
  doc.projectId = projectId
  const rec = sceneRecordFromDoc(doc)
  await db.scenes.put(rec)
  await updateProject(projectId, {})
  return rec
}

// 依 revision 檢查後寫入，衝突時拒絕（不靜默覆蓋）
export async function saveSceneDoc(sceneId, doc, baseRevision) {
  return db.transaction('rw', db.scenes, async () => {
    const current = await db.scenes.get(sceneId)
    if (!current) throw new Error('場景已不存在')
    if (current.revision !== baseRevision) throw new ConflictError()
    if ((doc.schemaVersion || 1) > SCHEMA_VERSION) throw new Error('場景格式版本較新，請更新應用程式後再編輯')
    current.doc = deepClone(doc)
    current.name = doc.name
    current.revision = baseRevision + 1
    current.updatedAt = nowIso()
    await db.scenes.put(current)
    return current.revision
  })
}

export async function renameScene(sceneId, name) {
  const s = await db.scenes.get(sceneId)
  s.name = name
  s.doc.name = name
  s.revision += 1
  s.updatedAt = nowIso()
  await db.scenes.put(s)
  return s
}

export async function duplicateScene(sceneId, { projectId, name, includeGameData = true } = {}) {
  const s = await db.scenes.get(sceneId)
  if (!s) throw new Error('找不到場景')
  const { doc } = duplicateSceneDoc(s.doc, { projectId: projectId || s.projectId, name: name || `${s.name} 副本`, includeGameData })
  const rec = sceneRecordFromDoc(doc)
  rec.thumbKey = null
  await db.scenes.put(rec)
  // 外部目的地仍指向原場景：回傳檢查清單
  const externalPortals = (doc.portals || []).filter((p) => p.targetSceneId && p.targetSceneId !== sceneId)
  return { record: rec, externalPortals }
}

// 回收筒：列出將失效的入口
export async function sceneDeletionImpact(sceneId) {
  const s = await db.scenes.get(sceneId)
  const siblings = await db.scenes.where('projectId').equals(s.projectId).toArray()
  const portals = []
  for (const other of siblings) {
    if (other.id === sceneId || other.deletedAt) continue
    for (const p of other.doc.portals || []) if (p.targetSceneId === sceneId) portals.push(`${other.name} 的傳送點 ${p.id}`)
  }
  return { portals }
}

export async function trashScene(sceneId) {
  const s = await db.scenes.get(sceneId)
  s.deletedAt = nowIso()
  await db.scenes.put(s)
}

export async function restoreScene(sceneId) {
  const s = await db.scenes.get(sceneId)
  s.deletedAt = null
  await db.scenes.put(s)
}

export async function purgeScene(sceneId) {
  await db.transaction('rw', db.scenes, db.snapshots, db.thumbnails, async () => {
    await db.scenes.delete(sceneId)
    await db.snapshots.where('sceneId').equals(sceneId).delete()
    await db.thumbnails.delete(`scene:${sceneId}`)
  })
}

export async function duplicateProject(projectId, name) {
  const src = await db.projects.get(projectId)
  const copy = await createProject({ name: name || `${src.name} 副本`, profileId: src.profileId })
  for (const s of await listScenes(projectId)) await duplicateScene(s.id, { projectId: copy.id, name: s.name })
  return copy
}

export async function trashProject(projectId) {
  await updateProject(projectId, { deletedAt: nowIso() })
}

export async function restoreProject(projectId) {
  await updateProject(projectId, { deletedAt: null })
}

export async function purgeProject(projectId) {
  for (const s of await listScenes(projectId, { includeDeleted: true })) await purgeScene(s.id)
  await db.projects.delete(projectId)
}

export async function setSceneThumbnail(sceneId, blob) {
  await db.thumbnails.put({ hash: `scene:${sceneId}`, blob })
  const s = await db.scenes.get(sceneId)
  if (s) {
    s.thumbKey = `scene:${sceneId}`
    await db.scenes.put(s)
  }
}

export async function getSceneThumbnail(sceneId) {
  return (await db.thumbnails.get(`scene:${sceneId}`))?.blob || null
}
