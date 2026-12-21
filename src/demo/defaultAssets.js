// 內建預設素材：檔案放在 public/default-assets/{backgrounds,furniture,characters}/，首次開啟時走真實匯入流程加入素材庫（圖片不離開本機）
import { importFiles, getAsset, saveAsset, listAssets, updateVariantGeometry, deleteAsset, setArchived, processFile, addVariantFromFile } from '../storage/assetRepo.js'
import { db, getSetting, setSetting } from '../storage/db.js'
import { parseDirectionName } from '../io/imageProbe.js'

export const DEFAULT_ASSETS = [
  { file: 'adagency_empty.png', name: '廣告公司空辦公室', category: '場景圖', style: '現代', baseScale: 1, autoTrim: false, tags: ['底圖', '辦公室'] },
  // 咖啡廳空房（原圖 1672×941 等比放大成統一規格 1920×1080）。檔名不可用 cafe_ 開頭，舊咖啡廳素材的清除程序會刪掉 cafe_* 素材
  { file: 'coffee_shop_1080.png', name: '咖啡廳', category: '場景圖', style: '現代', baseScale: 1, autoTrim: false, tags: ['底圖', '咖啡廳'] },
  // 咖啡廳家具（已去除半透明雜訊並裁邊）；比例對照舊咖啡廳原圖的同類家具，在 1920×1080 咖啡廳底圖上大小相符
  { file: 'coffee_chair.png', name: '咖啡廳餐椅', category: '都市/家具', style: '現代', baseScale: 0.235, autoTrim: true, tags: ['椅子', '咖啡廳'] },
  { file: 'coffee_square_table.png', name: '咖啡廳方桌', category: '都市/家具', style: '現代', baseScale: 0.3, autoTrim: true, tags: ['桌子', '咖啡廳'] },
  { file: 'coffee_sofa.png', name: '咖啡廳沙發', category: '都市/家具', style: '現代', baseScale: 0.345, autoTrim: true, tags: ['沙發', '咖啡廳'] },
  { file: 'coffee_long_table.png', name: '咖啡廳長桌', category: '都市/家具', style: '現代', baseScale: 0.25, autoTrim: true, tags: ['桌子', '咖啡廳'] },
  // 小尺寸三件與舊咖啡廳原圖（1672×941）同比例，× 1920/1672；咖啡機、窗邊吧台依舊原圖同類物件換算
  { file: 'coffee_counter.png', name: '咖啡廳 L 型吧台', category: '都市/家具', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['吧台', '櫃檯', '咖啡廳'] },
  { file: 'coffee_cake_display.png', name: '蛋糕櫃', category: '都市/設備', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['蛋糕', '展示櫃', '咖啡廳'] },
  { file: 'coffee_stool.png', name: '高腳凳', category: '都市/家具', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['椅子', '咖啡廳'] },
  { file: 'coffee_espresso.png', name: '咖啡機', category: '都市/設備', style: '現代', baseScale: 0.163, autoTrim: true, tags: ['咖啡機', '咖啡廳'] },
  { file: 'coffee_window_bar.png', name: '窗邊長吧台', category: '都市/家具', style: '現代', baseScale: 0.3, autoTrim: true, tags: ['吧台', '桌子', '咖啡廳'] },
  // 舞台大廳（原圖 1671×941 放大成 1920×1080）
  { file: 'stage_hall_1080.png', name: '舞台大廳', category: '場景圖', style: '現代', baseScale: 1, autoTrim: false, tags: ['底圖', '舞台', '大廳'] },
  { file: 'coffee_wall_shelf.png', name: '牆面層架', category: '都市/家具', style: '現代', baseScale: 0.346, autoTrim: true, tags: ['層架', '咖啡廳'] },
  { file: 'coffee_grinder.png', name: '磨豆機', category: '都市/設備', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['咖啡廳'] },
  { file: 'coffee_window_bar2.png', name: '窗邊長吧台 2', category: '都市/家具', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['吧台', '桌子', '咖啡廳'] },
  { file: 'coffee_back_cabinet.png', name: '後方長櫃', category: '都市/家具', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['櫃子', '吧台', '咖啡廳'] },
  { file: 'coffee_register.png', name: '收銀機', category: '都市/設備', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['收銀', '咖啡廳'] },
  { file: 'reception_marble_fixed.png', name: '大理石接待櫃檯', category: '都市/家具', style: '現代', baseScale: 0.33, autoTrim: true, tags: ['櫃檯', '接待'] },
  { file: 'sofa3_front.png', name: '三人沙發', category: '都市/家具', style: '現代', baseScale: 0.4, autoTrim: true, tags: ['沙發'] },
  { file: 'armchair_front.png', name: '單人扶手椅', category: '都市/家具', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['椅子', '沙發'] },
  // 主角：同一素材的正面／背面（檔名 _front/_back 自動合併方向）。0.5 倍約 128px 高，對應底圖約 1 公分≈0.7px 的比例
  { file: 'boss_front.png', name: '主角（女）', category: '角色/主角', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', '主角', '比例尺'] },
  { file: 'boss_back.png', name: '主角（女）', category: '角色/主角', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', '主角', '比例尺'] },
  // NPC（char06 與主角 boss.png 為同一張，已省略）：與主角同規格的 6×2 動作表，取正面站立、背面站立兩格
  { file: 'receptionist_NE.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_NW.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_SE.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_SW.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_phone_SE.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_phone_SW.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_sit_NE.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_sit_NW.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_sit_SE.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_sit_SW.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_type_SE.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_type_SW.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_walk1_NE.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_walk1_NW.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_walk1_SE.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_walk1_SW.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_walk2_NE.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_walk2_NW.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_walk2_SE.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'receptionist_walk2_SW.png', name: '櫃檯小姐', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '櫃檯'] },
  { file: 'ad_boss_NE.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_NW.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_SE.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_SW.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_arms_SE.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_arms_SW.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_phone_SE.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_phone_SW.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_sit_NE.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_sit_NW.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_sit_SE.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_sit_SW.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_type_SE.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_type_SW.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_walk1_NE.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_walk1_NW.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_walk1_SE.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_walk1_SW.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_walk2_NE.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_walk2_NW.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_walk2_SE.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'ad_boss_walk2_SW.png', name: '廣告公司老闆', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '老闆'] },
  { file: 'office_worker_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_walk1_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_walk1_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_walk2_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_walk2_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_sit_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_sit_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_type_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_type_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_drink_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_drink_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_doze_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker_doze_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'char01_front.png', name: 'NPC 01', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC'] },
  { file: 'char01_back.png', name: 'NPC 01', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC'] },
  { file: 'char01_left.png', name: 'NPC 01', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC'] },
  { file: 'char01_right.png', name: 'NPC 01', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC'] },
  { file: 'char02_front.png', name: 'NPC 02', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC'] },
  { file: 'char02_back.png', name: 'NPC 02', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC'] },
  { file: 'char03_front.png', name: 'NPC 03', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC'] },
  { file: 'char03_back.png', name: 'NPC 03', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC'] },
  { file: 'char04_front.png', name: 'NPC 04', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC'] },
  { file: 'char04_back.png', name: 'NPC 04', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC'] },
  { file: 'char05_front.png', name: 'NPC 05', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC'] },
  { file: 'char05_back.png', name: 'NPC 05', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC'] }
]

const SETTING_KEY = 'defaultAssetsSeeded'
const FILES_KEY = 'defaultAssetsSeededFiles'
const FIRST_BATCH = ['adagency_empty.png', 'reception_marble_fixed.png', 'sofa3_front.png', 'armchair_front.png']
let running = null

// 檔案依分類放在子資料夾；清單仍只記檔名，已匯入紀錄、別名、入門場景的查找都不受資料夾影響
export function defaultAssetFolder(def) {
  if (def.category === '場景圖') return 'backgrounds'
  if (def.category.startsWith('角色/')) return 'characters'
  return 'furniture'
}

async function fetchFile(def) {
  const name = def.file
  const res = await fetch(`${import.meta.env.BASE_URL}default-assets/${defaultAssetFolder(def)}/${name}`)
  if (!res.ok) throw new Error(`讀取預設素材 ${name} 失敗`)
  const blob = await res.blob()
  return new File([blob], name, { type: blob.type || 'image/png' })
}

/**
 * 匯入預設素材。已匯入過（或使用者刪除後）不會自動再加，除非 force。
 * 回傳 { added, existing, errors }
 */
// 已匯入的預設素材若仍是舊的預設比例，改成新比例（建立新修訂版，已放進場景的物件不受影響）
const SCALE_FIXES = [{ key: 'fixSofaScale04', alias: 'sofa3_front', from: 0.5, to: 0.4 }]
// 舊版把主角放在「共用/角色比例尺」，改到「角色/主角」
const CATEGORY_FIXES = [{ key: 'fixBossCategory', alias: 'boss_front', from: '共用/角色比例尺', to: '角色/主角' }]
// 舊版底圖放在「共用/參考底圖」，統一改到「場景圖」
const RENAME_CATEGORIES = [{ key: 'fixSceneCategory', from: '共用/參考底圖', to: '場景圖' }]
// 咖啡廳素材已移除：一次性清掉先前匯入素材庫的咖啡廳底圖與家具（仍被場景引用的改為封存）
const REMOVE_CAFE_ASSETS_KEY = 'removedCafeAssets'
const isCafeAlias = (x) => /^(cafe_|cafe\/)/.test(x)
async function removeCafeAssets() {
  if (await getSetting(REMOVE_CAFE_ASSETS_KEY, false)) return
  for (const a of await listAssets()) {
    if (!(a.aliases || []).some(isCafeAlias)) continue
    const r = await deleteAsset(a.id)
    if (!r.ok) await setArchived(a.id, true)
  }
  await setSetting(REMOVE_CAFE_ASSETS_KEY, true)
}
// 內建素材換新圖：已匯入的素材不會因改檔而更新，這裡一次性把指定方向換成新檔，
// 保留原本的 baseScale，並把場景裡已擺放的該素材升級到新版本（換圖後位置、大小不變）
// 每次換圖用新的 key；舊 key（refreshChar01Pixel）換成的是模糊的像素化版，這裡再換回清晰版
const REFRESH_IMAGES = [
  { key: 'refreshChar01Sharp', base: 'char01', files: ['char01_front.png', 'char01_back.png', 'char01_left.png', 'char01_right.png'] },
  // 走路 2 最初與站立圖相同而被去重略過，補進來
  { key: 'refreshAdBossWalk2', base: 'ad_boss', files: ['ad_boss_walk2_SE.png', 'ad_boss_walk2_SW.png', 'ad_boss_walk2_NE.png', 'ad_boss_walk2_NW.png'] },
  { key: 'refreshOfficeWorkerSharp', base: 'office_worker', files: ['office_worker_SE.png', 'office_worker_SW.png', 'office_worker_walk1_SE.png', 'office_worker_walk1_SW.png', 'office_worker_walk2_SE.png', 'office_worker_walk2_SW.png', 'office_worker_sit_SE.png', 'office_worker_sit_SW.png', 'office_worker_type_SE.png', 'office_worker_type_SW.png', 'office_worker_drink_SE.png', 'office_worker_drink_SW.png', 'office_worker_doze_SE.png', 'office_worker_doze_SW.png'] }
]
const dirOf = (file) => parseDirectionName(file).direction // char01_front → front；office_worker_sit_SE → sit:SE
async function refreshImages() {
  for (const fx of REFRESH_IMAGES) {
    if (await getSetting(fx.key, false)) continue
    const stems = fx.files.map((f) => f.replace(/\.[^.]+$/, ''))
    const assets = (await listAssets()).filter((a) => a.baseKey === fx.base || (a.aliases || []).some((x) => stems.includes(x)))
    for (const target of assets) {
      let changed = false
      for (const name of fx.files) {
        const def = DEFAULT_ASSETS.find((d) => d.file === name)
        const dir = dirOf(name)
        const asset = await getAsset(target.id)
        const old = asset.variants[dir]
        const file = await fetchFile(def)
        const p = await processFile(file, { autoTrim: def.autoTrim })
        if (old?.hash === p.hash) continue
        await addVariantFromFile(asset.id, dir, file, { autoTrim: def.autoTrim })
        // 保留使用者調過的比例；1 視為「未設定」（替換原圖時預設會變 1），改用內建比例
        const baseScale = old?.baseScale && old.baseScale !== 1 ? old.baseScale : def.baseScale
        const now = await getAsset(asset.id)
        if (now.variants[dir].baseScale !== baseScale) await updateVariantGeometry(asset.id, dir, { baseScale })
        changed = true
      }
      if (changed) await upgradeSceneRefs(target.id)
    }
    await setSetting(fx.key, true)
  }
}
async function upgradeSceneRefs(assetId) {
  const { revision } = await getAsset(assetId)
  for (const s of await db.scenes.toArray()) {
    const doc = s.doc
    let hit = false
    const bump = (r) => {
      if (r?.assetId === assetId && r.revision !== revision) {
        r.revision = revision
        hit = true
      }
    }
    bump(doc?.background)
    for (const o of doc?.objects || []) bump(o)
    for (const n of doc?.npcs || []) bump(n)
    if (hit) await db.scenes.put(s)
  }
}
async function applyScaleFixes() {
  await removeCafeAssets()
  await refreshImages()
  for (const fx of RENAME_CATEGORIES) {
    if (await getSetting(fx.key, false)) continue
    for (const a of await listAssets()) {
      if (a.category === fx.from) {
        a.category = fx.to
        await saveAsset(a)
      }
    }
    await setSetting(fx.key, true)
  }
  for (const fx of CATEGORY_FIXES) {
    if (await getSetting(fx.key, false)) continue
    for (const a of await listAssets()) {
      if ((a.aliases || []).includes(fx.alias) && a.category === fx.from) {
        a.category = fx.to
        await saveAsset(a)
      }
    }
    await setSetting(fx.key, true)
  }
  for (const fx of SCALE_FIXES) {
    if (await getSetting(fx.key, false)) continue
    for (const a of await listAssets()) {
      if (!(a.aliases || []).includes(fx.alias)) continue
      for (const [dir, v] of Object.entries(a.variants || {})) {
        if (Math.abs((v.baseScale || 1) - fx.from) < 1e-6) await updateVariantGeometry(a.id, dir, { baseScale: fx.to })
      }
    }
    await setSetting(fx.key, true)
  }
}

export function ensureDefaultAssets({ force = false } = {}) {
  if (running) return running
  running = (async () => {
    // 已匯入過的檔案不再自動加入（使用者刪除後也不會復活）；之後新增的預設素材會補進來
    let seeded = await getSetting(FILES_KEY, null)
    if (!seeded) seeded = (await getSetting(SETTING_KEY, false)) ? [...FIRST_BATCH] : []
    const todo = DEFAULT_ASSETS.filter((d) => force || !seeded.includes(d.file))
    const summary = { added: 0, existing: 0, errors: [] }
    if (!todo.length) {
      await applyScaleFixes()
      return summary
    }
    for (const def of todo) {
      try {
        const file = await fetchFile(def)
        const [r] = await importFiles([file], { category: def.category, style: def.style, setName: def.setName || '預設素材', tags: ['預設', ...def.tags], autoTrim: def.autoTrim, mergeDirections: def.mergeDirections ?? true, baseScale: def.baseScale })
        if (!r?.assetId) {
          summary.errors.push(`${def.file}：${r?.message || '匯入失敗'}`)
          continue
        }
        if (r.status === 'added') {
          const a = await getAsset(r.assetId)
          a.name = def.name
          a.aliases = [...new Set([...(a.aliases || []), def.file.replace(/\.[^.]+$/, '')])]
          a.needsCalibration = false
          a.license = { ...a.license, author: '使用者提供' } // 授權狀態維持「待確認」，由使用者自行填寫
          await saveAsset(a)
          summary.added++
        } else summary.existing++
        if (!seeded.includes(def.file)) seeded.push(def.file)
      } catch (err) {
        summary.errors.push(err.message)
      }
    }
    await setSetting(SETTING_KEY, true)
    await setSetting(FILES_KEY, seeded)
    await applyScaleFixes()
    return summary
  })().finally(() => {
    running = null
  })
  return running
}
