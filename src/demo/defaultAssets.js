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
  { file: 'coffee_round_table.png', name: '暖木圓桌', category: '都市/家具', style: '現代', baseScale: 0.19, autoTrim: true, tags: ['桌子', '咖啡廳'] },
  { file: 'coffee_pink_footstool.png', name: '珊瑚粉絨布腳凳', category: '都市/家具', style: '現代', baseScale: 0.085, autoTrim: true, tags: ['椅子', '腳凳', '咖啡廳'] },
  { file: 'coffee_floral_rug.png', name: '花紋地毯', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['地毯', '咖啡廳'] },
  { file: 'coffee_black_pendant.png', name: '黑色吊燈', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['燈', '咖啡廳'] },
  { file: 'coffee_entrance_planter.png', name: '門口花台', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['植物', '花', '咖啡廳'] },
  { file: 'coffee_sakura_vase.png', name: '櫻花花瓶', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['植物', '花', '咖啡廳'] },
  { file: 'coffee_pink_hydrangea.png', name: '粉紅繡球花', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['植物', '花', '咖啡廳'] },
  { file: 'coffee_yellow_hydrangea.png', name: '黃色繡球花', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['植物', '花', '咖啡廳'] },
  { file: 'coffee_daisies.png', name: '雛菊', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['植物', '花', '咖啡廳'] },
  { file: 'coffee_trailing_ivy.png', name: '垂吊常春藤', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['植物', '咖啡廳'] },
  { file: 'coffee_bean_jar.png', name: '咖啡豆罐', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['咖啡豆', '小物', '咖啡廳'] },
  { file: 'coffee_cup_set.png', name: '咖啡杯組', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['杯子', '小物', '咖啡廳'] },
  { file: 'coffee_gold_kettle.png', name: '金色手沖壺', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['小物', '咖啡廳'] },
  { file: 'coffee_white_plates.png', name: '白色餐盤', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['餐具', '小物', '咖啡廳'] },
  { file: 'coffee_chair_right.png', name: '咖啡廳餐椅（右）', category: '都市/家具', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['椅子', '咖啡廳'] },
  { file: 'coffee_globe_lamp.png', name: '球形桌燈', category: '都市/陳設', style: '現代', baseScale: 0.108, autoTrim: true, tags: ['燈', '咖啡廳'] },
  { file: 'coffee_picture_light.png', name: '畫燈', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['燈', '牆面', '咖啡廳'] },
  { file: 'coffee_botanical_print.png', name: '植物掛畫', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['掛畫', '牆面', '咖啡廳'] },
  { file: 'coffee_mat_iso.png', name: '門口地墊', category: '都市/陳設', style: '現代', baseScale: 1.148, autoTrim: true, tags: ['地墊', '咖啡廳'] },
  { file: 'coffee_books.png', name: '書本', category: '都市/陳設', style: '現代', baseScale: 0.055, autoTrim: true, tags: ['書', '小物', '咖啡廳'] },
  { file: 'coffee_floral_pillow.png', name: '葉紋抱枕', category: '都市/陳設', style: '現代', baseScale: 0.088, autoTrim: true, tags: ['抱枕', '咖啡廳'] },
  { file: 'coffee_gingham_pillow.png', name: '格紋抱枕', category: '都市/陳設', style: '現代', baseScale: 0.078, autoTrim: true, tags: ['抱枕', '咖啡廳'] },
  { file: 'coffee_olive_pillow.png', name: '橄欖綠抱枕', category: '都市/陳設', style: '現代', baseScale: 0.087, autoTrim: true, tags: ['抱枕', '咖啡廳'] },
  { file: 'coffee_fringed_throw.png', name: '流蘇毯', category: '都市/陳設', style: '現代', baseScale: 0.143, autoTrim: true, tags: ['毯子', '咖啡廳'] },
  { file: 'coffee_fruit_tart.png', name: '水果塔', category: '都市/陳設', style: '現代', baseScale: 0.042, autoTrim: true, tags: ['甜點', '小物', '咖啡廳'] },
  { file: 'coffee_strawberry_cake.png', name: '草莓蛋糕', category: '都市/陳設', style: '現代', baseScale: 0.039, autoTrim: true, tags: ['甜點', '小物', '咖啡廳'] },
  { file: 'reception_marble_fixed.png', name: '大理石接待櫃檯', category: '都市/家具', style: '現代', baseScale: 0.33, autoTrim: true, tags: ['櫃檯', '接待'] },
  { file: 'sofa3_front.png', name: '三人沙發', category: '都市/家具', style: '現代', baseScale: 0.4, autoTrim: true, tags: ['沙發'] },
  { file: 'armchair_front.png', name: '單人扶手椅', category: '都市/家具', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['椅子', '沙發'] },
  // NPC（char06 與主角 boss.png 為同一張，已省略）：與主角同規格的 6×2 動作表，取正面站立、背面站立兩格
  { file: 'ad_staff_a_NE.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_NW.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_SE.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_SW.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_arms_SE.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_arms_SW.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_phone_SE.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_phone_SW.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_sit_NE.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_sit_NW.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_sit_SE.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_sit_SW.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_type_SE.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_type_SW.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_walk1_NE.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_walk1_NW.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_walk1_SE.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_walk1_SW.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_walk2_NE.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_walk2_NW.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_walk2_SE.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'ad_staff_a_walk2_SW.png', name: '廣告公司員工 A', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '廣告公司', '員工'] },
  { file: 'college_student_NE.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_NW.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_SE.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_SW.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_doze_SE.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_doze_SW.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_phone_SE.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_phone_SW.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_sit_NE.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_sit_NW.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_sit_SE.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_sit_SW.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_type_SE.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_type_SW.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_walk1_NE.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_walk1_NW.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_walk1_SE.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_walk1_SW.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_walk2_NE.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_walk2_NW.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_walk2_SE.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'college_student_walk2_SW.png', name: '大學生', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '客人'] },
  { file: 'barista_NE.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_NW.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_SE.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_SW.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_drink_SE.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_drink_SW.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_sit_NE.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_sit_NW.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_sit_SE.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_sit_SW.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_tray_NE.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_tray_NW.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_tray_SE.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_tray_SW.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_walk1_NE.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_walk1_NW.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_walk1_SE.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_walk1_SW.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_walk2_NE.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_walk2_NW.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_walk2_SE.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_walk2_SW.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_work_SE.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
  { file: 'barista_work_SW.png', name: '咖啡師', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '店員'] },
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
  { file: 'office_worker2_NE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_NW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_doze_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_doze_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_drink_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_drink_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_sit_NE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_sit_NW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_sit_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_sit_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_type_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_type_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_walk1_NE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_walk1_NW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_walk1_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_walk1_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_walk2_NE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_walk2_NW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_walk2_SE.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
  { file: 'office_worker2_walk2_SW.png', name: '上班族', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: ['人物', 'NPC', '咖啡廳', '上班族'] },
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
// 人物與家具相對比例調整（2026-12-21）：人物 ×1.25（站立 128→160px）、家具與小物 ×0.75，
// 讓人物和門、吧台的比例較自然。DEFAULT_ASSETS 的 baseScale 保留原值，實際使用一律經 scaleOf()
export const CHAR_SIZE = 1.25
export const FURNITURE_SIZE = 0.75
const SIZE_KEEP = new Set(['coffee_floral_rug.png', 'coffee_entrance_planter.png', 'coffee_sakura_vase.png'])
export function scaleOf(def) {
  if (def.category === '場景圖' || SIZE_KEEP.has(def.file)) return def.baseScale
  const f = def.category.startsWith('角色') ? CHAR_SIZE : FURNITURE_SIZE
  return Math.round(def.baseScale * f * 10000) / 10000
}
// 已匯入的內建素材：variant 的 baseScale 仍等於原內建值（使用者沒調過）才換成新比例
const RESIZE_KEY = 'resizeCharsUpFurnitureDown'
const stemOf = (file) => file.replace(/\.[^.]+$/, '')
async function resizeDefaults() {
  if (await getSetting(RESIZE_KEY, false)) return
  const byStem = new Map(DEFAULT_ASSETS.map((d) => [stemOf(d.file), d]))
  for (const a of await listAssets()) {
    const def = (a.aliases || []).map((x) => byStem.get(x)).find(Boolean)
    if (!def) continue
    const to = scaleOf(def)
    if (to === def.baseScale) continue
    for (const [dir, v] of Object.entries(a.variants || {})) {
      if (Math.abs((v.baseScale || 1) - def.baseScale) < 1e-6) await updateVariantGeometry(a.id, dir, { baseScale: to })
    }
  }
  await setSetting(RESIZE_KEY, true)
}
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
// 舊版上班族（office_worker，已由 office_worker2 取代）與主角（女）（boss_front/back）已移除：
// 一次性從素材庫刪除，仍被場景引用的改為封存。精準比對 baseKey／別名，不可誤刪 office_worker2、ad_boss
const REMOVE_OLD_CHARS_KEY = 'removedOldWorkerAndBoss'
const OLD_CHAR_BASES = ['office_worker', 'boss']
const OLD_CHAR_ALIASES = new Set(['boss_front', 'boss_back', 'office_worker_SE', 'office_worker_SW', ...['walk1', 'walk2', 'sit', 'type', 'drink', 'doze'].flatMap((m) => [`office_worker_${m}_SE`, `office_worker_${m}_SW`])])
export function isOldCharAsset(a) {
  if (OLD_CHAR_BASES.includes(a.baseKey)) return true
  return [a.name, ...(a.aliases || [])].some((x) => OLD_CHAR_ALIASES.has(x))
}
async function removeOldCharAssets() {
  if (await getSetting(REMOVE_OLD_CHARS_KEY, false)) return
  for (const a of await listAssets()) {
    if (!isOldCharAsset(a)) continue
    const r = await deleteAsset(a.id)
    if (!r.ok) await setArchived(a.id, true)
  }
  await setSetting(REMOVE_OLD_CHARS_KEY, true)
}
// 內建素材換新圖：已匯入的素材不會因改檔而更新，這裡一次性把指定方向換成新檔，
// 保留原本的 baseScale，並把場景裡已擺放的該素材升級到新版本（換圖後位置、大小不變）
// 每次換圖用新的 key；舊 key（refreshChar01Pixel）換成的是模糊的像素化版，這裡再換回清晰版
const REFRESH_IMAGES = [
  { key: 'refreshChar01Sharp', base: 'char01', files: ['char01_front.png', 'char01_back.png', 'char01_left.png', 'char01_right.png'] },
  // 走路 2 最初與站立圖相同而被去重略過，補進來
  { key: 'refreshAdBossWalk2', base: 'ad_boss', files: ['ad_boss_walk2_SE.png', 'ad_boss_walk2_SW.png', 'ad_boss_walk2_NE.png', 'ad_boss_walk2_NW.png'] },
  // 大學生改造型（金髮、耳機、深藍連帽外套），已匯入舊版（眼鏡棕髮）的換成新圖；variant 鍵與舊版完全相同
  { key: 'refreshCollegeStudentV2', base: 'college_student', files: ['college_student_NE.png', 'college_student_NW.png', 'college_student_SE.png', 'college_student_SW.png', 'college_student_doze_SE.png', 'college_student_doze_SW.png', 'college_student_phone_SE.png', 'college_student_phone_SW.png', 'college_student_sit_NE.png', 'college_student_sit_NW.png', 'college_student_sit_SE.png', 'college_student_sit_SW.png', 'college_student_type_SE.png', 'college_student_type_SW.png', 'college_student_walk1_NE.png', 'college_student_walk1_NW.png', 'college_student_walk1_SE.png', 'college_student_walk1_SW.png', 'college_student_walk2_NE.png', 'college_student_walk2_NW.png', 'college_student_walk2_SE.png', 'college_student_walk2_SW.png'] },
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
        const baseScale = old?.baseScale && old.baseScale !== 1 ? old.baseScale : scaleOf(def)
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
  await removeOldCharAssets()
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
  await resizeDefaults()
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
        const [r] = await importFiles([file], { category: def.category, style: def.style, setName: def.setName || '預設素材', tags: ['預設', ...def.tags], autoTrim: def.autoTrim, mergeDirections: def.mergeDirections ?? true, baseScale: scaleOf(def) })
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
