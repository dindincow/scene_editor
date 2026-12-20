<script setup>
import { computed } from 'vue'
import { useAssetStore } from '../stores/assets.js'
import { DIRECTIONS, DIRECTION_LABELS } from '../core/transform.js'

defineProps({ compact: Boolean, hideSearch: Boolean })
const assets = useAssetStore()
const f = assets.filters
const catOptions = computed(() => {
  const set = new Set()
  for (const c of assets.categories) {
    const parts = c.split('/')
    for (let i = 1; i <= parts.length; i++) set.add(parts.slice(0, i).join('/'))
  }
  return [...set].sort()
})
const quick = [
  ['', '全部'],
  ['favorite', '★ 收藏'],
  ['recent', '最近使用'],
  ['project', '目前專案用過'],
  ['unused', '未使用'],
  ['missingDir', '缺少方向'],
  ['calibrate', '待校準'],
  ['license', '待確認授權'],
  ['missingImage', '缺圖']
]
function reset() {
  Object.assign(f, { keyword: '', category: '', style: '', direction: '', license: '', quick: '' })
}
</script>

<template>
  <div class="filters" :class="{ compact }">
    <input v-if="!hideSearch" v-model="f.keyword" type="search" placeholder="🔍 搜尋名稱、檔名、別名、標籤" aria-label="搜尋素材" data-testid="asset-search" />
    <div class="row wrap">
      <select v-model="f.category" aria-label="分類" class="grow">
        <option value="">全部分類</option>
        <option v-for="c in catOptions" :key="c" :value="c">{{ '　'.repeat(c.split('/').length - 1) + c.split('/').pop() }}</option>
      </select>
      <select v-model="f.style" aria-label="風格" class="grow">
        <option value="">全部風格</option>
        <option v-for="s in assets.styles" :key="s" :value="s">{{ s }}</option>
      </select>
      <select v-model="f.direction" aria-label="方向" class="grow">
        <option value="">全部方向</option>
        <option v-for="d in DIRECTIONS" :key="d" :value="d">{{ DIRECTION_LABELS[d] }}</option>
      </select>
      <select v-if="!compact" v-model="f.license" aria-label="授權" class="grow">
        <option value="">全部授權</option>
        <option value="commercial">可商用</option>
        <option value="nocommercial">不可商用</option>
        <option value="unknown">待確認</option>
      </select>
    </div>
    <div class="row wrap chips">
      <button v-for="[k, label] in quick" :key="k" class="small" :class="{ active: f.quick === k }" @click="f.quick = k">{{ label }}</button>
      <span class="spacer" />
      <select v-model="f.sort" aria-label="排序" class="small-select">
        <option value="recent">最新匯入</option>
        <option value="name">名稱</option>
        <option value="usage">使用次數</option>
        <option value="recentUsed">最近使用</option>
      </select>
      <button class="small" title="清除篩選" @click="reset">清除</button>
    </div>
  </div>
</template>

<style scoped>
.filters { display: flex; flex-direction: column; gap: 6px; }
.filters input[type='search'] { width: 100%; }
.chips { gap: 3px; }
.compact .chips button { font-size: 11px; padding: 1px 5px; }
.compact select { font-size: 12px; padding: 3px 2px; flex-basis: 30%; }
.small-select { font-size: 12px; padding: 2px 4px; }
</style>
