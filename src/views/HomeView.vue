<script setup>
import { ensureDefaultAssets } from '../demo/defaultAssets.js'
import { ensureStarterScene, removeCafeProjects, ensureCoffeeShopScene, ensureCoffeeLayoutScene, fixCoffeeShopGrid } from '../demo/starterScene.js'
import { ref, computed, onMounted, onBeforeUnmount, reactive } from 'vue'
import { useRouter } from 'vue-router'
import * as repo from '../storage/projectRepo.js'
import { storageEstimate, getSetting, setSetting } from '../storage/db.js'
import { saveSceneTemplate } from '../storage/prefabRepo.js'
import { listProfiles } from '../storage/profileRepo.js'
import { exportProjectZip, exportWorkspaceZip, importBackupZip, importSceneJson, downloadBlob, safeFileName } from '../io/zipIO.js'
import { seedDemo, clearDemo } from '../demo/seedDemo.js'
import { clearThumbnails } from '../storage/assetRepo.js'
import { useUiStore } from '../stores/ui.js'
import { useAssetStore } from '../stores/assets.js'
import NewSceneDialog from '../components/NewSceneDialog.vue'

const router = useRouter()
const ui = useUiStore()
const assets = useAssetStore()

const projects = ref([])
const currentId = ref(null)
const scenes = ref([])
const trashScenes = ref([])
const trashProjects = ref([])
const showArchived = ref(false)
const showNewScene = ref(false)
const estimate = ref(null)
const busy = ref('')
const profiles = ref([])
const thumbs = reactive({})
const zipInput = ref(null)
const jsonInput = ref(null)
const demoSeeded = ref(false)

const current = computed(() => projects.value.find((p) => p.id === currentId.value))
const visibleProjects = computed(() => projects.value.filter((p) => showArchived.value || !p.archived))

async function refresh() {
  const all = await repo.listProjects({ includeDeleted: true })
  projects.value = all.filter((p) => !p.deletedAt)
  trashProjects.value = all.filter((p) => p.deletedAt)
  if (!currentId.value || !projects.value.some((p) => p.id === currentId.value)) {
    currentId.value = (await getSetting('lastProjectId')) || projects.value[0]?.id || null
    if (!projects.value.some((p) => p.id === currentId.value)) currentId.value = projects.value[0]?.id || null
  }
  await loadScenes()
  estimate.value = await storageEstimate()
  demoSeeded.value = await getSetting('demoSeeded', false)
}

async function loadScenes() {
  for (const url of Object.values(thumbs)) url && URL.revokeObjectURL(url)
  for (const k of Object.keys(thumbs)) delete thumbs[k]
  if (!currentId.value) {
    scenes.value = []
    trashScenes.value = []
    return
  }
  const all = await repo.listScenes(currentId.value, { includeDeleted: true })
  scenes.value = all.filter((s) => !s.deletedAt)
  trashScenes.value = all.filter((s) => s.deletedAt)
  for (const s of scenes.value) {
    const blob = await repo.getSceneThumbnail(s.id)
    if (blob) thumbs[s.id] = URL.createObjectURL(blob)
  }
}

async function selectProject(id) {
  currentId.value = id
  await setSetting('lastProjectId', id)
  await loadScenes()
}

onMounted(async () => {
  profiles.value = await listProfiles()
  try {
    await ensureDefaultAssets()
    await removeCafeProjects()
    await fixCoffeeShopGrid()
    await ensureCoffeeLayoutScene()
    await ensureCoffeeShopScene() // 先建咖啡廳，讓星耀廣告維持首頁預設專案
    await ensureStarterScene()
  } catch (err) {
    console.warn('入門場景建立失敗', err)
  }
  await refresh()
})
onBeforeUnmount(() => Object.values(thumbs).forEach((u) => u && URL.revokeObjectURL(u)))

