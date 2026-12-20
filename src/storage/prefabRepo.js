import { db } from './db.js'
import { nowIso, deepClone, newId } from '../core/id.js'

export async function listPrefabs(kind = 'prefab') {
  return (await db.prefabs.where('kind').equals(kind).toArray()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function getPrefab(id) {
  return db.prefabs.get(id)
}

export async function savePrefab(prefab, thumbBlob = null) {
  if (thumbBlob) {
    prefab.thumbHash = `prefab:${prefab.id}:${prefab.version}`
    await db.thumbnails.put({ hash: prefab.thumbHash, blob: thumbBlob })
  }
  prefab.updatedAt = nowIso()
  await db.prefabs.put(deepClone(prefab))
  return prefab
}

// 修改模板建立新版本，不追溯覆寫既有副本
export async function savePrefabNewVersion(prefab, patch, thumbBlob = null) {
  const next = { ...deepClone(prefab), ...deepClone(patch), version: prefab.version + 1 }
  return savePrefab(next, thumbBlob)
}

export async function renamePrefab(id, name, category) {
  const p = await db.prefabs.get(id)
  p.name = name
  if (category) p.category = category
  return savePrefab(p)
}

export async function deletePrefab(id) {
  await db.prefabs.delete(id)
}

// 場景模板：背景、尺寸、網格、圖層與佈局
export async function saveSceneTemplate(doc, name) {
  const tpl = { id: newId('tpl'), kind: 'sceneTemplate', name, version: 1, doc: deepClone(doc), createdAt: nowIso(), updatedAt: nowIso() }
  await db.prefabs.put(tpl)
  return tpl
}

export async function getThumb(key) {
  return (await db.thumbnails.get(key))?.blob || null
}
