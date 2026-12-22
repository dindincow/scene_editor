// 入門場景：「星耀廣告」專案的「廣告公司大廳」，背景為預設空辦公室，網格已校準到底圖地板
import { listAssets } from '../storage/assetRepo.js'
import { createProject, createScene, listProjects, listScenes, saveSceneDoc, trashProject } from '../storage/projectRepo.js'
import { getSetting, setSetting } from '../storage/db.js'
import { createSceneDoc, createObject, worldLayerId } from '../core/scene.js'

const KEY = 'starterAdAgencyScene'

// 依 adagency_empty.png 地板線量測（1920×1080）：
// 往右下的線（玻璃隔間底、前方矮牆）斜率 0.5 → 26.57°；往右上的線（左牆底、玻璃門底）斜率 -0.45 → 24.2°
// 原點：左牆底與玻璃隔間底的交點
export const AD_AGENCY_GRID = { type: 'custom', origin: [493, 316], u: [64, 32], v: [-64, 28.8], step: 1 }

const findByAlias = (list, alias) => list.find((a) => (a.aliases || []).includes(alias) && !a.deletedAt)
// 比例參考人物：上班族 office_worker2（別名只記第一個匯入的檔，故以 baseKey 找）
const findHero = (list) => list.find((a) => a.baseKey === 'office_worker2' && !a.deletedAt && !a.archived)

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
  // 上班族放在入口內側當比例尺（office_worker2_SE，0.5 倍 ≈ 128px）
  const hero = findHero(list)
  if (hero) {
    doc.objects.push(createObject({ assetId: hero.id, revision: hero.revision, variant: hero.variants.SE ? 'SE' : hero.defaultVariant, layerId: worldLayerId(doc), x: 860, y: 820, name: '比例參考（上班族）' }))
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
// 2026-12-21 改用與使用者「新場景」相同的標準斜網格（原點 960,160、一格 64×32），已核對與 coffee_shop_1080.png 磁磚縫對齊
export const COFFEE_SHOP_GRID = { type: 'iso', origin: [960, 160], u: [64, 32], v: [-64, 32], step: 1 }
// 舊版量測值（斜率對不上磁磚）：一次性把仍用這組網格的場景換成新網格
// 第二組是當天短暫用過的中間量測值，也一併換掉
const OLD_COFFEE_GRIDS = [
  { origin: [780.86, 685.83], u: [87.27, 39.04], v: [-88.42, 37.32] },
  { origin: [765.43, 709.96], u: [64.2, 32.58], v: [-64.2, 32.42] }
]
const FIX_COFFEE_GRID_KEY = 'fixCoffeeShopGridIso'
const sameVec = (a, b) => Array.isArray(a) && a.length === 2 && Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6
export function isOldCoffeeGrid(g) {
  return !!g && g.type === 'custom' && OLD_COFFEE_GRIDS.some((o) => sameVec(g.origin, o.origin) && sameVec(g.u, o.u) && sameVec(g.v, o.v))
}
export async function fixCoffeeShopGrid() {
  if (await getSetting(FIX_COFFEE_GRID_KEY, false)) return 0
  let n = 0
  for (const p of await listProjects({ includeDeleted: true })) {
    for (const sc of await listScenes(p.id, { includeDeleted: true })) {
      if (!isOldCoffeeGrid(sc.doc?.grid)) continue
      const doc = { ...sc.doc, grid: { ...COFFEE_SHOP_GRID } }
      try { await saveSceneDoc(sc.id, doc, sc.revision); n++ } catch (err) { console.warn('咖啡廳網格更新失敗', sc.id, err) }
    }
  }
  await setSetting(FIX_COFFEE_GRID_KEY, true)
  return n
}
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
  const hero = findHero(list)
  if (hero) {
    doc.objects.push(createObject({ assetId: hero.id, revision: hero.revision, variant: hero.variants.SE ? 'SE' : hero.defaultVariant, layerId: world, x: 960, y: 918, name: '比例參考（上班族）' }))
  }
  const rec = await createScene(project.id, { doc })
  await setSetting(COFFEE_KEY, true)
  return rec
}

