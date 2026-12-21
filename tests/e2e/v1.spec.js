import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { trackErrors, loadDemo, openScene, editorState, worldToClient } from './helpers.js'

const FIX = path.resolve('fixtures/images')
function fixtureList() {
  const top = fs.readdirSync(FIX).filter((f) => fs.statSync(path.join(FIX, f)).isFile()).map((f) => path.join(FIX, f))
  return [...top, path.join(FIX, 'other', 'box_02.png')]
}

function pngSize(buf) {
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)]
}

async function promptAnswer(page, value) {
  const input = page.locator('.dialog input')
  await input.fill(value)
  await input.press('Enter')
}

test('M1／A02／A03：批量匯入 30 檔、搜尋交集、收藏跨刷新', async ({ page }) => {
  const errors = trackErrors(page)
  await page.goto('/')
  await page.getByTestId('new-project').click()
  await promptAnswer(page, '我的廣告公司')
  await page.getByRole('link', { name: '素材庫' }).click()
  await page.getByTestId('open-import').click()
  await page.getByTestId('import-input').setInputFiles(fixtureList())
  await page.getByTestId('start-import').click()
  await expect(page.getByText('匯入完成')).toBeVisible({ timeout: 60_000 })
  const rows = page.locator('.results tr')
  await expect(rows).toHaveCount(30)
  await expect(page.locator('.results')).toContainText('broken.png')
  await expect(page.locator('.results')).toContainText('同圖異名')
  await expect(page.locator('.results')).toContainText('同名不同圖')
  await page.getByRole('button', { name: '關閉' }).last().click()

  // 搜尋 + 方向篩選取交集
  await page.getByTestId('asset-search').fill('COUNTER')
  await expect(page.getByTestId('asset-tile')).toHaveCount(1)
  await page.getByLabel('方向').selectOption('NE')
  await expect(page.getByTestId('asset-tile')).toHaveCount(0)
  await page.getByLabel('方向').selectOption('SE')
  await expect(page.getByTestId('asset-tile')).toHaveCount(1)
  await page.getByTestId('asset-tile').locator('.fav').click()
  await expect(page.getByTestId('asset-tile').locator('.fav')).toHaveClass(/on/)
  await page.waitForTimeout(300)
  await page.reload()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: '★ 收藏' }).click()
  await expect(page.getByTestId('asset-tile')).toHaveCount(1)
  await expect(page.getByTestId('asset-tile')).toContainText('counter')
  // 縮圖在重新開啟後仍可用
  await expect(page.getByTestId('asset-tile').locator('img')).toHaveJSProperty('complete', true)
  expect(errors).toEqual([])
})

