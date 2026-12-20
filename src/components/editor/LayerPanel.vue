<script setup>
// 圖層清單：一件物件一列（上面的蓋在下面的上面），可拖曳調整前後；圖層群組設定收在「進階」
import { computed, ref } from 'vue'
import { useEditorStore } from '../../stores/editor.js'
import { useAssetStore } from '../../stores/assets.js'
import { useUiStore } from '../../stores/ui.js'
import { drawOrder } from '../../core/sort.js'

const props = defineProps({ compact: Boolean })
const editor = useEditorStore()
const assets = useAssetStore()
const ui = useUiStore()
const showAdvanced = ref(false)
const dragId = ref(null)
const dropHint = ref(null) // { id, above }

const rows = computed(() => {
  editor.tick
  const list = []
  const groups = drawOrder(editor.doc)
  for (let gi = groups.length - 1; gi >= 0; gi--) {
    const { layer, objects } = groups[gi]
    for (let i = objects.length - 1; i >= 0; i--) list.push({ o: objects[i], layer })
  }
  return list
})
const layersTopFirst = computed(() => (editor.tick, [...editor.doc.layers].sort((a, b) => b.order - a.order)))
const bg = computed(() => (editor.tick, editor.doc.background))
const bgName = computed(() => (bg.value ? assets.byId.get(bg.value.assetId)?.name || '背景圖' : ''))
const npcCount = computed(() => (editor.tick, editor.doc.npcs?.length || 0))
const groupName = (id) => editor.doc.groups.find((g) => g.id === id)?.name || '群組'

function thumb(ref) {
  const info = assets.resolveRef(ref)
  return info && !info.missing ? assets.thumbUrl(info.hash) : ''
}
function label(o) {
  return o.name || assets.byId.get(o.assetId)?.name || '物件'
}
function pick(o, e) {
  if (e.shiftKey || e.ctrlKey || e.metaKey) {
    editor.selection = editor.selection.includes(o.id) ? editor.selection.filter((x) => x !== o.id) : [...editor.selection, o.id]
  } else editor.selection = [o.id]
}
function layerTag(layer) {
  return layer.role === 'world' ? '' : layer.name
}

// ---------- 拖曳排序 ----------
function onDragStart(e, o) {
  dragId.value = o.id
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData('text/plain', o.id)
}
function onDragOver(e, o) {
  if (!dragId.value) return
  e.preventDefault()
  const r = e.currentTarget.getBoundingClientRect()
  dropHint.value = { id: o.id, above: e.clientY < r.top + r.height / 2 }
}
function onDrop(e, o) {
  e.preventDefault()
  const id = dragId.value
  const hint = dropHint.value
  dragId.value = null
  dropHint.value = null
  if (!id || !hint || id === o.id) return
  // 清單上方 = 畫面前方
  editor.placeRelative(id, o.id, hint.above)
  editor.selection = [id]
}
function onDragEnd() {
  dragId.value = null
  dropHint.value = null
}

// ---------- 進階：圖層群組 ----------
async function rename(l) {
  const name = await ui.prompt('圖層群組名稱', l.name)
  if (name) editor.updateLayer(l.id, { name }, '重新命名圖層')
}
async function addLayer() {
  const name = await ui.prompt('新圖層群組名稱', '新圖層')
  if (name) editor.addLayer(name)
}
async function removeLayer(l) {
  const ok = await ui.confirm(`刪除圖層群組「${l.name}」？其中的物件會移到其他群組。`, { danger: true, okText: '刪除' })
  if (ok) editor.deleteLayer(l.id)
}
const countIn = (l) => editor.doc.objects.filter((o) => o.layerId === l.id).length
</script>

