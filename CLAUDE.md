# SceneStudio 專案規則

## 素材工作流程（AI 生圖 → 素材庫）

1. 生圖：`npm run ai:gen -- --provider openai|grok --name <英文檔名> --prompt "<物件描述>" [--n 1-4] [--ref <參考圖>]`
   - 結果存到 `inbox/`（不進 git），檔名 `<name>__<provider>_<時間>.png`。
   - 金鑰在 `.env.local`（見 `.env.example`）。OpenAI 直接輸出透明背景；Grok 不支援透明，會要求純白底。
   - 畫風統一由 `scripts/ai/generate.mjs` 的 `STYLE` 控制。要畫風、比例一致時加 `--ref assets/reference/比例對照.png`。
2. 挑圖後處理：`npm run ai:process -- inbox/<檔案> --folder furniture|backgrounds|characters --name <英文檔名>`
   - 角色不要再像素化或降解析度（會糊）：保持原解析度，只等比縮成站立 256px 高（baseScale 0.5）。右側用左側左右翻轉。
   - 不透明圖自動從邊緣去白底；清 alpha < 16 的雜點並裁邊；場景圖放大成 1920×1080 不裁邊。
   - 輸出 `public/default-assets/<folder>/<name>.png`，原圖搬到 `assets/`。
3. 登記：在 `src/demo/defaultAssets.js` 的 `DEFAULT_ASSETS` 加一筆（中文名稱、分類、baseScale、tags）。
   - 子資料夾由分類決定：`場景圖` → backgrounds，`角色/…` → characters，其餘 → furniture。
   - 同步更新 `tests/e2e/v1.spec.js` 的預設素材數量（`13 + N`）。
4. 檢查比例：把新家具與既有家具一起合成到 `backgrounds/coffee_shop_1080.png` 上看一眼，再 commit。

使用者丟進專案根目錄或 `inbox/` 的圖片，也照第 2–4 步處理。

## 素材規則

- 檔名一律小寫英文＋底線。**不可用 `cafe_` 開頭**：舊咖啡廳素材的一次性清除程序會刪除 `cafe_*` 素材，改用 `coffee_` 等。
- 場景圖統一 1920×1080。舊咖啡廳原圖是 1672×941，對應家具的 baseScale = 1920/1672 ≈ 1.148。
- 比例參考（在 1920×1080 底圖上的顯示高度）：人物約 160px（站立 256px × 0.625）、咖啡廳餐椅約 140px、方桌約 155px、門約 200px。
- `DEFAULT_ASSETS` 的 baseScale 寫「原始值」（人物 0.5、家具照舊規則推算），實際套用由 `scaleOf()` 換算：人物 ×1.25、家具與小物 ×0.75（場景圖、地毯、門口花台、櫻花花瓶不變）。新素材照原規則填即可。
- 匯入前已重複的圖片（逐位元相同）不要再登記；app 匯入時也會以 hash 去重。
- 內建素材登記後，只會在使用者下次開啟 app 時匯入其瀏覽器的素材庫（IndexedDB）；已匯入的不會因改檔而更新。

## 人物規格（動作 × 方向）

- 畫風：參考 `assets/sprites/ad_boss_sheet_se.png`（廣告公司老闆）：Q 版像素風、約 2.5 頭身、深色細描邊，清晰度比照 `char04_front.png`。輸出 256px 高（站立，平滑等比縮放），baseScale 0.5。
- 方向：只產 SE（斜前）與 NE（斜後）；SW、NW 用左右翻轉。
- 動作與檔名：`<角色>_<動作>_<方向>.png`，站立省略動作（`<角色>_SE.png`）。匯入時自動合併成一個素材，編輯器屬性面板可切換「動作」與「方向」。
  - 所有角色：stand 站立、walk1／walk2 走路、sit 坐著（以上 SE＋NE）；type 打字、drink 喝咖啡、doze 打瞌睡、phone 講手機、arms 抱胸（依角色挑，只產 SE）。
  - 店員另加：tray 端盤子（SE＋NE）、work 吧台工作（SE）。
- 產法：`--kind sheet --aspect 3:2 --res 2k`，一次產整張動作表（SE 一張、NE 一張，NE 以 SE 動作表當 `--ref`），再切圖。Grok 常把走路 1、2 畫成同一隻腳，此時走路 2 用站立圖垂直壓扁約 6px（像身體起伏；完全相同的圖會被 app 去重而匯入不了）。
- 切圖登記：`npm run ai:sheet -- <英文名> <中文名> <SE表> <SE動作> <NE表> <NE動作> <tags> <插在哪個 file 之前>`（動作依表上由左到右、由上到下，`-` 略過；沒列 walk2 會自動用站立圖壓扁補上）。
- 畫風統一用「廣告公司老闆」的平滑 Q 版（`assets/sprites/ad_boss_sheet_se.png` 當新角色的 `--ref`）。
- 同一角色的動作，以該角色的 SE 站立圖當 `--ref` 產，保持長相一致；同一角色的所有動作用同一縮放比例（站立 = 256px 高），坐姿自然較矮。
- 咖啡廳角色：店員（咖啡師、收銀員、服務生、老闆）；客人（上班族 ✅、大學生、情侶 ×2、老奶奶、外送員）。