test('M2／A04／A06／A07／A11：放置、拖曳一次復原、方向切換、鎖定、自動存檔、匯出尺寸', async ({ page }) => {
  const errors = trackErrors(page)
  await loadDemo(page)
  await openScene(page, '廣告公司大廳')
  let s = await editorState(page)
  const counter = s.doc.objects.find((o) => o.variant === 'SE' && o.name === '接待櫃檯')
  // A04：測試向量位置
  expect([counter.x, counter.y]).toEqual([1088, 352])

  // 點選櫃檯（點在錨點上方的不透明處）
  const p = await worldToClient(page, counter.x - 40, counter.y - 30)
  await page.mouse.click(p.x, p.y)
  s = await editorState(page)
  expect(s.selection).toContain(counter.id)

  // A07：拖動 50 次指標後放開一次 → 一次復原回起點
  await page.mouse.move(p.x, p.y)
  await page.mouse.down()
  for (let i = 1; i <= 50; i++) await page.mouse.move(p.x + i * 4, p.y + i * 2)
  await page.mouse.up()
  s = await editorState(page)
  const moved = s.doc.objects.find((o) => o.id === counter.id)
  expect(moved.x).not.toBe(1088)
  await page.getByTestId('undo').click()
  s = await editorState(page)
  expect(s.doc.objects.find((o) => o.id === counter.id)).toMatchObject({ x: 1088, y: 352 })
  await page.getByTestId('redo').click()
  s = await editorState(page)
  expect(s.doc.objects.find((o) => o.id === counter.id).x).toBe(moved.x)
  await page.getByTestId('undo').click()

  // A06：切換到不同尺寸的 SW，腳底不變；缺圖 NE 停用
  await page.getByTestId('dir-btn').filter({ hasText: 'SW' }).click()
  s = await editorState(page)
  expect(s.doc.objects.find((o) => o.id === counter.id)).toMatchObject({ variant: 'SW', x: 1088, y: 352, rotation: 0 })
  await expect(page.getByTestId('dir-btn').filter({ hasText: 'NE' })).toBeDisabled()

  // 鎖定後不可拖動
  await page.getByRole('button', { name: '🔒 鎖定' }).click()
  const p2 = await worldToClient(page, 1088 - 20, 352 - 30)
  await page.mouse.move(p2.x, p2.y)
  await page.mouse.down()
  await page.mouse.move(p2.x + 120, p2.y + 60, { steps: 5 })
  await page.mouse.up()
  s = await editorState(page)
  expect(s.doc.objects.find((o) => o.id === counter.id)).toMatchObject({ x: 1088, y: 352, locked: true })

  // 自動存檔後重新整理，位置與方向保留
  await expect(page.getByTestId('save-status')).toContainText('已儲存', { timeout: 10_000 })
  await page.reload()
  await expect(page.getByTestId('canvas')).toBeVisible()
  await page.waitForTimeout(800)
  s = await editorState(page)
  expect(s.doc.objects.find((o) => o.id === counter.id)).toMatchObject({ x: 1088, y: 352, variant: 'SW', locked: true })

  // A11：35% 縮放、開網格、選中物件時匯出 1× 與 2×
  await page.evaluate(() => {
    const ed = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor')
    ed.view.zoom = 0.35
    ed.selection = [ed.doc.objects[0].id]
  })
  await page.getByTestId('open-export').click()
  for (const [ratio, expected] of [['1×', [1920, 1080]], ['2×', [3840, 2160]]]) {
    await page.getByLabel(ratio).check()
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-image').click()])
    const file = await download.path()
    expect(pngSize(fs.readFileSync(file))).toEqual(expected)
  }
  s = await editorState(page)
  expect(s.view.zoom).toBeCloseTo(0.35)
  expect(s.selection.length).toBe(1)
  expect(errors).toEqual([])
})

test('M3／A08：預製物件跨場景套用、場景副本互不影響、ID 唯一', async ({ page }) => {
  const errors = trackErrors(page)
  await loadDemo(page)
  await openScene(page, '古代客棧')
  const before = (await editorState(page)).doc.objects.length
  await page.getByTestId('tab-prefabs').click()
  await page.getByTestId('prefab-item').filter({ hasText: '接待區 A' }).dblclick()
  await page.getByTestId('prefab-item').filter({ hasText: '接待區 A' }).dblclick()
  let s = await editorState(page)
  expect(s.doc.objects.length).toBe(before + 4)
  const ids = s.doc.objects.map((o) => o.id).concat(s.doc.groups.map((g) => g.id))
  expect(new Set(ids).size).toBe(ids.length)
  // 拆掉其中一組的一件，另一組不受影響
  const fromPrefab = s.doc.groups.filter((g) => g.name === '接待區 A')
  expect(fromPrefab.length).toBe(2)
  const victim = s.doc.objects.find((o) => o.groupId === fromPrefab[0].id)
  await page.evaluate((id) => {
    const ed = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor')
    ed.selection = [id]
    ed.enteredGroupId = ed.doc.objects.find((o) => o.id === id).groupId
  }, victim.id)
  await page.keyboard.press('Delete')
  s = await editorState(page)
  expect(s.doc.objects.filter((o) => o.groupId === fromPrefab[1].id).length).toBe(2)
  await expect(page.getByTestId('save-status')).toContainText('已儲存', { timeout: 10_000 })

  // 場景副本：兩人辦公室 → 四人版
  await page.getByRole('button', { name: '回到專案首頁' }).click()
  await page.getByTestId('scene-card').filter({ hasText: '廣告公司大廳' }).getByRole('button', { name: '複製' }).click()
  await promptAnswer(page, '四人版辦公室')
  // 示範大廳有通往客棧的門：顯示外部傳送點檢查清單
  await expect(page.locator('.dialog')).toContainText('往客棧的門')
  await page.locator('.dialog button.primary').click()
  await openScene(page, '四人版辦公室')
  const copy = await editorState(page)
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  expect((await editorState(page)).doc.objects.filter((o) => !o.locked).length).toBe(0)
  await page.getByRole('button', { name: '回到專案首頁' }).click()
  await openScene(page, '廣告公司大廳')
  const orig = await editorState(page)
  expect(orig.doc.objects.length).toBe(copy.doc.objects.length)
  expect(orig.doc.objects.some((o) => copy.doc.objects.some((c) => c.id === o.id))).toBe(false)
  expect(errors).toEqual([])
})

