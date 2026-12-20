import { test, expect } from '@playwright/test'
import { trackErrors, loadDemo, openScene, editorState, worldToClient } from './helpers.js'

async function gameCall(page, fn, ...args) {
  return page.evaluate(([fn, args]) => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
    const g = pinia._s.get('game')
    const r = g[fn](...args)
    return r && typeof r.then === 'function' ? r.then(() => null) : JSON.parse(JSON.stringify(r ?? null))
  }, [fn, args])
}
async function runCheck(page) {
  await page.getByTestId('run-check').click()
  await page.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('game').runCheck())
}
async function gameState(page) {
  return page.evaluate(() => {
    const g = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('game')
    return JSON.parse(JSON.stringify({ sel: g.sel, tool: g.tool, issues: g.issues }))
  })
}

test('M5：遊戲資料繪製、檢查清單定位並修復故意設錯的事件、站位跟隨、輸出攔截（A17／A18）', async ({ page }) => {
  const errors = trackErrors(page)
  await loadDemo(page)
  await openScene(page, '廣告公司大廳')
  await page.getByTestId('tab-game').click()
  await expect(page.getByTestId('game-panel')).toBeVisible()

  // 示範資料（第二份測試資料）檢查通過：無錯誤
  await page.getByTestId('run-check').click()
  await expect(page.getByTestId('check-result')).toBeVisible()
  let gs = await gameState(page)
  expect(gs.issues.filter((i) => i.level === 'error')).toEqual([])
  let s = await editorState(page)
  expect(s.doc.npcs.length).toBe(1)
  expect(s.doc.portals.length).toBe(1)
  expect(s.doc.interactions[0].eventId).toBe('ad.offer')
  await page.screenshot({ path: 'test-results/m5-office-game.png' })

  // 1. 以滑鼠畫矩形阻擋區；復原後消失
  const before = s.doc.blockAreas.length
  await page.getByTestId('tool-blockRect').click()
  const a = await worldToClient(page, 300, 700)
  const b = await worldToClient(page, 420, 780)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 6 })
  await page.mouse.up()
  s = await editorState(page)
  expect(s.doc.blockAreas.length).toBe(before + 1)
  const area = s.doc.blockAreas[before]
  expect(area.points.length).toBe(4)
  await page.getByTestId('undo').click()
  s = await editorState(page)
  expect(s.doc.blockAreas.length).toBe(before)

  // 2. 多邊形可走區：三點＋Enter 閉合；共線三點被拒絕
  await page.getByTestId('tool-walkPoly').click()
  for (const [x, y] of [[200, 900], [260, 900], [320, 900]]) {
    const p = await worldToClient(page, x, y)
    await page.mouse.click(p.x, p.y)
  }
  await page.keyboard.press('Enter')
  s = await editorState(page)
  expect(s.doc.walkAreas.length).toBe(1)
  await page.getByTestId('tool-walkPoly').click()
  for (const [x, y] of [[200, 900], [300, 900], [250, 1000]]) {
    const p = await worldToClient(page, x, y)
    await page.mouse.click(p.x, p.y)
  }
  await page.keyboard.press('Enter')
  s = await editorState(page)
  expect(s.doc.walkAreas.length).toBe(2)
  gs = await gameState(page)
  expect(gs.sel.kind).toBe('walkArea')
  // 拖動頂點後再復原
  const wa = s.doc.walkAreas[1]
  const v0 = await worldToClient(page, wa.points[2][0], wa.points[2][1])
  await page.mouse.move(v0.x, v0.y)
  await page.mouse.down()
  await page.mouse.move(v0.x + 30, v0.y + 20, { steps: 4 })
  await page.mouse.up()
  s = await editorState(page)
  expect(s.doc.walkAreas[1].points[2][0]).not.toBe(wa.points[2][0])
  await page.getByTestId('undo').click()
  // 選取頂點時 Delete 刪頂點（三角形不可再刪，保持原狀）；選整個區域時刪區域
  await page.keyboard.press('Delete')
  s = await editorState(page)
  expect(s.doc.walkAreas[1].points.length).toBe(3)
  await page.getByTestId('item-walkArea').last().click()
  await page.keyboard.press('Delete')
  s = await editorState(page)
  expect(s.doc.walkAreas.length).toBe(1)

  // 3. 故意設錯事件：未知事件類型 → 檢查清單列出 → 定位 → 改回白名單事件並填資料 → 通過
  const itId = s.doc.interactions[0].id
  await gameCall(page, 'update', 'interaction', itId, { eventId: 'script.eval', payload: { code: 'alert(1)' } })
  await page.getByTestId('run-check').click()
  await expect(page.getByTestId('issue').filter({ hasText: '不在允許清單' })).toBeVisible()
  await page.getByTestId('issue').filter({ hasText: '不在允許清單' }).getByTestId('issue-locate').click()
  gs = await gameState(page)
  expect(gs.sel).toEqual({ kind: 'interaction', id: itId })
  await page.getByTestId('event-type').last().selectOption('ad.offer')
  await page.getByTestId('event-title').fill('飲料廣告拍攝')
  await page.getByTestId('event-title').blur()
  await runCheck(page)
  gs = await gameState(page)
  expect(gs.issues.filter((i) => i.level === 'error')).toEqual([])
  s = await editorState(page)
  expect(s.doc.interactions[0]).toMatchObject({ eventId: 'ad.offer', payload: { title: '飲料廣告拍攝' } })

  // 4. 出生點放進玻璃會議室阻擋區 → 檢查攔截 → 一鍵修復到最近可站位置
  const glass = s.doc.blockAreas.find((x) => x.name === '玻璃會議室')
  const cx = glass.points.reduce((t, p) => t + p[0], 0) / 4
  const cy = glass.points.reduce((t, p) => t + p[1], 0) / 4
  const sp = s.doc.spawns[0]
  await gameCall(page, 'update', 'spawn', sp.id, { x: Math.round(cx), y: Math.round(cy) })
  await page.getByTestId('run-check').click()
  const blockedIssue = page.getByTestId('issue').filter({ hasText: '在阻擋區內' })
  await expect(blockedIssue).toBeVisible()
  await blockedIssue.getByTestId('issue-fix').click()
  await expect(page.getByTestId('issue').filter({ hasText: '在阻擋區內' })).toHaveCount(0)

  // 5. A17：移動與切換櫃檯方向，互動站位跟隨（局部座標不變、世界座標跟著變）
  s = await editorState(page)
  const counter = s.doc.objects.find((o) => o.name === '接待櫃檯')
  const it = s.doc.interactions[0]
  const localBefore = it.standByVariant[counter.variant] || it.localStand
  await page.evaluate((id) => {
    const ed = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor')
    ed.moveObjects([{ id, x: 1152, y: 384 }])
  }, counter.id)
  s = await editorState(page)
  const it2 = s.doc.interactions[0]
  expect(it2.standByVariant[counter.variant] || it2.localStand).toEqual(localBefore)
  expect(it2.ownerId).toBe(counter.id)

  // 6. 物件碰撞：選取櫃檯 → 編輯頂點 → 拖動 → 復原
  const cp = await worldToClient(page, 1152 - 40, 384 - 30)
  await page.mouse.click(cp.x, cp.y)
  s = await editorState(page)
  expect(s.selection).toContain(counter.id)
  const col = s.doc.objects.find((o) => o.id === counter.id).collider
  expect(col.length).toBeGreaterThanOrEqual(3)
  await page.getByTestId('collider-edit').click()
  const vx = await worldToClient(page, 1152 + col[0][0], 384 + col[0][1])
  await page.mouse.move(vx.x, vx.y)
  await page.mouse.down()
  await page.mouse.move(vx.x - 20, vx.y - 10, { steps: 4 })
  await page.mouse.up()
  s = await editorState(page)
  expect(s.doc.objects.find((o) => o.id === counter.id).collider[0]).not.toEqual(col[0])
  await page.getByTestId('undo').click()
  s = await editorState(page)
  expect(s.doc.objects.find((o) => o.id === counter.id).collider[0]).toEqual(col[0])
  await expect(page.getByTestId('save-status')).toContainText('已儲存', { timeout: 10_000 })

  // 7. A18：刪除客棧的目標出生點 → 大廳匯出遊戲包被攔截並定位到傳送點 → 改指有效出生點後可匯出
  await page.getByRole('button', { name: '回到專案首頁' }).click()
  await openScene(page, '古代客棧')
  await page.getByTestId('tab-game').click()
  await page.getByTestId('item-spawn').filter({ hasText: '從大廳進來' }).click()
  await page.getByTestId('entity-delete').click()
  await expect(page.getByTestId('save-status')).toContainText('已儲存', { timeout: 10_000 })
  await page.getByRole('button', { name: '回到專案首頁' }).click()
  await openScene(page, '廣告公司大廳')
  await page.getByTestId('open-export').click()
  await page.getByRole('button', { name: '遊戲包' }).click()
  let downloaded = false
  page.on('download', () => (downloaded = true))
  await page.getByTestId('export-runtime').click()
  await expect(page.getByTestId('runtime-issues')).toContainText('沒有這個出生點')
  await page.waitForTimeout(500)
  expect(downloaded).toBe(false)
  await page.getByTestId('runtime-issue-locate').first().click()
  gs = await gameState(page)
  expect(gs.sel.kind).toBe('portal')
  await page.getByTestId('portal-spawn').selectOption({ label: '客棧大門' })
  await page.getByTestId('open-export').click()
  await page.getByRole('button', { name: '遊戲包' }).click()
  await page.getByTestId('export-runtime').click()
  const force = page.getByTestId('export-runtime-force')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await page.waitForTimeout(800)
      if (await force.isVisible()) await force.click()
    })()
  ])
  expect(download.suggestedFilename()).toContain('runtime.zip')
  expect(errors).toEqual([])
})
