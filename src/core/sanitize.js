// 數值輸入驗證：拒絕 NaN、無限值與零尺寸
export function toFinite(value) {
  const n = typeof value === 'number' ? value : Number(String(value).trim())
  if (String(value).trim() === '' || !Number.isFinite(n)) return null
  return n
}

export function validNumber(value, { min = -Infinity, max = Infinity, nonZero = false } = {}) {
  const n = toFinite(value)
  if (n === null) return { ok: false, error: '請輸入有效數字' }
  if (nonZero && Math.abs(n) < 1e-9) return { ok: false, error: '數值不可為零' }
  if (n < min) return { ok: false, error: `數值不可小於 ${min}` }
  if (n > max) return { ok: false, error: `數值不可大於 ${max}` }
  return { ok: true, value: n }
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n))
}

export function round2(n) {
  return Math.round(n * 100) / 100
}
