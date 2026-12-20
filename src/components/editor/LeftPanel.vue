<script setup>
import { ref, onMounted, computed, reactive, onBeforeUnmount } from 'vue'
import { useAssetStore } from '../../stores/assets.js'
import { useEditorStore } from '../../stores/editor.js'
import { listPrefabs, getThumb, deletePrefab } from '../../storage/prefabRepo.js'
import { useUiStore } from '../../stores/ui.js'
import AssetFilterBar from '../AssetFilterBar.vue'
import VirtualAssetGrid from '../VirtualAssetGrid.vue'
import ImportDialog from '../ImportDialog.vue'

const emit = defineEmits(['add-center', 'add-prefab-center'])
const assets = useAssetStore()
const editor = useEditorStore()
const ui = useUiStore()
const tab = ref('assets')
const showFilters = ref(false)
const TOP_LABELS = { 都市: '現代都市', 武俠: '古風武俠', 共用: '共用素材' }
// 只列出實際有素材的分類
const usedCats = computed(() => [...new Set(assets.list.filter((a) => !a.archived).map((a) => a.category).filter(Boolean))])
const tops = computed(() => [...new Set(usedCats.value.map((c) => c.split('/')[0]).filter((c) => c && c !== '未分類'))].sort())
const top = computed(() => (assets.filters.category || '').split('/')[0])
const sub = computed(() => (assets.filters.category || '').split('/')[1] || '')
// 標籤列：選了大類時列出其子類；未選時列出大類
const chips = computed(() => {
  if (!top.value) return tops.value.map((t) => ({ value: t, label: TOP_LABELS[t] || t }))
  const subs = new Set(usedCats.value.filter((c) => c.startsWith(top.value + '/')).map((c) => c.split('/')[1]))
  return [...subs].filter(Boolean).map((x) => ({ value: `${top.value}/${x}`, label: x }))
})
function setTop(v) {
  assets.filters.category = v
}
function setChip(v) {
  assets.filters.category = v
}
const activeChip = computed(() => assets.filters.category)
const extraFilters = computed(() => ['style', 'direction', 'quick'].filter((k) => assets.filters[k]).length)
const showImport = ref(false)
const prefabs = ref([])
const prefabThumbs = reactive({})
const prefabKeyword = ref('')

async function loadPrefabs() {
  prefabs.value = await listPrefabs('prefab')
  for (const p of prefabs.value) {
    if (p.thumbHash && !prefabThumbs[p.thumbHash]) {
      const b = await getThumb(p.thumbHash)
      if (b) prefabThumbs[p.thumbHash] = URL.createObjectURL(b)
    }
  }
}
onMounted(loadPrefabs)
onBeforeUnmount(() => Object.values(prefabThumbs).forEach((u) => URL.revokeObjectURL(u)))
defineExpose({ loadPrefabs, showPrefabs: () => (tab.value = 'prefabs') })

const filteredPrefabs = computed(() => {
  const k = prefabKeyword.value.trim().toLowerCase()
  return prefabs.value.filter((p) => !k || `${p.name} ${p.category}`.toLowerCase().includes(k))
})

function onAssetDrag(a) {
  window.__sceneDragAsset = a.id
}
function onPrefabDrag(e, p) {
  e.dataTransfer.setData('application/x-scene-prefab', p.id)
  e.dataTransfer.effectAllowed = 'copy'
  window.__sceneDragAsset = null
}
async function removePrefab(p) {
  const ok = await ui.confirm(`從預製庫刪除「${p.name}」？已放在場景中的副本不受影響。`, { danger: true, okText: '刪除' })
  if (!ok) return
  await deletePrefab(p.id)
  await loadPrefabs()
}
function onImported() {
  assets.load()
}
</script>

