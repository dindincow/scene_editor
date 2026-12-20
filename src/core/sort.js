// 排序：footY 層以 世界腳底 Y + depthOffset、order、id；固定層以 order、id
export function compareFootY(a, b) {
  const ka = (a.y || 0) + (a.depthOffset || 0)
  const kb = (b.y || 0) + (b.depthOffset || 0)
  if (ka !== kb) return ka - kb
  if ((a.order || 0) !== (b.order || 0)) return (a.order || 0) - (b.order || 0)
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

export function compareFixed(a, b) {
  if ((a.order || 0) !== (b.order || 0)) return (a.order || 0) - (b.order || 0)
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

export function sortedLayers(layers) {
  return [...(layers || [])].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
}

// 回傳依繪製順序（先畫在前）的物件陣列，及每層的分組
// includeNpcs：NPC 以腳底座標加入動態深度層，與櫃檯、桌椅共用排序
export function npcAsObject(n) {
  return { id: n.id, isNpc: true, name: n.name, assetId: n.assetId, revision: n.revision, variant: n.variant, x: n.x, y: n.y, scale: n.scale || [1, 1], rotation: 0, flipX: false, flipY: false, opacity: 1, order: 0, depthOffset: 0, visible: true, locked: false }
}

export function drawOrder(doc, { includeNpcs = false } = {}) {
  const byLayer = new Map()
  for (const layer of doc.layers || []) byLayer.set(layer.id, [])
  const fallback = sortedLayers(doc.layers)[0]?.id
  for (const obj of doc.objects || []) {
    const key = byLayer.has(obj.layerId) ? obj.layerId : fallback
    if (key) byLayer.get(key).push(obj)
  }
  if (includeNpcs && doc.npcs?.length) {
    const world = (doc.layers || []).find((l) => l.role === 'world') || (doc.layers || []).find((l) => l.sort === 'footY')
    if (world) for (const n of doc.npcs) byLayer.get(world.id).push(npcAsObject(n))
  }
  const result = []
  for (const layer of sortedLayers(doc.layers)) {
    const list = byLayer.get(layer.id) || []
    list.sort(layer.sort === 'footY' ? compareFootY : compareFixed)
    result.push({ layer, objects: list })
  }
  return result
}
