import { test, expect } from '@playwright/test'
import { trackErrors, editorState } from './helpers.js'

test('入門場景：櫻花咖啡廳，背景與校準網格', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }))
  const errors = trackErrors(page)
  await page.goto('/')
  await page.getByText('櫻花咖啡廳', { exact: true }).first().click()
  const card = page.getByTestId('scene-card').filter({ hasText: '櫻花咖啡廳' })
  await expect(card).toHaveCount(1, { timeout: 30_000 })
  await card.getByRole('button').first().click()
  await page.waitForURL(/#\/editor\//)
  await page.waitForTimeout(1500)
  const s = await editorState(page)
  expect(s.doc.size).toEqual([1920, 1080])
  expect(s.doc.grid.u).toEqual([87.27, 39.04])
  expect(s.doc.background).toBeTruthy()
  await page.screenshot({ path: 'test-results/cafe.png' })
  expect(errors).toEqual([])
})
