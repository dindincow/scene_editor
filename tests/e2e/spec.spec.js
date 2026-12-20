import { test, expect } from '@playwright/test'
import { trackErrors, loadDemo, openScene } from './helpers.js'

test('出圖規格頁：從編輯器開啟、計算、下載', async ({ page }) => {
  const errors = trackErrors(page)
  await loadDemo(page)
  await openScene(page, '廣告公司大廳')
  await page.getByRole('button', { name: '網格設定' }).click()
  await page.getByTestId('open-spec').click()
  await expect(page.getByTestId('spec-view')).toContainText('標準 2:1 等角')
  await expect(page.getByTestId('spec-person')).toContainText('243 px')
  await page.getByTestId('spec-cm').fill('100')
  await expect(page.getByTestId('spec-person')).toContainText('122 px')
  await expect(page.getByTestId('spec-prompt')).toHaveValue(/26\.565/)
  const [png] = await Promise.all([page.waitForEvent('download'), page.getByTestId('spec-download-png').click()])
  expect(png.suggestedFilename()).toContain('比例參考圖.png')
  const [md] = await Promise.all([page.waitForEvent('download'), page.getByTestId('spec-download-md').click()])
  expect(md.suggestedFilename()).toMatch(/\.md$/)
  await page.getByTestId('spec-cm').fill('50')
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/spec-page.png', fullPage: true })
  await page.getByTestId('spec-canvas').screenshot({ path: 'test-results/spec-reference.png' })
  expect(errors).toEqual([])
})