<template>
  <div class="left">
    <div class="tabs">
      <button :class="{ active: tab === 'assets' }" @click="tab = 'assets'">素材庫</button>
      <button :class="{ active: tab === 'prefabs' }" data-testid="tab-prefabs" @click="tab = 'prefabs'; loadPrefabs()">預製物件（{{ prefabs.length }}）</button>
    </div>
    <template v-if="tab === 'assets'">
      <div class="pad col">
        <div class="search">
          <span class="s-icon">⌕</span>
          <input v-model="assets.filters.keyword" type="search" placeholder="搜尋素材" aria-label="搜尋素材" data-testid="asset-search" />
        </div>
        <div class="row">
          <select class="grow top-select" :value="top" aria-label="素材大類" @change="setTop($event.target.value)">
            <option value="">🗂 全部素材</option>
            <option v-for="t in tops" :key="t" :value="t">🗂 {{ TOP_LABELS[t] || t }}</option>
          </select>
          <button class="icon" :class="{ active: showFilters || extraFilters }" title="更多篩選：風格、方向、收藏、最近使用…" @click="showFilters = !showFilters">⚲{{ extraFilters ? ' ' + extraFilters : '' }}</button>
        </div>
        <div class="chips">
          <button class="chip" :class="{ on: activeChip === top }" @click="setChip(top)">全部</button>
          <button v-for="c in chips" :key="c.value" class="chip" :class="{ on: activeChip === c.value }" @click="setChip(c.value)">{{ c.label }}</button>
        </div>
        <AssetFilterBar v-if="showFilters" compact hide-search />
      </div>
      <VirtualAssetGrid :items="assets.filtered" :columns="3" draggable @dragstart-asset="onAssetDrag" @open="(a) => emit('add-center', a)" @favorite="(a) => assets.toggleFavorite(a.id)" />
      <div class="pad bottom">
        <button class="import-btn" data-testid="editor-import" title="拖曳素材到畫布放置；雙擊放到畫面中央" @click="showImport = true">＋ 匯入素材</button>
      </div>
    </template>
    <template v-else>
      <div class="pad">
        <input v-model="prefabKeyword" type="search" placeholder="🔍 搜尋預製物件" style="width: 100%" />
      </div>
      <div class="prefabs scroll">
        <div
          v-for="p in filteredPrefabs"
          :key="p.id"
          class="prefab"
          draggable="true"
          tabindex="0"
          data-testid="prefab-item"
          :title="`拖曳到畫布套用；雙擊放到畫面中央\n${p.children.length} 個子件，第 ${p.version} 版`"
          @dragstart="onPrefabDrag($event, p)"
          @dblclick="emit('add-prefab-center', p)"
          @keydown.enter="emit('add-prefab-center', p)"
        >
          <div class="pthumb checker"><img v-if="prefabThumbs[p.thumbHash]" :src="prefabThumbs[p.thumbHash]" alt="" draggable="false" /></div>
          <div class="grow pinfo">
            <div class="pname">{{ p.name }}</div>
            <div class="faint">{{ p.category }} · {{ p.children.length }} 件 · v{{ p.version }}</div>
          </div>
          <button class="icon small" title="刪除" @click.stop="removePrefab(p)">🗑</button>
        </div>
        <div v-if="!filteredPrefabs.length" class="empty">尚無預製物件。選取多個物件後按「存為預製物件」。</div>
      </div>
    </template>
    <ImportDialog v-if="showImport" @close="showImport = false" @done="onImported" />
  </div>
</template>

<style scoped>
.left { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.pad { padding: 8px; }
.search { position: relative; }
.search input { width: 100%; padding-left: 28px; height: 34px; border-radius: 8px; }
.s-icon { position: absolute; left: 9px; top: 6px; color: var(--text-3); font-size: 16px; }
.top-select { height: 34px; border-radius: 8px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { border-radius: 999px; padding: 3px 14px; font-size: 13px; background: transparent; border: 1px solid var(--line); }
.chip.on { background: var(--accent); border-color: var(--accent); color: #062a20; font-weight: 600; }
.bottom { border-top: 1px solid var(--line); }
.import-btn { width: 100%; justify-content: center; border: 1px solid var(--accent); color: var(--accent); background: transparent; height: 36px; border-radius: 8px; font-size: 14px; }
.import-btn:hover { background: var(--accent-soft) !important; }
.prefabs { flex: 1; padding: 6px; display: flex; flex-direction: column; gap: 6px; }
.prefab { display: flex; gap: 8px; align-items: center; padding: 6px; border: 1px solid var(--line); border-radius: 6px; cursor: grab; background: var(--bg-3); }
.prefab:hover { border-color: var(--accent); }
.pthumb { width: 64px; height: 52px; border-radius: 4px; display: flex; align-items: center; justify-content: center; overflow: hidden; flex-shrink: 0; }
.pthumb img { max-width: 100%; max-height: 100%; }
.pname { font-weight: 600; }
.pinfo { min-width: 0; }
</style>