test('M4／A10／A15：專案 ZIP 匯出，在全新瀏覽器設定檔匯入後可繼續編輯', async ({ page, browser }) => {
  await loadDemo(page)
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '⬇ 專案備份 ZIP' }).click()])
  const zipPath = await download.path()

  const fresh = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const p2 = await fresh.newPage()
  const errors = trackErrors(p2)
  await p2.goto('/')
  await p2.getByTestId('zip-input').setInputFiles(zipPath)
  await expect(p2.getByRole('dialog', { name: '匯入完成' })).toBeVisible({ timeout: 30_000 })
  await p2.getByRole('button', { name: '知道了' }).click()
  await expect(p2.getByTestId('scene-card')).toHaveCount(2)
  await openScene(p2, '古代客棧')
  const s = await editorState(p2)
  expect(s.doc.objects.length).toBe(15)
  expect(s.doc.groups.length).toBe(2)
  expect(s.doc.layers.length).toBe(6)
  // 所有素材圖都能載入（無缺圖）
  const missing = await p2.evaluate(() => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
    const ed = pinia._s.get('editor')
    const assets = pinia._s.get('assets')
    return ed.doc.objects.filter((o) => assets.resolveRef(o).missing).length
  })
  expect(missing).toBe(0)
  // 能繼續編輯
  await p2.keyboard.press('Control+a')
  await p2.keyboard.press('ArrowRight')
  await expect(p2.getByTestId('save-status')).toContainText('已儲存', { timeout: 10_000 })
  // 第二次匯入同一包：圖片去重，專案互不污染
  await p2.getByRole('button', { name: '回到專案首頁' }).click()
  await p2.getByTestId('zip-input').setInputFiles(zipPath)
  await expect(p2.getByRole('dialog', { name: '匯入完成' })).toContainText('沿用既有')
  await p2.getByRole('button', { name: '知道了' }).click()
  const countAll = () => p2.evaluate(async () => {
    const req = indexedDB.open('scene-studio')
    const db = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const count = (store) => new Promise((r) => (db.transaction(store).objectStore(store).count().onsuccess = (e) => r(e.target.result)))
    return { projects: await count('projects'), assets: await count('assets') }
  })
  // 預設素材在背景依序匯入，等數量穩定
  await expect.poll(async () => (await countAll()).assets, { timeout: 30_000 }).toBe(13 + 28)
  const counts = await countAll()
  expect(counts.projects).toBe(2)
  // 示範場景實際引用 13 項素材（18 張圖，其中 4 組合併為雙向）＋ 全新設定檔首次開啟時的 25 項內建預設素材（含咖啡廳、舞台大廳底圖與 14 件家具、主角與 5 位 NPC）
  expect(counts.assets).toBe(13 + 28)
  expect(errors).toEqual([])
  await fresh.close()
})
