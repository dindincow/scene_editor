import { test, expect } from '@playwright/test'
import { trackErrors, editorState } from './helpers.js'

test('入門場景：星耀廣告大廳，背景與校準網格', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }))
  const errors = trackErrors(page)
  await page.goto('/')
  await expect(page.getByText('星耀廣告大廳')).toBeVisible({ timeout: 30_000 })
  await page.getByText('星耀廣告大廳').first().click()
  await page.waitForURL(/#\/editor\//, { timeout: 15_000 }).catch(() => {})
  if (!page.url().includes('/editor/')) await page.getByTestId('scene-card').filter({ hasText: '星耀廣告大廳' }).getByRole('button').first().click()
  await page.waitForURL(/#\/editor\//)
  await page.waitForTimeout(1500)
  const s = await editorState(page)
  expect(s.doc.grid.type).toBe('custom')
  expect(s.doc.background).toBeTruthy()
  expect(s.doc.objects.length).toBe(1)
  await page.screenshot({ path: 'test-results/starter.png' })
  await page.reload()
  await page.goto('/')
  await expect(page.getByTestId('scene-card').filter({ hasText: '星耀廣告大廳' })).toHaveCount(1)
  expect(errors).toEqual([])
})
