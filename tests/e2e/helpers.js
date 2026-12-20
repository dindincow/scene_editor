import { expect } from '@playwright/test'

export function trackErrors(page) {
  const errors = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`)
  })
  return errors
}

export async function loadDemo(page) {
  await page.goto('/')
  await page.getByTestId('load-demo').click()
  await expect(page.getByText('廣告公司大廳')).toBeVisible({ timeout: 30_000 })
}

export async function openScene(page, name) {
  await page.getByTestId('scene-card').filter({ hasText: name }).getByRole('button', { name: '開啟', exact: true }).click()
  await expect(page.getByTestId('canvas')).toBeVisible()
  await expect(page.getByTestId('save-status')).toContainText('已儲存')
  await page.waitForTimeout(300)
}

// 透過 Pinia 讀取編輯器狀態（測試用）
export async function editorState(page) {
  return page.evaluate(() => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
    const ed = pinia._s.get('editor')
    return JSON.parse(JSON.stringify({ doc: ed.doc, selection: ed.selection, view: ed.view, saveStatus: ed.saveStatus }))
  })
}

export async function worldToClient(page, x, y) {
  return page.evaluate(([x, y]) => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
    const ed = pinia._s.get('editor')
    const rect = document.querySelector('[data-testid=canvas]').getBoundingClientRect()
    return { x: rect.left + x * ed.view.zoom + ed.view.pan.x, y: rect.top + y * ed.view.zoom + ed.view.pan.y }
  }, [x, y])
}
