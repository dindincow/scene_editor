import Dexie from 'dexie'

// IndexedDB：圖片以 Blob 存放，不寫 Base64 到 localStorage
export const DB_NAME = 'scene-studio'
export const DB_SCHEMA_VERSION = 1

export function createDb(name = DB_NAME) {
  const db = new Dexie(name)
  db.version(DB_SCHEMA_VERSION).stores({
    projects: 'id, updatedAt, archived, deletedAt',
    scenes: 'id, projectId, updatedAt, deletedAt',
    assets: 'id, name, baseKey, category, favorite, updatedAt, archived, *tags',
    assetVersions: 'id, assetId',
    blobs: 'hash',
    thumbnails: 'hash',
    prefabs: 'id, kind, updatedAt',
    profiles: 'id',
    snapshots: 'id, sceneId, createdAt',
    settings: 'key'
  })
  return db
}

export let db = createDb()

// 測試用：替換資料庫實例
export function useDb(instance) {
  db = instance
}

export const STORE_NAMES = ['projects', 'scenes', 'assets', 'assetVersions', 'blobs', 'thumbnails', 'prefabs', 'profiles', 'snapshots', 'settings']

export async function getSetting(key, fallback = null) {
  const row = await db.settings.get(key)
  return row ? row.value : fallback
}

export async function setSetting(key, value) {
  await db.settings.put({ key, value })
}

export function isQuotaError(err) {
  const name = err?.name || err?.inner?.name || ''
  return name === 'QuotaExceededError' || /quota/i.test(String(err?.message || ''))
}

export async function storageEstimate() {
  if (!navigator?.storage?.estimate) return null
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate()
    return { usage, quota }
  } catch {
    return null
  }
}