// 咖啡廳（佈置版）：咖啡廳底圖＋家具、小物、人物都擺好（人物 ×1.25、家具 ×0.75 新比例）
// [素材, x, y, 名稱, 選項]；素材是檔名主幹（家具）或 { base, variant }（人物）；x,y 為腳底座標
// z：排序用的深度（預設＝y），以 depthOffset = z − y 表示；flip：左右翻轉
const COFFEE_LAYOUT_KEY = 'starterCoffeeLayout'
const P = (base, variant) => ({ base, variant })
const COFFEE_FURNISHED = [
  ['coffee_floral_rug', 600, 760, '花紋地毯', { z: 0 }],
  ['coffee_counter', 1300, 560, 'L 型吧台'],
  ['coffee_espresso', 1150, 330, '咖啡機', { z: 601 }],
  ['coffee_gold_kettle', 1290, 360, '金色手沖壺', { z: 602 }],
  ['coffee_cup_set', 1360, 385, '咖啡杯組', { z: 602 }],
  ['coffee_register', 1545, 400, '收銀機', { z: 603 }],
  ['coffee_cake_display', 1680, 620, '蛋糕櫃'],
  ['coffee_trailing_ivy', 1660, 330, '垂吊常春藤', { z: 700 }],
  [P('barista', 'tray:SE'), 1010, 560, '咖啡師'],
  ['coffee_chair', 570, 540, '餐椅'],
  ['coffee_square_table', 630, 575, '方桌'],
  ['coffee_chair', 690, 620, '餐椅', { flip: true }],
  [P('office_worker2', 'sit:NE'), 692, 612, '上班族', { z: 630 }],
  ['coffee_pink_hydrangea', 630, 520, '粉紅繡球花', { z: 600 }],
  ['coffee_round_table', 610, 800, '暖木圓桌'],
  ['coffee_pink_footstool', 535, 830, '腳凳'],
  [P('college_student', 'type:SE'), 538, 818, '大學生', { z: 840 }],
  ['coffee_chair', 1030, 760, '餐椅'],
  ['coffee_square_table', 1090, 795, '方桌'],
  ['coffee_chair', 1150, 840, '餐椅', { flip: true }],
  [P('ad_boss', 'sit:NE'), 1152, 832, '廣告公司老闆', { z: 850 }],
  ['coffee_daisies', 1090, 738, '雛菊', { z: 800 }],
  ['coffee_sofa', 300, 790, '沙發'],
  [P('ad_staff_a', 'phone:SE'), 1400, 760, '廣告公司員工 A'],
  ['coffee_entrance_planter', 700, 1000, '門口花台'],
  ['coffee_sakura_vase', 1230, 1000, '櫻花花瓶'],
  ['coffee_black_pendant', 640, 330, '黑色吊燈', { z: 2000 }]
]

export async function ensureCoffeeLayoutScene() {
  if (globalThis.navigator?.webdriver) return null
  if (await getSetting(COFFEE_LAYOUT_KEY, false)) return null
  const list = await listAssets()
  const bg = findByAlias(list, 'coffee_shop_1080')
  if (!bg) return null
  const project = await createProject({ name: '咖啡廳（佈置版）' })
  const doc = createSceneDoc({ projectId: project.id, name: '咖啡廳（佈置版）', size: [1920, 1080], grid: COFFEE_SHOP_GRID })
  const variant = bg.variants[bg.defaultVariant] ? bg.defaultVariant : Object.keys(bg.variants)[0]
  const v = bg.variants[variant]
  const crop = v.crop || [0, 0, ...v.size]
  const anchor = v.anchor || [0.5, 1]
  doc.background = { assetId: bg.id, revision: bg.revision, variant, x: anchor[0] * crop[2], y: anchor[1] * crop[3], scale: [1, 1], opacity: 1, visible: true, locked: true }
  const world = worldLayerId(doc)
  for (const [ref, x, y, name, opt = {}] of COFFEE_FURNISHED) {
    const a = typeof ref === 'string'
      ? findByAlias(list, ref)
      : list.find((s) => s.baseKey === ref.base && !s.deletedAt && !s.archived)
    if (!a) continue
    const want = typeof ref === 'string' ? a.defaultVariant : ref.variant
    const o = createObject({ assetId: a.id, revision: a.revision, variant: a.variants[want] ? want : a.defaultVariant, layerId: world, x, y, name })
    o.flipX = !!opt.flip
    if (opt.z !== undefined) o.depthOffset = opt.z - y
    doc.objects.push(o)
  }
  const rec = await createScene(project.id, { doc })
  await setSetting(COFFEE_LAYOUT_KEY, true)
  return rec
}