async function newProject() {
  const name = await ui.prompt('專案名稱', '我的遊戲專案', { title: '建立專案' })
  if (!name) return
  const p = await repo.createProject({ name, profileId: 'profile-modern-iso' })
  await refresh()
  await selectProject(p.id)
}

async function renameProject(p) {
  const name = await ui.prompt('新的專案名稱', p.name, { title: '重新命名專案' })
  if (!name) return
  await repo.updateProject(p.id, { name })
  await refresh()
}

async function duplicateProject(p) {
  const name = await ui.prompt('副本名稱', `${p.name} 副本`, { title: '另存專案副本' })
  if (!name) return
  busy.value = '複製專案中…'
  const copy = await repo.duplicateProject(p.id, name)
  busy.value = ''
  await refresh()
  await selectProject(copy.id)
  ui.toast('已建立專案副本，所有場景與實體皆為新 ID', 'ok')
}

async function toggleArchive(p) {
  await repo.updateProject(p.id, { archived: !p.archived })
  await refresh()
}

async function trashProject(p) {
  const ok = await ui.confirm(`將「${p.name}」移到回收筒？可隨時還原。`, { okText: '移到回收筒', danger: true })
  if (!ok) return
  await repo.trashProject(p.id)
  currentId.value = null
  await refresh()
}

async function setProfile(e) {
  await repo.updateProject(current.value.id, { profileId: e.target.value })
  await refresh()
}

async function onCreateScene(doc) {
  showNewScene.value = false
  const rec = await repo.createScene(current.value.id, { doc })
  router.push(`/editor/${rec.id}`)
}

async function renameScene(s) {
  const name = await ui.prompt('新的場景名稱', s.name, { title: '重新命名場景' })
  if (!name) return
  await repo.renameScene(s.id, name)
  await loadScenes()
}

async function duplicateScene(s) {
  const name = await ui.prompt('副本名稱', `${s.name} 副本`, { title: '複製場景' })
  if (!name) return
  const { externalPortals } = await repo.duplicateScene(s.id, { name })
  await loadScenes()
  ui.toast('已複製場景，改動副本不會影響原場景', 'ok')
  if (externalPortals.length) {
    const names = new Map(scenes.value.map((x) => [x.id, x.name]))
    ui.alert('副本中的以下傳送點仍指向原本的目的地場景（不會自動改指副本），請確認是否需要修改：', { title: '外部傳送點檢查清單', details: externalPortals.map((p) => `${p.name || p.id} → ${names.get(p.targetSceneId) || '（不存在的場景）'}`) })
  }
}

async function saveTemplate(s) {
  const name = await ui.prompt('模板名稱', `${s.name} 模板`, { title: '存為場景模板' })
  if (!name) return
  await saveSceneTemplate(s.doc, name)
  ui.toast('已存為場景模板，可在「新增場景」選用', 'ok')
}

async function trashScene(s) {
  const impact = await repo.sceneDeletionImpact(s.id)
  const ok = await ui.confirm(`將場景「${s.name}」移到回收筒？`, {
    okText: '移到回收筒',
    danger: true,
    details: impact.portals.length ? ['以下入口將失效：', ...impact.portals] : []
  })
  if (!ok) return
  await repo.trashScene(s.id)
  await loadScenes()
}

async function restoreScene(s) {
  await repo.restoreScene(s.id)
  await loadScenes()
}

async function purgeScene(s) {
  const ok = await ui.confirm(`永久刪除「${s.name}」？此動作無法復原，快照也會一併刪除。`, { okText: '永久刪除', danger: true })
  if (!ok) return
  await repo.purgeScene(s.id)
  await loadScenes()
}

async function restoreProject(p) {
  await repo.restoreProject(p.id)
  await refresh()
}

async function purgeProject(p) {
  const ok = await ui.confirm(`永久刪除專案「${p.name}」與其所有場景？`, { okText: '永久刪除', danger: true })
  if (!ok) return
  await repo.purgeProject(p.id)
  await refresh()
}

