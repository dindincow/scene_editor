import { newId, deepClone } from './id.js'
import { defaultGrid } from './grid.js'

export const SCHEMA_VERSION = 1

// 預設圖層（由下而上）。編輯輔助不屬於場景資料，永不輸出
export function defaultLayers() {
  return [
    { id: newId('l'), name: '底圖', role: 'base', order: 0, sort: 'fixed', visible: true, locked: false },
    { id: newId('l'), name: '地面', role: 'ground', order: 10, sort: 'fixed', visible: true, locked: false },
    { id: newId('l'), name: '陰影', role: 'shadow', order: 20, sort: 'fixed', visible: true, locked: false },
    { id: newId('l'), name: '世界物件', role: 'world', order: 30, sort: 'footY', visible: true, locked: false },
    { id: newId('l'), name: '前景', role: 'foreground', order: 40, sort: 'fixed', visible: true, locked: false },
    { id: newId('l'), name: '光效', role: 'light', order: 50, sort: 'fixed', visible: true, locked: false }
  ]
}

export function createSceneDoc({ projectId, name = '新場景', size = [1920, 1080], gridType = 'iso', grid = null } = {}) {
  return {
    schemaVersion: SCHEMA_VERSION,
    projectId,
    sceneId: newId('s'),
    name,
    size: [...size],
    background: null,
    grid: grid ? deepClone(grid) : defaultGrid(gridType, size),
    view: { showGrid: true, snapMode: 'full' },
    layers: defaultLayers(),
    groups: [],
    objects: [],
    walkAreas: [],
    blockAreas: [],
    spawns: [],
    npcs: [],
    portals: [],
    interactions: []
  }
}

export function worldLayerId(doc) {
  return (doc.layers.find((l) => l.role === 'world') || doc.layers.find((l) => l.sort === 'footY') || doc.layers[doc.layers.length - 1])?.id
}

export function createObject({ assetId, revision, variant, layerId, x, y, name = '' }) {
  return {
    id: newId('o'),
    name,
    assetId,
    revision,
    variant,
    layerId,
    groupId: null,
    x,
    y,
    scale: [1, 1],
    rotation: 0,
    flipX: false,
    flipY: false,
    opacity: 1,
    order: 0,
    depthOffset: 0,
    visible: true,
    locked: false,
    enabled: true,
    collider: null
  }
}

// 場景副本：所有實體換新 ID。includeGameData=false 時不帶入 NPC 與事件
export function duplicateSceneDoc(doc, { projectId = doc.projectId, name, includeGameData = true } = {}) {
  const copy = deepClone(doc)
  copy.sceneId = newId('s')
  copy.projectId = projectId
  copy.name = name || `${doc.name} 副本`
  const layerMap = new Map()
  copy.layers = copy.layers.map((l) => {
    const id = newId('l')
    layerMap.set(l.id, id)
    return { ...l, id }
  })
  const groupMap = new Map()
  copy.groups = copy.groups.map((g) => {
    const id = newId('g')
    groupMap.set(g.id, id)
    return { ...g, id }
  })
  const objectMap = new Map()
  copy.objects = copy.objects.map((o) => {
    const id = newId('o')
    objectMap.set(o.id, id)
    return {
      ...o,
      id,
      layerId: layerMap.get(o.layerId) || o.layerId,
      groupId: o.groupId ? groupMap.get(o.groupId) || null : null
    }
  })
  const remapArea = (a) => ({ ...a, id: newId('z') })
  copy.walkAreas = (copy.walkAreas || []).map(remapArea)
  copy.blockAreas = (copy.blockAreas || []).map(remapArea)
  if (includeGameData) {
    const spawnMap = new Map()
    const npcMap = new Map()
    copy.spawns = (copy.spawns || []).map((s) => {
      const id = newId('sp')
      spawnMap.set(s.id, id)
      return { ...s, id }
    })
    copy.npcs = (copy.npcs || []).map((n) => {
      const id = newId('npc')
      npcMap.set(n.id, id)
      return { ...n, id }
    })
    // 指向本場景自己的傳送點改指副本；外部目的地維持原場景
    copy.portals = (copy.portals || []).map((p) => {
      const self = p.targetSceneId === doc.sceneId
      return { ...p, id: newId('pt'), targetSceneId: self ? copy.sceneId : p.targetSceneId, targetSpawnId: self ? spawnMap.get(p.targetSpawnId) || p.targetSpawnId : p.targetSpawnId }
    })
    copy.interactions = (copy.interactions || []).map((it) => ({
      ...it,
      id: newId('it'),
      ownerId: objectMap.get(it.ownerId) || npcMap.get(it.ownerId) || it.ownerId
    }))
  } else {
    copy.spawns = []
    copy.npcs = []
    copy.portals = []
    copy.interactions = []
  }
  return { doc: copy, objectMap }
}

// 收集場景中引用的素材版本
export function assetRefsOfDoc(doc) {
  const refs = []
  if (doc.background?.assetId) {
    refs.push({ assetId: doc.background.assetId, revision: doc.background.revision, where: 'background', id: null })
  }
  for (const o of doc.objects || []) refs.push({ assetId: o.assetId, revision: o.revision, where: 'object', id: o.id })
  for (const n of doc.npcs || []) if (n.assetId) refs.push({ assetId: n.assetId, revision: n.revision, where: 'npc', id: n.id })
  return refs
}
