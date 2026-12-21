// 入門場景：「星耀廣告」專案的「廣告公司大廳」，背景為預設空辦公室，網格已校準到底圖地板
import { listAssets } from '../storage/assetRepo.js'
import { createProject, createScene, listProjects, trashProject } from '../storage/projectRepo.js'
import { getSetting, setSetting } from '../storage/db.js'
import { createSceneDoc, createObject, worldLayerId } from '../core/scene.js'

const KEY = 'starterAdAgencyScene'

// 依 adagency_empty.png 地板線量測（1920×1080）：
// 往右下的線（玻璃隔間底、前方矮牆）斜率 0.5 → 26.57°；往右上的線（左牆底、玻璃門底）斜率 -0.45 → 24.2°
// 原點：左牆底與玻璃隔間底的交點
export const AD_AGENCY_GRID = { type: 'custom', origin: [493, 316], u: [64, 32], v: [-64, 28.8], step: 1 }

const findByAlias = (list, alias) => list.find((a) => (a.aliases || []).includes(alias) && !a.deletedAt)

export async function ensureStarterScene() {
  // 自動化測試（navigator.webdriver）不建立，避免干擾既有測試的專案數
  if (globalThis.navigator?.webdriver) return null
  if (await getSetting(KEY, false)) return null
  const list = await listAssets()
  const bg = findByAlias(list, 'adagency_empty')
  if (!bg) return null
  const project = await createProject({ name: '星耀廣告' })
  const doc = createSceneDoc({ projectId: project.id, name: '星耀廣告大廳', size: [1920, 1080], grid: AD_AGENCY_GRID })
  const variant = bg.variants[bg.defaultVariant] ? bg.defaultVariant : Object.keys(bg.variants)[0]
  const v = bg.variants[variant]
  const crop = v.crop || [0, 0, ...v.size]
  const anchor = v.anchor || [0.5, 1]
  doc.background = { assetId: bg.id, revision: bg.revision, variant, x: anchor[0] * crop[2], y: anchor[1] * crop[3], scale: [1, 1], opacity: 1, visible: true, locked: true }
  // 主角放在入口內側當比例尺（0.5 倍 ≈ 128px）
  const hero = findByAlias(list, 'boss_front')
  if (hero) {
    doc.objects.push(createObject({ assetId: hero.id, revision: hero.revision, variant: hero.variants.front ? 'front' : hero.defaultVariant, layerId: worldLayerId(doc), x: 860, y: 820, name: '主角（比例參考）' }))
  }
  const rec = await createScene(project.id, { doc })
  await setSetting(KEY, true)
  return rec
}

// 咖啡廳素材已全部移除。
// 一次性清除先前自動建立的「櫻花咖啡廳」專案（移到已刪除，非永久刪除）
const REMOVE_CAFE_KEY = 'removedCafeProjects'

export async function removeCafeProjects() {
  if (await getSetting(REMOVE_CAFE_KEY, false)) return 0
  let n = 0
  for (const p of await listProjects()) {
    if (p.name === '櫻花咖啡廳') {
      await trashProject(p.id)
      n++
    }
  }
  await setSetting(REMOVE_CAFE_KEY, true)
  return n
}

// 咖啡廳入門專案：咖啡廳空房底圖＋新家具。底圖與舊咖啡廳空房同一張，沿用其地板磁磚量測的斜網格（1920×1080）
export const COFFEE_SHOP_GRID = { type: 'custom', origin: [780.86, 685.83], u: [87.27, 39.04], v: [-88.42, 37.32], step: 1 }
const COFFEE_KEY = 'starterCoffeeShop'
// [素材別名, x, y, 名稱, flipX]；x,y 為腳底座標
const COFFEE_LAYOUT = [
  ['coffee_chair', 630, 570, '餐椅', false], ['coffee_chair', 780, 570, '餐椅', true], ['coffee_square_table', 702, 611, '方桌'],
  ['coffee_chair', 1016, 698, '餐椅', false], ['coffee_chair', 1166, 698, '餐椅', true], ['coffee_square_table', 1088, 739, '方桌'],
  ['coffee_chair', 1402, 827, '餐椅', false], ['coffee_chair', 1552, 827, '餐椅', true], ['coffee_square_table', 1474, 868, '方桌'],
  ['coffee_sofa', 290, 800, '沙發'],
  ['coffee_long_table', 470, 900, '長桌']
]

export async function ensureCoffeeShopScene() {
  if (globalThis.navigator?.webdriver) return null
  if (await getSetting(COFFEE_KEY, false)) return null
  const list = await listAssets()
  const bg = findByAlias(list, 'coffee_shop_1080')
  if (!bg) return null
  const project = await createProject({ name: '咖啡廳' })
  const doc = createSceneDoc({ projectId: project.id, name: '咖啡廳', size: [1920, 1080], grid: COFFEE_SHOP_GRID })
  const variant = bg.variants[bg.defaultVariant] ? bg.defaultVariant : Object.keys(bg.variants)[0]
  const v = bg.variants[variant]
  const crop = v.crop || [0, 0, ...v.size]
  const anchor = v.anchor || [0.5, 1]
  doc.background = { assetId: bg.id, revision: bg.revision, variant, x: anchor[0] * crop[2], y: anchor[1] * crop[3], scale: [1, 1], opacity: 1, visible: true, locked: true }
  const world = worldLayerId(doc)
  for (const [alias, x, y, name, flip] of COFFEE_LAYOUT) {
    const a = findByAlias(list, alias)
    if (!a) continue
    const o = createObject({ assetId: a.id, revision: a.revision, variant: a.defaultVariant, layerId: world, x, y, name })
    o.flipX = !!flip
    doc.objects.push(o)
  }
  const hero = findByAlias(list, 'boss_front')
  if (hero) {
    doc.objects.push(createObject({ assetId: hero.id, revision: hero.revision, variant: hero.variants.front ? 'front' : hero.defaultVariant, layerId: world, x: 960, y: 918, name: '主角（比例參考）' }))
  }
  const rec = await createScene(project.id, { doc })
  await setSetting(COFFEE_KEY, true)
  return rec
}