async function backupProject() {
  busy.value = '打包專案備份…'
  try {
    const { blob, missing, sceneCount, assetCount } = await exportProjectZip(current.value.id)
    downloadBlob(blob, `${safeFileName(current.value.name)}.project.zip`)
    ui.toast(`已匯出專案備份：${sceneCount} 個場景、${assetCount} 項素材`, 'ok')
    if (missing.length) ui.alert(`有 ${missing.length} 張圖檔在本機遺失，未包含在備份中。`)
  } catch (err) {
    ui.alert(`匯出失敗：${err.message}`)
  } finally {
    busy.value = ''
  }
}

async function backupWorkspace() {
  busy.value = '打包工作區備份…'
  try {
    const r = await exportWorkspaceZip()
    downloadBlob(r.blob, `scene-studio-workspace-${new Date().toISOString().slice(0, 10)}.workspace.zip`)
    ui.alert(`已匯出工作區備份：${r.projectCount} 個專案、${r.sceneCount} 個場景、${r.assetCount} 項素材。\n快照與回收筒內容預設不包含。`, { title: '工作區備份完成' })
  } catch (err) {
    ui.alert(`匯出失敗：${err.message}`)
  } finally {
    busy.value = ''
  }
}

async function onZipPicked(e) {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  busy.value = '匯入中…'
  try {
    const r = await importBackupZip(file, { onProgress: (s) => (busy.value = `匯入中：${s}`) })
    await assets.load()
    await refresh()
    if (r.projects[0]) await selectProject(r.projects[0].id)
    ui.alert(`匯入完成（新增為副本）：\n專案 ${r.projects.length} 個、場景 ${r.sceneCount} 個\n新增素材 ${r.assetsAdded} 項、沿用既有 ${r.assetsReused} 項、預製物件 ${r.prefabCount} 個`, {
      title: '匯入完成',
      details: r.warnings
    })
  } catch (err) {
    ui.alert(`${err.message}`, { title: '匯入失敗（原有資料未變更）', details: err.details || [] })
  } finally {
    busy.value = ''
  }
}

async function onJsonPicked(e) {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file || !current.value) return
  try {
    const { doc, missing } = await importSceneJson(await file.text(), current.value.id)
    const rec = await repo.createScene(current.value.id, { doc })
    await loadScenes()
    if (missing.length) {
      await ui.alert(`此 JSON 不含圖檔，有 ${missing.length} 個物件找不到素材，將以醒目的缺圖佔位圖顯示。可在編輯器中選取後「重新連結」素材。`, { title: '缺少圖檔' })
    }
    router.push(`/editor/${rec.id}`)
  } catch (err) {
    ui.alert(err.message, { title: '無法開啟 JSON', details: err.details || [] })
  }
}

async function loadDemo() {
  busy.value = '建立示範專案…'
  try {
    const p = await seedDemo((s) => (busy.value = s))
    await assets.load()
    await refresh()
    await selectProject(p.id)
    ui.toast('示範專案已建立！點「廣告公司大廳」開始體驗', 'ok', 6000)
  } catch (err) {
    ui.alert(`建立示範失敗：${err.message}`)
  } finally {
    busy.value = ''
  }
}

async function removeDemo() {
  const ok = await ui.confirm('清除示範專案、示範預製物件，以及未被你的專案引用的示範素材？', { okText: '清除', danger: true })
  if (!ok) return
  const { kept } = await clearDemo()
  await assets.load()
  currentId.value = null
  await refresh()
  ui.toast(kept.length ? `已清除；${kept.length} 項示範素材仍被你的專案使用而保留` : '示範資料已清除', 'ok')
}

async function clearThumbCache() {
  await clearThumbnails()
  assets.releaseThumbs()
  ui.toast('已清除縮圖快取（原圖保留，需要時自動重建）', 'ok')
  estimate.value = await storageEstimate()
}

function fmtBytes(n) {
  if (n > 1073741824) return (n / 1073741824).toFixed(2) + ' GB'
  return (n / 1048576).toFixed(1) + ' MB'
}
function fmtDate(s) {
  return s ? new Date(s).toLocaleString('zh-TW', { hour12: false }) : ''
}
</script>

