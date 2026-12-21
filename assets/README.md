# 素材原始檔

這裡放**原始素材**，不會被 app 直接讀取。app 實際載入的內建素材在 `public/default-assets/`（由 `src/demo/defaultAssets.js` 列出）。

| 資料夾 | 內容 |
|---|---|
| `sprites/` | 角色 6×2 動作表（1344×560）。`boss.png`＝主角，`char01–05.png`＝NPC；`public/default-assets/*_front/_back.png` 由這些裁出。`hua.png` 尚未加入預設素材。 |
| `backgrounds/` | 場景底圖原圖：`coffee_shop_original.png`（咖啡廳空房）、`stage_hall_original.png`（舞台大廳），`public/default-assets/*_1080.png` 由此放大為 1920×1080。 |
| `furniture/` | 咖啡廳家具原圖（未裁邊）。`public/default-assets/coffee_*.png` 是去除半透明雜訊（alpha<16）並裁邊後的版本。 |
| `reference/` | `比例對照.png`：角色與家具在底圖上的比例對照截圖。 |

原本根目錄的 `char06.png`（與 `boss.png` 相同）及 4 張與 `public/default-assets/` 完全相同的檔案已刪除。
