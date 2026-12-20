// A01：檢查自寫檔案沒有 TypeScript 檔、TS 語法或 TS 編譯步驟（不含 node_modules）
import fs from 'node:fs'
import path from 'node:path'

const ROOTS = ['src', 'tests', 'scripts', 'fixtures', 'docs', '.']
const IGNORE = new Set(['node_modules', 'dist', 'test-results', 'playwright-report', '.git'])
const problems = []
const seen = new Set()

function walk(dir, depthLimit) {
  for (const name of fs.readdirSync(dir)) {
    if (IGNORE.has(name)) continue
    const p = path.join(dir, name)
    const st = fs.statSync(p)
    if (st.isDirectory()) {
      if (depthLimit > 0) walk(p, depthLimit - 1)
      continue
    }
    if (seen.has(p)) continue
    seen.add(p)
    if (/\.(ts|tsx|mts|cts)$/.test(name) || name.endsWith('.d.ts') || /^tsconfig.*\.json$/.test(name)) problems.push(`TS 檔案：${p}`)
    if (/\.(vue|js|mjs|cjs)$/.test(name)) {
      const text = fs.readFileSync(p, 'utf8')
      if (/<script[^>]*lang=["']ts["']/.test(text)) problems.push(`lang="ts"：${p}`)
    }
  }
}
for (const r of ROOTS) if (fs.existsSync(r)) walk(r, r === '.' ? 0 : 20)
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const deps = { ...pkg.dependencies, ...pkg.devDependencies }
for (const d of ['typescript', 'vue-tsc', 'ts-node', 'tsx']) if (deps[d]) problems.push(`依賴含 ${d}`)
for (const [k, v] of Object.entries(pkg.scripts)) if (/\btsc\b|vue-tsc/.test(v)) problems.push(`script ${k} 使用 TS 編譯`)
if (problems.length) {
  console.error('❌ 發現 TypeScript 痕跡：\n' + problems.join('\n'))
  process.exit(1)
}
console.log(`✅ 已檢查 ${seen.size} 個自寫檔案：無 .ts/.tsx/.d.ts、tsconfig、lang="ts"、TS 依賴或編譯步驟`)
