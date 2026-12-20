# 資料格式

機器可讀定義：[scene.schema.json](scene.schema.json)、[manifest.schema.json](manifest.schema.json)（由 `npm run schema` 從 `src/io/schema.js` 產生）。

## 座標合約

- 世界單位＝場景像素，左上 (0,0)，X 向右、Y 向下。儲存保留浮點，介面顯示到小數點後兩位。
- 畫布換算：`world = (pointer − pan) / zoom`；縮放與平移只影響顯示。
- 網格：`P = O + iU + jV`。反算 `det = Ux·Vy − Uy·Vx`，`i = (Dx·Vy − Dy·Vx)/det`、`j = (Ux·Dy − Uy·Dx)/det`。
- 物件 `x, y` 是**錨點的世界位置**。`anchor` 是裁切後圖片的相對比例（底部中央 [0.5, 1]）。
- 變換順序：裁切 → 扣除錨點 → 以錨點為中心縮放／翻轉 → 順時針旋轉 → 平移。
- 方向圖顯示基準尺寸 ＝ `crop` 寬高 × `baseScale`。切換方向時使用該方向自己的錨點與尺寸，世界落點不變。
- `collider` 為相對錨點的局部像素多邊形，隨縮放／翻轉／旋轉轉成世界座標。

## 場景（scene.json／遊戲用）

見 PRD 7.2 範例；欄位：`schemaVersion, projectId, sceneId, name, size, background, grid, assets[], layers[], groups[], objects[], walkAreas[], blockAreas[], spawns[], npcs[], portals[], interactions[]`。

- `assets[].variants[dir].src` 為相對路徑 `assets/<assetId>/<revision>/<dir>.<ext>`。
- 遊戲輸出只含可見圖層與可見物件，不含 `view`、`locked`、編輯器歷史或私人備註。
- 排序：`sort: "footY"` 的圖層依 `y + depthOffset`、`order`、`id`；`"fixed"` 依 `order`、`id`。NPC 以腳底座標加入世界物件層一起排序。

## 遊戲資料（M5）

所有點都是 `[x, y]`。區域與傳送點為世界像素；物件 `collider` 與互動站位為相對錨點的局部像素（套用物件縮放／翻轉／旋轉後轉為世界座標）。

| 欄位 | 結構 | 說明 |
|---|---|---|
| `walkAreas[]`、`blockAreas[]` | `{ id, name, points, enabled }` | 可走區取聯集；未畫時整個畫布內部可走。阻擋區扣除可走 |
| `objects[].collider` | `[[x,y], …] \| null` | 物件碰撞，`objects[].enabled` 為碰撞開關（與 `visible` 無關）；`colliderVariant` 記錄碰撞是為哪個方向畫的 |
| `spawns[]` | `{ id, name, x, y, facing }` | 第一個為預設出生點 |
| `npcs[]` | `{ id, name, assetId, revision, variant, x, y, facing, eventId, payload }` | `assetId` 可為 null（以比例人形顯示） |
| `portals[]` | `{ id, name, points, targetSceneId, targetSpawnId, trigger: "enter"\|"interact", enabled }` | 目標限同專案 |
| `interactions[]` | `{ id, name, ownerId, localStand, standByVariant, radius, eventId, payload }` | `ownerId` 為物件或 NPC；`standByVariant[variant]` 優先於 `localStand` |
| `game` | `{ radius }` | 角色腳底圓半徑（預設 8） |

事件白名單（`eventId` → `payload` 欄位）：

- `dialogue.open` → `speaker`、`text`（必填）
- `ad.offer` → `title`（必填）、`reward`（≥ 0 數字）、`text`
- `scene.change` → `targetSceneId`、`targetSpawnId`（皆必填）

不在白名單的類型或欄位會被檢查清單列為錯誤，也會攔截遊戲包匯出。

遊戲包另含 `hiddenColliders[]`（`{ id, points }`，世界座標）：隱藏但碰撞仍啟用的物件不輸出圖片，只保留碰撞。

## 編輯器內部（IndexedDB：scene-studio）

| store | 主鍵 | 內容 |
|---|---|---|
| projects | id | 名稱、美術規格、封存、刪除時間、最近開啟 |
| scenes | id | `{ id, projectId, name, revision, doc, deletedAt, thumbKey }`，`doc` 為場景格式（不含 assets[]，另含 `view`） |
| assets | id | 素材中繼資料、目前版本 `revision`、`variants`、授權 |
| assetVersions | `assetId@revision` | 各版本的方向圖幾何（不可變；場景固定引用） |
| blobs | SHA-256 | 原圖 Blob（內容去重） |
| thumbnails | hash 或 `scene:<id>`／`prefab:<id>:<v>` | 縮圖 Blob（可清除、可由原圖重建） |
| prefabs | id | 預製物件（kind=prefab，子件相對樞紐點）與場景模板（kind=sceneTemplate） |
| profiles | id | 美術規格 |
| snapshots | id | 場景快照（每場景保留 10 份） |
| settings | key | 自訂分類、最後開啟專案等 |

## ZIP

根目錄 `manifest.json`：`kind`（project／workspace／runtime）、`schemaVersion`、`projectIds`、`files[{ path, size, sha256 }]`。

- project／workspace：`metadata/`（projects、assets、assetVersions、profiles、settings）、`scenes/<id>.json`、`prefabs/<id>.json`、`prefabs/thumbs/`、`assets/files/<sha256>.<ext>`。
- runtime：`scenes/<id>.json`、`assets/<assetId>/<rev>/<dir>.<ext>`、`metadata/credits.json`；manifest 另有 `scenes[]` 與 `complete`。
