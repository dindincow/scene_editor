import { db } from './db.js'
import { newId, nowIso, deepClone } from '../core/id.js'

export const SNAPSHOT_KEEP = 10

export async function createSnapshot(sceneRecordOrDoc, { reason = '自動', thumb = null, projectId } = {}) {
  const doc = sceneRecordOrDoc.doc || sceneRecordOrDoc
  const snap = {
    id: newId('snap'),
    sceneId: doc.sceneId,
    projectId: projectId || doc.projectId,
    sceneName: doc.name,
    reason,
    createdAt: nowIso(),
    doc: deepClone(doc),
    thumb
  }
  await db.snapshots.put(snap)
  const all = (await db.snapshots.where('sceneId').equals(doc.sceneId).toArray()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  for (const old of all.slice(SNAPSHOT_KEEP)) await db.snapshots.delete(old.id)
  return snap
}

export async function listSnapshots(sceneId) {
  return (await db.snapshots.where('sceneId').equals(sceneId).toArray()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function snapshotAllScenes(projectIds, reason) {
  const scenes = await db.scenes.toArray()
  for (const s of scenes) if (!s.deletedAt && (!projectIds || projectIds.includes(s.projectId))) await createSnapshot(s, { reason })
}
