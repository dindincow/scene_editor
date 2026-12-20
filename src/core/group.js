import { newId } from './id.js'

function pivotOf(objects) {
  const xs = objects.map((o) => o.x)
  const ys = objects.map((o) => o.y)
  return [(Math.min(...xs) + Math.max(...xs)) / 2, Math.max(...ys)]
}

// V1 單層群組：若選取中含其他群組，合併時攤平。子件世界位置不變
export function groupObjects(doc, ids, name) {
  const selected = doc.objects.filter((o) => ids.includes(o.id))
  if (selected.length < 2) return { ok: false, error: '至少選取兩個物件才能組合' }
  const oldGroups = new Set(selected.map((o) => o.groupId).filter(Boolean))
  const flattened = oldGroups.size > 0
  const group = { id: newId('g'), name: name || `群組 ${doc.groups.length + 1}`, pivot: pivotOf(selected), sourcePrefabId: null, sourcePrefabVersion: null }
  doc.groups.push(group)
  for (const o of selected) o.groupId = group.id
  cleanupGroups(doc)
  return { ok: true, group, flattened }
}

export function ungroup(doc, groupId) {
  for (const o of doc.objects) if (o.groupId === groupId) o.groupId = null
  doc.groups = doc.groups.filter((g) => g.id !== groupId)
}

// 移除沒有子件或只剩一件的群組
export function cleanupGroups(doc) {
  const counts = new Map()
  for (const o of doc.objects) if (o.groupId) counts.set(o.groupId, (counts.get(o.groupId) || 0) + 1)
  const keep = new Set([...counts].filter(([, n]) => n >= 2).map(([id]) => id))
  for (const o of doc.objects) if (o.groupId && !keep.has(o.groupId)) o.groupId = null
  doc.groups = doc.groups.filter((g) => keep.has(g.id))
  for (const g of doc.groups) g.pivot = pivotOf(doc.objects.filter((o) => o.groupId === g.id))
}

// 點選時擴展成整個群組（除非已進入群組編輯）
export function expandSelection(doc, ids, enteredGroupId = null) {
  const out = new Set(ids)
  for (const id of ids) {
    const o = doc.objects.find((x) => x.id === id)
    if (o?.groupId && o.groupId !== enteredGroupId) {
      for (const m of doc.objects) if (m.groupId === o.groupId) out.add(m.id)
    }
  }
  return [...out]
}
