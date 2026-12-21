# SceneStudio 專案規則

## 素材工作流程（AI 生圖 → 素材庫）

1. 生圖：`npm run ai:gen -- --provider openai|grok --name <英文檔名> --prompt "<物件描述>" [--n 1-4] [--ref <參考圖>]`
   - 結果存到 `inbox/`（不進 git），檔名 `<name>__<provider>_<時間>.png`。
   - 金鑰在 `.env.local`（見 `.env.example`）。OpenAI 直接輸出透明背景；Grok 不支援透明，會要求純白底。
   - 畫風統一由 `scripts/ai/generate.mjs` 的 `STYLE` 控制。要畫風、比例一致時加 `--ref assets/reference/比例對照.png`。
2. 挑圖後處理：`npm run ai:process -- inbox/<檔案> --folder furniture|backgrounds|characters --name <英文檔名>`
   - 角色一律像素風：加 `--pixel 64`（縮成 64 格高、減色、1 格深咖啡色外框，輸出 256px 高，baseScale 0.5）。右側用左側左右翻轉。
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
- 比例參考（在 1920×1080 底圖上的顯示高度）：主角約 128px（boss_front 0.5 倍）、咖啡廳餐椅約 185px、方桌約 210px。新家具的 baseScale 依同類家具推算。
- 匯入前已重複的圖片（逐位元相同）不要再登記；app 匯入時也會以 hash 去重。
- 內建素材登記後，只會在使用者下次開啟 app 時匯入其瀏覽器的素材庫（IndexedDB）；已匯入的不會因改檔而更新。
