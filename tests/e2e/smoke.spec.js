import { test, expect } from '@playwright/test'
import { trackErrors, loadDemo, openScene, editorState } from './helpers.js'

test('示範專案：建立、開啟、場景渲染無錯誤', async ({ page }) => {
  const errors = trackErrors(page)
  await loadDemo(page)
  await openScene(page, '廣告公司大廳')
  const s = await editorState(page)
  expect(s.doc.objects.length).toBeGreaterThan(3)
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'test-results/demo-office.png' })
  await page.getByRole('button', { name: '回到專案首頁' }).click()
  await openScene(page, '古代客棧')
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'test-results/demo-inn.png' })
  expect(errors).toEqual([])
})
