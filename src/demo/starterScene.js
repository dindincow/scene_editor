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

// 櫻花咖啡廳（統一規格 1920×1080，由 1672×941 等比放大 1.1483 倍）：依地板磁磚交點量測
// 一格往右下 (87.27,39.04)、往左下 (-88.42,37.32)，約 24°；原點取中央走道的一個磁磚交點
export const CAFE_GRID = { type: 'custom', origin: [780.86, 685.83], u: [87.27, 39.04], v: [-88.42, 37.32], step: 1 }
// 不再自動建立咖啡廳入門專案（使用者要求移除）；家具與空房仍在素材庫。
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
