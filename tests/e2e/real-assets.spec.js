import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { trackErrors, editorState } from './helpers.js'

// 使用者自己的素材（本機路徑；不存在時略過）
const ROOT = process.env.STARWORD_ASSETS || 'C:/Users/USER/Desktop/starword/assets'
const FURN = path.join(ROOT, 'furniture')
const SCENES = path.join(ROOT, 'scenes')
const available = fs.existsSync(FURN) && fs.existsSync(SCENES)

test.skip(!available, '找不到 starword 素材資料夾，略過真實素材測試')

test('真實素材：匯入家具與底圖，拖放拼出廣告公司室內場景', async ({ page }) => {
  test.setTimeout(240_000)
  const errors = trackErrors(page)
  const furniture = fs.readdirSync(FURN).filter((f) => f.endsWith('.png')).map((f) => path.join(FURN, f))
  const scenes = fs.readdirSync(SCENES).filter((f) => f.endsWith('.png')).map((f) => path.join(SCENES, f))

  await page.goto('/')
  await page.getByTestId('new-project').click()
  await page.locator('.dialog input').fill('現代廣告公司')
  await page.locator('.dialog input').press('Enter')

  // 匯入家具（自動裁邊、合併 front/back 方向）
  await page.getByRole('link', { name: '素材庫' }).click()
  await page.getByTestId('open-import').click()
  await page.locator('.opts select').first().selectOption('都市/家具')
  // 家具原圖約為底圖的兩倍大，匯入時統一設定 0.5× 基準比例
  await page.getByTestId('import-scale').fill('0.5')
  await page.getByTestId('import-input').setInputFiles(furniture)
  await page.getByTestId('start-import').click()
  await expect(page.getByText('匯入完成')).toBeVisible({ timeout: 180_000 })
  const furnitureStats = await page.locator('.stats').textContent()
  await page.getByRole('button', { name: '關閉' }).last().click()

  // 匯入底圖（不裁邊）
  await page.getByTestId('open-import').click()
  await page.locator('.opts select').first().selectOption('共用/參考底圖')
  await page.getByText('自動裁去透明邊').click()
  await page.getByTestId('import-input').setInputFiles(scenes)
  await page.getByTestId('start-import').click()
  await expect(page.getByText('匯入完成')).toBeVisible({ timeout: 120_000 })
  await page.getByRole('button', { name: '關閉' }).last().click()
  await page.screenshot({ path: 'test-results/real-library.png' })

  // 以 adagency_empty 為背景建立場景
  await page.getByRole('link', { name: '專案' }).click()
  await page.getByTestId('new-scene').click()
  await page.getByTestId('scene-name').fill('廣告公司大廳')
  await page.getByTestId('src-bg').check()
  // adagency_empty 與內建預設素材是同一張圖：去重後沿用「廣告公司空辦公室」
  await page.locator('.bg-item[title="廣告公司空辦公室"]').click()
  await page.getByTestId('create-scene').click()
  await expect(page.getByTestId('canvas')).toBeVisible()
  await page.waitForTimeout(800)

  // 從素材面板拖放到畫布（真正的 HTML5 拖放）
  const canvas = page.getByTestId('canvas')
  const box = await canvas.boundingBox()
  const search = page.getByTestId('asset-search')
  const place = async (name, fx, fy) => {
    await search.fill(name)
    const tile = page.getByTestId('asset-tile').filter({ has: page.locator('.label', { hasText: new RegExp(`^${name}$`) }) }).first()
    await tile.dragTo(canvas, { targetPosition: { x: box.width * fx, y: box.height * fy } })
    await page.waitForTimeout(150)
  }
  await place('reception_desk', 0.45, 0.55)
  await place('sofa2', 0.7, 0.62)
  await place('potted_plant', 0.25, 0.45)
  await place('meeting_table_long', 0.62, 0.4)
  await place('office_chair', 0.6, 0.47)
  await place('water_dispenser', 0.82, 0.38)
  await search.fill('')
  const s = await editorState(page)
  expect(s.doc.background).not.toBeNull()
  expect(s.doc.objects.length).toBe(6)

  // 沙發切換為背面方向（front/back 已自動合併）
  const sofa = s.doc.objects.find((o) => o.name === 'sofa2')
  expect(sofa.variant).toBe('front')
  await page.evaluate((id) => {
    document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').selection = [id]
  }, sofa.id)
  await page.getByTestId('dir-btn').filter({ hasText: '背面' }).click()
  const after = (await editorState(page)).doc.objects.find((o) => o.id === sofa.id)
  expect(after).toMatchObject({ variant: 'back', x: sofa.x, y: sofa.y })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('save-status')).toContainText('已儲存', { timeout: 10_000 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: 'test-results/real-scene.png' })
  console.log('家具匯入統計：', furnitureStats)

  // ---- 使用者流程：空白場景 → 把底圖拖進畫布（詢問後設為背景）→ 家具放上去 → 圖層清單 ----
  await page.getByRole('button', { name: '回到專案首頁' }).click()
  await page.getByTestId('new-scene').click()
  await page.getByTestId('scene-name').fill('拖曳底圖測試')
  await page.getByTestId('create-scene').click()
  await expect(page.getByTestId('start-guide')).toBeVisible()
  const box2 = await canvas.boundingBox()
  await search.fill('adagency_empty')
  await page.getByTestId('asset-tile').first().dragTo(canvas, { targetPosition: { x: box2.width / 2, y: box2.height / 2 } })
  await expect(page.locator('.dialog')).toContainText('要設為背景嗎')
  await page.locator('.dialog button.primary').click()
  await expect(page.getByTestId('start-guide')).toHaveCount(0)
  let s2 = await editorState(page)
  expect(s2.doc.background).not.toBeNull()
  expect(s2.doc.objects.length).toBe(0)
  const bgVer = await page.evaluate(() => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
    const ed = pinia._s.get('editor')
    const info = pinia._s.get('assets').resolveRef(ed.doc.background)
    return info.variant.crop ? info.variant.crop.slice(2) : info.variant.size
  })
  expect(s2.doc.size).toEqual(bgVer.map(Math.round)) // 場景尺寸配合背景
  await place('sofa2', 0.5, 0.6)
  await place('potted_plant', 0.52, 0.62)
  await search.fill('')
  s2 = await editorState(page)
  expect(s2.doc.objects.length).toBe(2)
  // 圖層清單：一件一列＋背景列；越上面越靠前
  await page.getByTestId('tab-layers').click()
  await expect(page.getByTestId('layer-row')).toHaveCount(2)
  await expect(page.locator('.bg-row')).toContainText('廣告公司空辦公室')
  const firstName = await page.getByTestId('layer-row').first().locator('.oname').textContent()
  const secondName = await page.getByTestId('layer-row').nth(1).locator('.oname').textContent()
  // 把第二列拖到第一列上方 → 前後順序對調
  await page.getByTestId('layer-row').nth(1).dragTo(page.getByTestId('layer-row').first(), { targetPosition: { x: 40, y: 3 } })
  await expect(page.getByTestId('layer-row').first().locator('.oname')).toHaveText(secondName)
  await expect(page.getByTestId('layer-row').nth(1).locator('.oname')).toHaveText(firstName)
  // 「往後一層」再換回來
  await page.getByTestId('layer-row').first().click()
  await page.keyboard.press('Control+[')
  await expect(page.getByTestId('layer-row').first().locator('.oname')).toHaveText(firstName)
  await page.screenshot({ path: 'test-results/real-drag-bg.png' })
  expect(errors).toEqual([])
})
