import { newId, nowIso, deepClone } from './id.js'

// 由選取物件建立預製物件定義：子件使用相對樞紐點座標，不烘焙成圖片
export function buildPrefab(objects, layers, { name, category = '預製組合' } = {}) {
  if (!objects.length) throw new Error('沒有可存成預製物件的物件')
  const xs = objects.map((o) => o.x)
  const ys = objects.map((o) => o.y)
  const pivot = [(Math.min(...xs) + Math.max(...xs)) / 2, Math.max(...ys)]
  const layerById = new Map(layers.map((l) => [l.id, l]))
  const children = objects.map((o, index) => {
    const layer = layerById.get(o.layerId)
    return {
      key: `c${index}`,
      name: o.name || '',
      assetId: o.assetId,
      revision: o.revision,
      variant: o.variant,
      dx: o.x - pivot[0],
      dy: o.y - pivot[1],
      scale: [...(o.scale || [1, 1])],
      rotation: o.rotation || 0,
      flipX: !!o.flipX,
      flipY: !!o.flipY,
      opacity: o.opacity ?? 1,
      order: o.order || 0,
      depthOffset: o.depthOffset || 0,
      layerRole: layer?.role || null,
      layerName: layer?.name || null,
      collider: o.collider ? deepClone(o.collider) : null
    }
  })
  const now = nowIso()
  return {
    id: newId('pf'),
    kind: 'prefab',
    name: name || '未命名預製物件',
    category,
    version: 1,
    pivot: [0, 0],
    children,
    thumbHash: null,
    createdAt: now,
    updatedAt: now
  }
}

function resolveLayer(layers, child) {
  return (
    (child.layerRole && layers.find((l) => l.role === child.layerRole)) ||
    (child.layerName && layers.find((l) => l.name === child.layerName)) ||
    null
  )
}

// 以樞紐落點套用：每次產生新的群組與子件 ID
export function instantiatePrefab(prefab, x, y, layers, { scale = 1 } = {}) {
  const warnings = []
  const fallback = layers.find((l) => l.role === 'world') || layers.find((l) => l.sort === 'footY') || layers[layers.length - 1]
  const group = {
    id: newId('g'),
    name: prefab.name,
    pivot: [x, y],
    sourcePrefabId: prefab.id,
    sourcePrefabVersion: prefab.version
  }
  const objects = prefab.children.map((c) => {
    let layer = resolveLayer(layers, c)
    if (!layer) {
      layer = fallback
      warnings.push(`找不到圖層「${c.layerName || c.layerRole}」，已放入「${fallback?.name}」`)
    }
    return {
      id: newId('o'),
      name: c.name || '',
      assetId: c.assetId,
      revision: c.revision,
      variant: c.variant,
      layerId: layer?.id,
      groupId: prefab.children.length > 1 ? group.id : null,
      x: x + c.dx * scale,
      y: y + c.dy * scale,
      scale: [c.scale[0] * scale, c.scale[1] * scale],
      rotation: c.rotation,
      flipX: c.flipX,
      flipY: c.flipY,
      opacity: c.opacity,
      order: c.order,
      depthOffset: c.depthOffset,
      visible: true,
      locked: false,
      enabled: true,
      collider: c.collider ? deepClone(c.collider) : null
    }
  })
  return { group: prefab.children.length > 1 ? group : null, objects, warnings: [...new Set(warnings)] }
}
