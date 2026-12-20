// 穩定字串 ID：正式新增一律使用 crypto.randomUUID()
export function newId(prefix = '') {
  const uuid = globalThis.crypto.randomUUID()
  return prefix ? `${prefix}-${uuid}` : uuid
}

export function nowIso() {
  return new Date().toISOString()
}

export function deepClone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}
