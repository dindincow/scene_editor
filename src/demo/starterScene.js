// 入門場景：「星耀廣告」專案的「廣告公司大廳」，背景為預設空辦公室，網格已校準到底圖地板
import { listAssets } from '../storage/assetRepo.js'
import { createProject, createScene } from '../storage/projectRepo.js'
import { getSetting, setSetting } from '../storage/db.js'
import { createSceneDoc, createObject, worldLayerId } from '../core/scene.js'
import { CAFE_ITEMS } from './cafeLayout.js'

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

// 櫻花咖啡廳（統一規格 1920×1080，由 1672×941 等比放大 1.1483 倍）：依地板磁磚交點量測
// 一格往右下 (87.27,39.04)、往左下 (-88.42,37.32)，約 24°；原點取中央走道的一個磁磚交點
export const CAFE_GRID = { type: 'custom', origin: [780.86, 685.83], u: [87.27, 39.04], v: [-88.42, 37.32], step: 1 }
// 改為空房＋分層家具後換新 key，舊使用者也會補建一份完整擺放的場景
const CAFE_KEY = 'starterCafeLayered'

export async function ensureCafeScene() {
  if (globalThis.navigator?.webdriver) return null
  if (await getSetting(CAFE_KEY, false)) return null
  const list = await listAssets()
  const bg = findByAlias(list, 'cafe_empty_1080')
  if (!bg) return null
  const project = await createProject({ name: '櫻花咖啡廳' })
  const doc = createSceneDoc({ projectId: project.id, name: '櫻花咖啡廳（完整擺放）', size: [1920, 1080], grid: CAFE_GRID })
  const variant = bg.variants[bg.defaultVariant] ? bg.defaultVariant : Object.keys(bg.variants)[0]
  const v = bg.variants[variant]
  const crop = v.crop || [0, 0, ...v.size]
  const anchor = v.anchor || [0.5, 1]
  doc.background = { assetId: bg.id, revision: bg.revision, variant, x: anchor[0] * crop[2], y: anchor[1] * crop[3], scale: [1, 1], opacity: 1, visible: true, locked: true }
  // 家具依原圖位置擺放：地毯、地墊放地面層，其他放世界物件層（依腳底 Y 排序，可與角色互相遮擋）
  const groundId = doc.layers.find((l) => l.role === 'ground')?.id || worldLayerId(doc)
  for (const it of CAFE_ITEMS) {
    const a = findByAlias(list, it.file.replace(/\.[^.]+$/, ''))
    if (!a) continue
    const o = createObject({ assetId: a.id, revision: a.revision, variant: a.defaultVariant, layerId: it.layer === 'ground' ? groundId : worldLayerId(doc), x: it.x, y: it.y, name: it.name })
    o.depthOffset = it.depthOffset || 0
    doc.objects.push(o)
  }
  // 主角站在門口內側當比例尺
  const hero = findByAlias(list, 'boss_front')
  if (hero) {
    doc.objects.push(createObject({ assetId: hero.id, revision: hero.revision, variant: hero.variants.front ? 'front' : hero.defaultVariant, layerId: worldLayerId(doc), x: 960, y: 918, name: '主角（比例參考）' }))
  }
  const rec = await createScene(project.id, { doc })
  await setSetting(CAFE_KEY, true)
  return rec
}