<template>
  <div class="layers">
    <div v-if="!props.compact" class="row">
      <h4 class="grow">圖層</h4>
      <span class="faint">{{ rows.length }} 件</span>
    </div>
    <p v-if="!props.compact" class="faint">一件物件一列，<b>越上面越靠前</b>（會蓋住下面的）。拖曳列可調整前後；點一下選取（被遮住或鎖定的也選得到）。</p>

    <ul class="objs" :class="{ compact: props.compact }" data-testid="layer-list">
      <li
        v-for="{ o, layer } in rows"
        :key="o.id"
        :class="{ sel: editor.selection.includes(o.id), hidden: o.visible === false || layer.visible === false, 'drop-above': dropHint?.id === o.id && dropHint.above, 'drop-below': dropHint?.id === o.id && !dropHint.above }"
        draggable="true"
        data-testid="layer-row"
        @click="pick(o, $event)"
        @dragstart="onDragStart($event, o)"
        @dragover="onDragOver($event, o)"
        @drop="onDrop($event, o)"
        @dragend="onDragEnd"
      >
        <span class="grip" title="拖曳調整前後">⋮⋮</span>
        <span class="th"><img v-if="thumb(o)" :src="thumb(o)" alt="" /></span>
        <span class="grow oname" :title="label(o)">{{ label(o) }}</span>
        <span v-if="layerTag(layer)" class="badge" :title="`位於「${layer.name}」群組`">{{ layerTag(layer) }}</span>
        <span v-if="o.groupId" class="badge" :title="groupName(o.groupId)">組</span>
        <span v-if="assets.resolveRef(o).missing" class="badge danger">缺圖</span>
        <button class="icon tiny" :title="o.visible === false ? '顯示' : '隱藏'" @click.stop="editor.toggleFlag([o.id], 'visible')">{{ o.visible === false ? '🙈' : '👁' }}</button>
        <button class="icon tiny" :title="o.locked ? '解鎖' : '鎖定'" @click.stop="editor.toggleFlag([o.id], 'locked')">{{ o.locked ? '🔒' : '🔓' }}</button>
      </li>
      <li v-if="!rows.length" class="empty-row">還沒有物件：從左側把家具拖到畫布上</li>
      <li v-if="bg" class="bg-row" title="背景固定在最底層；更換、縮放、透明度請到「屬性」頁籤（不選物件時）">
        <span class="grip" />
        <span class="th"><img v-if="thumb(bg)" :src="thumb(bg)" alt="" /></span>
        <span class="grow oname">背景：{{ bgName }}</span>
        <button class="icon tiny" :title="bg.visible === false ? '顯示背景' : '隱藏背景'" @click.stop="editor.updateBackground({ visible: bg.visible === false }, '切換背景顯示')">{{ bg.visible === false ? '🙈' : '👁' }}</button>
        <button class="icon tiny" :title="bg.locked ? '解鎖背景' : '鎖定背景'" @click.stop="editor.updateBackground({ locked: !bg.locked }, bg.locked ? '解鎖背景' : '鎖定背景')">{{ bg.locked ? '🔒' : '🔓' }}</button>
      </li>
      <li v-else class="empty-row">（沒有背景：把底圖拖進畫布即可設為背景）</li>
    </ul>
    <p v-if="npcCount" class="faint">另有 {{ npcCount }} 個 NPC，請在「遊戲」頁籤管理。</p>

    <div v-if="!props.compact" class="tip faint">
      💡 「世界物件」裡的家具會依<b>腳底位置自動</b>決定前後（越靠下越靠前），角色走動時才遮得對。手動拖曳調整只改「深度偏移」，不會移動家具。
    </div>

    <button v-if="!props.compact" class="adv-toggle" @click="showAdvanced = !showAdvanced">{{ showAdvanced ? '▾' : '▸' }} 進階：圖層群組（地面、世界物件、前景…）</button>
    <div v-if="showAdvanced && !props.compact" class="adv">
      <p class="faint">群組決定大分層：地毯放「地面」永遠在下；吊燈、前景植物放「前景」永遠在上。在屬性欄的「圖層」可把物件換群組。</p>
      <div v-for="l in layersTopFirst" :key="l.id" class="layer-head row">
        <span class="grow lname" title="雙擊重新命名" @dblclick="rename(l)">{{ l.name }} <span class="faint">({{ countIn(l) }})</span></span>
        <select :value="l.sort" class="small-select" title="排序方式" @change="editor.updateLayer(l.id, { sort: $event.target.value }, '變更排序方式')">
          <option value="footY">自動深度</option>
          <option value="fixed">固定順序</option>
        </select>
        <button class="icon tiny" :title="l.visible === false ? '顯示' : '隱藏'" @click="editor.updateLayer(l.id, { visible: l.visible === false }, '切換圖層顯示')">{{ l.visible === false ? '🙈' : '👁' }}</button>
        <button class="icon tiny" :title="l.locked ? '解鎖' : '鎖定'" @click="editor.updateLayer(l.id, { locked: !l.locked }, '切換圖層鎖定')">{{ l.locked ? '🔒' : '🔓' }}</button>
        <button class="icon tiny" title="上移" @click="editor.moveLayer(l.id, 1)">▲</button>
        <button class="icon tiny" title="下移" @click="editor.moveLayer(l.id, -1)">▼</button>
        <button class="icon tiny" title="刪除" @click="removeLayer(l)">✕</button>
      </div>
      <button class="small" @click="addLayer">＋ 新增圖層群組</button>
    </div>
  </div>
</template>

<style scoped>
.layers { display: flex; flex-direction: column; gap: 6px; }
h4 { margin: 0; }
.objs { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: 6px; max-height: 52vh; overflow: auto; }
.objs li { display: flex; align-items: center; gap: 4px; padding: 3px 4px; cursor: pointer; font-size: 12px; border-bottom: 1px solid var(--line); border-top: 2px solid transparent; }
.objs li:hover { background: var(--bg-3); }
.objs li.sel { background: var(--accent-soft); }
.objs li.hidden .oname, .objs li.hidden .th { opacity: 0.4; }
.objs li.drop-above { border-top-color: var(--accent); }
.objs li.drop-below { border-bottom: 2px solid var(--accent); }
.objs.compact { max-height: 240px; }
.objs.compact li { padding: 5px 6px; font-size: 13px; }
.objs.compact .th { width: 36px; height: 30px; }
.grip { color: var(--text-3); cursor: grab; width: 12px; font-size: 10px; }
.th { width: 32px; height: 26px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; background: var(--bg-3); border-radius: 3px; }
.th img { max-width: 100%; max-height: 100%; object-fit: contain; }
.oname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bg-row { background: rgba(124, 140, 255, 0.08); cursor: default !important; }
.empty-row { color: var(--text-3); justify-content: center; cursor: default !important; padding: 8px !important; }
.tip { background: var(--bg-3); border-radius: 6px; padding: 6px 8px; line-height: 1.6; }
.adv-toggle { justify-content: flex-start; background: transparent; border: none; font-size: 12px; color: var(--text-2); padding: 4px 0; }
.adv { display: flex; flex-direction: column; gap: 4px; }
.layer-head { gap: 2px; font-size: 12px; }
.lname { font-weight: 600; }
.small-select { font-size: 11px; padding: 1px 3px; }
button.tiny { padding: 0 4px; min-width: 20px; font-size: 11px; border: none; background: transparent; }
</style>