<template>
  <div class="home">
    <aside class="projects panel">
      <div class="row head">
        <h3>專案</h3>
        <span class="spacer" />
        <button class="primary small" data-testid="new-project" @click="newProject">＋ 建立</button>
      </div>
      <div class="list scroll">
        <button v-for="p in visibleProjects" :key="p.id" class="proj" :class="{ active: p.id === currentId }" @click="selectProject(p.id)">
          <span class="grow name">{{ p.name }}</span>
          <span v-if="p.archived" class="badge">封存</span>
          <span v-if="p.isDemo" class="badge ok">示範</span>
        </button>
        <div v-if="!visibleProjects.length" class="empty">尚無專案</div>
      </div>
      <label class="faint archived"><input v-model="showArchived" type="checkbox" /> 顯示封存專案</label>
      <div class="col tools">
        <button @click="zipInput.click()">📦 匯入 ZIP 備份</button>
        <input ref="zipInput" type="file" accept=".zip" hidden data-testid="zip-input" @change="onZipPicked" />
        <button @click="backupWorkspace">💾 工作區完整備份</button>
        <button v-if="!demoSeeded" class="primary" data-testid="load-demo" @click="loadDemo">✨ 建立示範專案</button>
        <button v-else @click="removeDemo">🧹 清除示範資料</button>
      </div>
      <div v-if="trashProjects.length" class="trash">
        <div class="section-title">回收筒（專案）</div>
        <div v-for="p in trashProjects" :key="p.id" class="row trash-row">
          <span class="grow">{{ p.name }}</span>
          <button class="small" @click="restoreProject(p)">還原</button>
          <button class="small danger" @click="purgeProject(p)">刪除</button>
        </div>
      </div>
    </aside>

    <section class="content page">
      <div v-if="busy" class="busy">⏳ {{ busy }}</div>
      <template v-if="current">
        <div class="row proj-head">
          <h2>{{ current.name }}</h2>
          <span class="faint">建立於 {{ fmtDate(current.createdAt) }}</span>
          <span class="spacer" />
          <label class="faint">美術規格</label>
          <select :value="current.profileId || ''" @change="setProfile">
            <option value="">（未指定）</option>
            <option v-for="p in profiles" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
          <button @click="renameProject(current)">改名</button>
          <button @click="duplicateProject(current)">另存副本</button>
          <button @click="toggleArchive(current)">{{ current.archived ? '取消封存' : '封存' }}</button>
          <button @click="backupProject">⬇ 專案備份 ZIP</button>
          <button class="danger" @click="trashProject(current)">刪除</button>
        </div>
        <div class="row" style="margin: 14px 0">
          <button class="primary" data-testid="new-scene" @click="showNewScene = true">＋ 新增場景</button>
          <button @click="jsonInput.click()">開啟場景 JSON</button>
          <input ref="jsonInput" type="file" accept=".json,application/json" hidden @change="onJsonPicked" />
        </div>
        <div class="scenes">
          <div v-for="s in scenes" :key="s.id" class="scene card" data-testid="scene-card">
            <button class="thumb checker" :title="`開啟 ${s.name}`" @click="router.push(`/editor/${s.id}`)">
              <img v-if="thumbs[s.id]" :src="thumbs[s.id]" alt="" />
              <span v-else class="faint">{{ s.doc.size[0] }}×{{ s.doc.size[1] }}<br />（編輯器中可設定縮圖）</span>
            </button>
            <div class="row">
              <strong class="grow ellipsis">{{ s.name }}</strong>
              <span class="faint">{{ s.doc.objects.length }} 件</span>
            </div>
            <div class="faint">更新 {{ fmtDate(s.updatedAt) }}</div>
            <div class="row wrap actions">
              <button class="small primary" @click="router.push(`/editor/${s.id}`)">開啟</button>
              <button class="small" @click="renameScene(s)">改名</button>
              <button class="small" @click="duplicateScene(s)">複製</button>
              <button class="small" @click="saveTemplate(s)">存為模板</button>
              <button class="small danger" @click="trashScene(s)">刪除</button>
            </div>
          </div>
          <div v-if="!scenes.length" class="empty">這個專案還沒有場景，點「新增場景」開始。</div>
        </div>
        <div v-if="trashScenes.length" class="trash">
          <div class="section-title">回收筒（場景）</div>
          <div v-for="s in trashScenes" :key="s.id" class="row trash-row">
            <span class="grow">{{ s.name }}</span>
            <span class="faint">刪除於 {{ fmtDate(s.deletedAt) }}</span>
            <button class="small" @click="restoreScene(s)">還原</button>
            <button class="small danger" @click="purgeScene(s)">永久刪除</button>
          </div>
        </div>
      </template>
      <div v-else class="welcome card">
        <h2>歡迎使用 SceneStudio</h2>
        <p class="muted">一次匯入、一處校準、多場景重用。建議第一次使用：</p>
        <ol class="muted">
          <li>點左側「建立示範專案」→ 開啟「廣告公司大廳」</li>
          <li>從左側素材面板拖入接待櫃檯，對齊地板，切換方向</li>
          <li>放上電腦 → 框選兩者 → 「存為預製物件」命名「接待區 A」</li>
          <li>另開新場景拖入整組 → 匯出還原包</li>
        </ol>
        <p class="muted">或直接「建立專案」，到「素材庫」匯入你自己的 PNG／WebP／JPEG。</p>
      </div>

      <div class="storage card">
        <div class="row">
          <strong>本機儲存</strong>
          <span v-if="estimate" class="muted">已使用 {{ fmtBytes(estimate.usage) }} / 可用約 {{ fmtBytes(estimate.quota) }}</span>
          <span class="spacer" />
          <button class="small" @click="clearThumbCache">清除縮圖快取</button>
        </div>
        <p class="faint">⚠ 所有資料存放在此瀏覽器的 IndexedDB（{{ 'http://127.0.0.1:5173' }}）。清除網站資料可能使資料消失，請定期匯出「工作區完整備份」。換瀏覽器或換電腦時，用 ZIP 備份移轉。</p>
      </div>
    </section>
    <NewSceneDialog v-if="showNewScene" :project-id="current.id" :profile-id="current.profileId" @close="showNewScene = false" @create="onCreateScene" />
  </div>
