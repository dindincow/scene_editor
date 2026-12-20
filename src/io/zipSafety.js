// ZIP 路徑與容量安全檢查（純函式，可單元測試）
export const ZIP_LIMITS = { maxFiles: 5000, maxTotalBytes: 512 * 1024 * 1024 }

const SCRIPT_EXT = /\.(js|mjs|cjs|html?|svg|exe|bat|cmd|sh|ps1|vbs|php|py|jar|wasm)$/i

export function checkZipPath(path) {
  if (!path || typeof path !== 'string') return '路徑為空'
  if (path.includes('\0')) return '路徑含非法字元'
  if (/^[a-zA-Z]:/.test(path) || path.startsWith('/') || path.startsWith('\\')) return '不允許絕對路徑'
  const parts = path.split(/[\\/]/)
  if (parts.some((p) => p === '..')) return '不允許路徑穿越（..）'
  if (/^[a-z]+:\/\//i.test(path)) return '不允許遠端資源'
  if (SCRIPT_EXT.test(path)) return '不允許指令碼或網頁檔'
  return null
}

/**
 * entries: [{ path, size, dir }]
 * 回傳 { ok, errors: [] }
 */
export function checkZipEntries(entries, limits = ZIP_LIMITS) {
  const errors = []
  const files = entries.filter((e) => !e.dir)
  if (files.length > limits.maxFiles) errors.push(`檔案數 ${files.length} 超過上限 ${limits.maxFiles}，請分包`)
  const seen = new Set()
  let total = 0
  for (const e of files) {
    const problem = checkZipPath(e.path)
    if (problem) errors.push(`${e.path}：${problem}`)
    const key = e.path.toLowerCase()
    if (seen.has(key)) errors.push(`${e.path}：重複路徑`)
    seen.add(key)
    total += e.size || 0
  }
  if (total > limits.maxTotalBytes) errors.push(`解壓合計 ${(total / 1048576).toFixed(1)} MiB 超過上限 512 MiB，請分包`)
  return { ok: errors.length === 0, errors, total }
}
