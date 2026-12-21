<script setup>
// 虛擬化素材格：只渲染可視範圍內的列，支援上千筆索引
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useAssetStore } from '../stores/assets.js'
import { actionsOf } from '../core/transform.js'

const props = defineProps({
  items: { type: Array, required: true },
  size: { type: Number, default: 96 },
  selected: { type: Array, default: () => [] },
  draggable: { type: Boolean, default: false },
  columns: { type: Number, default: 0 } // 指定欄數時以卡片樣式填滿寬度
})
const emit = defineEmits(['pick', 'open', 'dragstart-asset', 'favorite'])
const assets = useAssetStore()
const el = ref(null)
const scrollTop = ref(0)
const width = ref(300)
const height = ref(400)
let ro

const tileSize = computed(() => (props.columns ? Math.max(48, Math.floor((width.value - 8) / props.columns) - 8) : props.size))
const cell = computed(() => tileSize.value + (props.columns ? 38 : 30))
const cols = computed(() => (props.columns ? props.columns : Math.max(1, Math.floor((width.value - 8) / (props.size + 8)))))
const rows = computed(() => Math.ceil(props.items.length / cols.value))
const firstRow = computed(() => Math.max(0, Math.floor(scrollTop.value / cell.value) - 2))
const lastRow = computed(() => Math.min(rows.value, Math.ceil((scrollTop.value + height.value) / cell.value) + 2))
const visible = computed(() => {
  const out = []
  for (let r = firstRow.value; r < lastRow.value; r++) {
    for (let c = 0; c < cols.value; c++) {
      const i = r * cols.value + c
      if (i < props.items.length) out.push({ item: props.items[i], top: r * cell.value, left: c * (tileSize.value + 8) + 4 })
    }
  }
  return out
})

onMounted(() => {
  ro = new ResizeObserver(() => {
    width.value = el.value.clientWidth
    height.value = el.value.clientHeight
  })
  ro.observe(el.value)
})
onBeforeUnmount(() => ro?.disconnect())

function thumbOf(a) {
  const v = a.variants[a.defaultVariant] || Object.values(a.variants)[0]
  return assets.thumbUrl(v?.hash)
}
function onDragStart(e, a) {
  e.dataTransfer.setData('application/x-scene-asset', a.id)
  e.dataTransfer.effectAllowed = 'copy'
  emit('dragstart-asset', a)
}
</script>

<template>
  <div ref="el" class="vgrid" data-testid="asset-grid" @scroll="scrollTop = $event.target.scrollTop">
    <div :style="{ height: rows * cell + 'px', position: 'relative' }">
      <div
        v-for="v in visible"
        :key="v.item.id"
        class="tile"
        :class="{ sel: selected.includes(v.item.id), archived: v.item.archived, card: columns > 0 }"
        :style="{ top: v.top + 'px', left: v.left + 'px', width: tileSize + 'px' }"
        :draggable="draggable"
        :title="`${v.item.name}（${Object.keys(v.item.variants).join('、')}）${draggable ? '\n拖曳到畫布放置，雙擊放到畫面中央' : ''}`"
        tabindex="0"
        data-testid="asset-tile"
        @dragstart="onDragStart($event, v.item)"
        @click="emit('pick', v.item, $event)"
        @dblclick="emit('open', v.item)"
        @keydown.enter="emit('open', v.item)"
      >
        <div class="img" :class="{ checker: !columns }" :style="{ height: (columns ? tileSize - 6 : tileSize) + 'px' }">
          <img v-if="thumbOf(v.item)" :src="thumbOf(v.item)" alt="" draggable="false" />
          <span v-else-if="thumbOf(v.item) === null" class="missing">⚠ 缺圖</span>
          <span class="fav" :class="{ on: v.item.favorite }" role="button" :aria-label="v.item.favorite ? '取消收藏' : '收藏'" @click.stop="emit('favorite', v.item)">★</span>
          <span v-if="Object.keys(v.item.variants).length > 1" class="dirs">{{ actionsOf(v.item.variants).length > 1 ? `${actionsOf(v.item.variants).length} 動作` : `${Object.keys(v.item.variants).length} 向` }}</span>
        </div>
        <div class="label">{{ v.item.name }}</div>
      </div>
    </div>
    <div v-if="!items.length" class="empty">沒有符合條件的素材</div>
  </div>
</template>

<style scoped>
.vgrid { overflow-y: auto; overflow-x: hidden; flex: 1; min-height: 0; position: relative; }
.tile { position: absolute; cursor: pointer; border-radius: 6px; border: 2px solid transparent; }
.tile.sel { border-color: var(--accent); background: var(--accent-soft); }
.tile.archived { opacity: 0.45; }
.img { border-radius: 4px; display: flex; align-items: center; justify-content: center; overflow: hidden; position: relative; }
.img img { max-width: 100%; max-height: 100%; object-fit: contain; pointer-events: none; }
.label { font-size: 11px; height: 22px; line-height: 22px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: center; color: var(--text-2); }
.fav { position: absolute; top: 2px; right: 4px; color: rgba(255,255,255,.35); font-size: 15px; text-shadow: 0 0 3px #000; }
.fav.on { color: #facc15; }
.dirs { position: absolute; bottom: 2px; left: 3px; font-size: 10px; background: rgba(0,0,0,.7); padding: 0 4px; border-radius: 3px; }
.missing { color: #fca5a5; font-size: 12px; }
.tile.card { background: var(--bg-3); border: 1px solid var(--line); border-radius: 10px; padding: 3px 3px 0; }
.tile.card:hover { border-color: #4b5563; background: var(--bg-4); }
.tile.card.sel, .tile.card:focus-visible { border: 2px solid var(--accent); }
.tile.card .img { background: radial-gradient(circle at 50% 60%, #333944 0%, #262a31 70%); border-radius: 8px; padding: 4px; }
.tile.card .label { font-size: 12px; color: var(--text); height: 26px; line-height: 26px; }
</style>