</template>

<style scoped>
.home { display: flex; flex: 1; min-height: 0; }
.projects { width: 280px; margin: 12px; display: flex; flex-direction: column; padding: 10px; gap: 8px; }
.head { padding: 2px 2px 6px; border-bottom: 1px solid var(--line); }
.list { flex: 1; display: flex; flex-direction: column; gap: 3px; }
.proj { justify-content: flex-start; background: transparent; border-color: transparent; }
.proj.active { background: var(--accent-soft); border-color: var(--accent); }
.name { text-align: left; overflow: hidden; text-overflow: ellipsis; }
.tools button { justify-content: center; }
.content { flex: 1; }
.proj-head { flex-wrap: wrap; }
.scenes { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 14px; }
.scene { display: flex; flex-direction: column; gap: 6px; }
.thumb { height: 150px; justify-content: center; padding: 0; overflow: hidden; }
.thumb img { max-width: 100%; max-height: 100%; object-fit: contain; }
.ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.actions { gap: 4px; }
.trash { margin-top: 16px; }
.trash-row { padding: 4px 0; border-bottom: 1px solid var(--line); }
.storage { margin-top: 24px; }
.busy { position: sticky; top: 0; background: var(--accent-soft); padding: 8px 12px; border-radius: 6px; margin-bottom: 10px; z-index: 5; }
.welcome { max-width: 680px; line-height: 1.8; }
.archived { padding: 0 4px; }
</style>
