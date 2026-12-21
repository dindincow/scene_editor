<script setup>
import { computed, ref } from 'vue'
import { useEditorStore } from '../../stores/editor.js'
import { useAssetStore } from '../../stores/assets.js'
import { useUiStore } from '../../stores/ui.js'
import { DIRECTIONS, DIRECTION_LABELS, ACTION_LABELS, displaySize, splitVariant, joinVariant, actionsOf } from '../../core/transform.js'
import { worldToGrid } from '../../core/grid.js'
import { versionKey } from '../../storage/assetRepo.js'
import NumField from './NumField.vue'
import SceneSettings from './SceneSettings.vue'
import LayerPanel from './LayerPanel.vue'

const emit = defineEmits(['save-prefab'])
const editor = useEditorStore()
const assets = useAssetStore()
const ui = useUiStore()
const lockRatio = ref(true)
const relinkKeyword = ref('')

const objs = computed(() => editor.selectedObjects)
const one = computed(() => (objs.value.length === 1 ? objs.value[0] : null))
const ids = computed(() => objs.value.map((o) => o.id))

const version = computed(() => (one.value ? assets.versions[versionKey(one.value.assetId, one.value.revision)] : null))
const info = computed(() => (one.value ? assets.resolveRef(one.value) : null))
const asset = computed(() => (one.value ? assets.byId.get(one.value.assetId) : null))
const baseSize = computed(() => (info.value && !info.value.missing ? displaySize(info.value.variant) : [128, 128]))
const gridPos = computed(() => {
  if (!one.value || editor.doc.grid.type === 'free') return null
  return worldToGrid(editor.doc.grid, one.value.x, one.value.y)
})
const group = computed(() => (one.value?.groupId ? editor.doc.groups.find((g) => g.id === one.value.groupId) : null))
const groupsInSel = computed(() => [...new Set(objs.value.map((o) => o.groupId).filter(Boolean))])
const outdated = computed(() => objs.value.filter((o) => {
  const a = assets.byId.get(o.assetId)
  return a && a.revision !== o.revision
}))
const missing = computed(() => objs.value.filter((o) => assets.resolveRef(o).missing))
const relinkCandidates = computed(() => {
  const k = relinkKeyword.value.trim().toLowerCase()
  return assets.list.filter((a) => !a.archived && (!k || `${a.name} ${a.aliases.join(' ')}`.toLowerCase().includes(k))).slice(0, 30)
})

function set(patch, label) {
  editor.setProps(ids.value, patch, label)
}
function setWidth(w) {
  if (w <= 0) return ui.toast('寬度必須大於零', 'error')
  const sx = w / baseSize.value[0]
  set({ scale: lockRatio.value ? [sx, sx * (one.value.scale[1] / one.value.scale[0])] : [sx, one.value.scale[1]] }, '調整寬度')
}
function setHeight(h) {
  if (h <= 0) return ui.toast('高度必須大於零', 'error')
  const sy = h / baseSize.value[1]
  set({ scale: lockRatio.value ? [sy * (one.value.scale[0] / one.value.scale[1]), sy] : [one.value.scale[0], sy] }, '調整高度')
}
function setScale(i, v) {
  if (v <= 0) return ui.toast('比例必須大於零', 'error')
  const s = [...one.value.scale]
  if (lockRatio.value) {
    const r = v / s[i]
    s[0] *= r
    s[1] *= r
  } else s[i] = v
  set({ scale: s }, '調整比例')
}
function flip(axis) {
  const key = axis === 'x' ? 'flipX' : 'flipY'
  const value = !objs.value.every((o) => o[key])
  set({ [key]: value }, axis === 'x' ? '水平翻轉' : '垂直翻轉')
  if (value) ui.toast('鏡射後圖中的文字、光影方向可能相反，請確認', 'warn', 4000)
}
// 動作：單選物件時依目前方向圖的動作切換；多選只處理站立
const actions = computed(() => (one.value ? actionsOf(version.value?.variants) : []))
const curAction = computed(() => (one.value ? splitVariant(one.value.variant).action : 'stand'))
const curDir = computed(() => (one.value ? splitVariant(one.value.variant).dir : ''))
function hasVariant(d) {
  const k = joinVariant(curAction.value, d)
  if (one.value) return !!version.value?.variants?.[k]
  return objs.value.every((o) => !!assets.versions[versionKey(o.assetId, o.revision)]?.variants?.[k])
}
function setAction(a) {
  const vs = version.value?.variants || {}
  const k = joinVariant(a, curDir.value)
  const pick = vs[k] ? k : Object.keys(vs).find((x) => splitVariant(x).action === a)
  if (pick) editor.setVariant(ids.value, pick)
}
const availableDirs = computed(() => DIRECTIONS.filter((d) => {
  if (!one.value) return true
  const vs = version.value?.variants
  if (!vs) return false
  const have = Object.keys(vs).filter((k) => splitVariant(k).action === curAction.value).map((k) => splitVariant(k).dir)
  return have.includes(d) || ['NE', 'SE', 'SW', 'NW'].some((x) => have.includes(x)) && ['NE', 'SE', 'SW', 'NW'].includes(d) || ['front', 'back'].some((x) => have.includes(x)) && ['front', 'back', 'left', 'right'].includes(d)
}))
const commonOpacity = computed(() => (objs.value.length ? objs.value[0].opacity ?? 1 : 1))
const commonLayer = computed(() => {
  const l = new Set(objs.value.map((o) => o.layerId))
  return l.size === 1 ? [...l][0] : ''
})
const open = ref({ transform: true, act: true, dir: true, anchor: true, layers: true, adv: false })
const ANCHORS = [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.5, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]]
const curAnchor = computed(() => (info.value && !info.value.missing ? info.value.variant.anchor || [0.5, 1] : [0.5, 1]))
const isAnchor = (a) => Math.abs(curAnchor.value[0] - a[0]) < 0.01 && Math.abs(curAnchor.value[1] - a[1]) < 0.01
const ROTATIONS = [0, 45, 90, 135, 180, 225, 270, 315]
const OPACITIES = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1]
function thumbFor(hash) {
  return hash ? assets.thumbUrl(hash) : ''
}
const headThumb = computed(() => thumbFor(info.value && !info.value.missing ? info.value.hash : null))
function dirThumb(d) {
  const v = one.value ? version.value?.variants?.[joinVariant(curAction.value, d)] : null
  return v ? thumbFor(v.hash) : ''
}
function shortDir(d) {
  return DIRECTION_LABELS[d]
}

function renameGroup() {
  ui.prompt('群組名稱', group.value.name).then((n) => n && editor.renameGroup(group.value.id, n))
}
</script>

<template>
  <div class="props">
    <SceneSettings v-if="!objs.length" />
    <template v-else-if="one">
      <div class="head">
        <div class="head-thumb"><img v-if="headThumb" :src="headThumb" alt="" /></div>
        <div class="grow head-info">
          <input class="head-name" :value="one.name" aria-label="物件名稱" @change="set({ name: $event.target.value }, '重新命名物件')" />
          <div class="faint ellipsis">{{ asset?.name || one.assetId }} · 第 {{ one.revision }} 版</div>
          <div class="row badges">
            <span v-if="one.locked" class="badge warn">🔒 已鎖定</span>
            <span v-if="one.visible === false" class="badge">🙈 已隱藏</span>
            <span v-if="info?.missing" class="badge danger">⚠ 缺圖</span>
          </div>
        </div>
      </div>
      <div v-if="group" class="note">
        屬於群組「{{ group.name }}」{{ editor.enteredGroupId === group.id ? '（編輯子件中）' : '' }}
        <button class="small" @click="renameGroup">改名</button>
        <button class="small" @click="editor.enterGroup(one.id)">進入群組</button>
      </div>
      <div v-if="outdated.length" class="note">
        素材已有第 {{ asset?.revision }} 版。
        <button class="small" @click="editor.applyLatestRevision(ids)">套用新版</button>
      </div>

      <button class="sec" @click="open.transform = !open.transform">{{ open.transform ? '▾' : '▸' }} 變換</button>
      <div v-show="open.transform" class="sec-body">
        <div class="frow"><label>位置</label>
          <div class="pair"><span class="pfx">X</span><NumField :value="one.x" label="X 座標" :disabled="one.locked" @commit="(v) => set({ x: v }, '設定 X')" /></div>
          <div class="pair"><span class="pfx">Y</span><NumField :value="one.y" label="Y 座標" :disabled="one.locked" @commit="(v) => set({ y: v }, '設定 Y')" /></div>
        </div>
        <div class="frow"><label>尺寸</label>
          <div class="pair"><span class="pfx">W</span><NumField :value="baseSize[0] * one.scale[0]" :digits="0" label="寬度" :min="0.01" :disabled="one.locked" @commit="setWidth" /></div>
          <div class="pair"><span class="pfx">H</span><NumField :value="baseSize[1] * one.scale[1]" :digits="0" label="高度" :min="0.01" :disabled="one.locked" @commit="setHeight" /></div>
        </div>
        <div class="frow"><label>旋轉</label>
          <select class="pair-sel" :value="ROTATIONS.includes(Math.round(one.rotation)) ? Math.round(one.rotation) : 'custom'" aria-label="旋轉" :disabled="one.locked" @change="set({ rotation: Number($event.target.value) }, '旋轉')">
            <option v-for="r in ROTATIONS" :key="r" :value="r">{{ r }}°</option>
            <option v-if="!ROTATIONS.includes(Math.round(one.rotation))" value="custom" disabled>{{ Math.round(one.rotation * 10) / 10 }}°</option>
          </select>
          <label class="sub">不透明度</label>
          <select class="pair-sel" :value="OPACITIES.find((x) => Math.abs(x - one.opacity) < 0.001) ?? 'custom'" aria-label="不透明度" @change="set({ opacity: Number($event.target.value) }, '透明度')">
            <option v-for="op in OPACITIES" :key="op" :value="op">{{ Math.round(op * 100) }}%</option>
            <option v-if="!OPACITIES.some((x) => Math.abs(x - one.opacity) < 0.001)" value="custom" disabled>{{ Math.round(one.opacity * 100) }}%</option>
          </select>
        </div>
        <div v-if="gridPos" class="faint">格座標 i={{ gridPos.i.toFixed(2) }}, j={{ gridPos.j.toFixed(2) }}（錨點位置）</div>
      </div>

      <template v-if="actions.length > 1">
        <button class="sec" @click="open.act = !open.act">{{ open.act ? '▾' : '▸' }} 動作</button>
        <div v-show="open.act" class="acts">
          <button v-for="a in actions" :key="a" class="small" :class="{ active: curAction === a }" data-testid="act-btn" @click="setAction(a)">{{ ACTION_LABELS[a] || a }}</button>
        </div>
      </template>

      <template v-if="availableDirs.length">
        <button class="sec" @click="open.dir = !open.dir">{{ open.dir ? '▾' : '▸' }} 方向</button>
        <div v-show="open.dir" class="dirs">
          <button
            v-for="d in availableDirs"
            :key="d"
            class="dir"
            :class="{ on: one.variant === joinVariant(curAction, d) }"
            :disabled="!hasVariant(d)"
            :title="hasVariant(d) ? `切換為 ${DIRECTION_LABELS[d]}` : `缺少 ${DIRECTION_LABELS[d]} 方向圖（已停用）`"
            data-testid="dir-btn"
            @click="editor.setVariant(ids, joinVariant(curAction, d))"
          >
            <span class="dthumb"><img v-if="dirThumb(d)" :src="dirThumb(d)" alt="" /><span v-else class="none">⦸</span></span>
            <span class="dlabel">{{ shortDir(d) }}</span>
          </button>
        </div>
      </template>

      <button class="sec" @click="open.anchor = !open.anchor">{{ open.anchor ? '▾' : '▸' }} 錨點</button>
      <div v-show="open.anchor" class="anchor-row">
        <div class="anchor-grid" role="radiogroup" aria-label="錨點">
          <button
            v-for="a in ANCHORS"
            :key="a.join()"
            class="adot"
            :class="{ on: isAnchor(a) }"
            :disabled="info?.missing || one.locked"
            role="radio"
            :aria-checked="isAnchor(a)"
            :title="`錨點 (${a[0]}, ${a[1]})`"
            @click="editor.changeAnchor(one.id, a)"
          />
        </div>
        <p class="faint">錨點是物件的「腳底」：吸附格點、前後排序、碰撞與互動站位都以它為準。家具通常用<b>底部中央</b>。修改會套用到素材的這個方向，圖片停在原位。</p>
      </div>

      <button class="sec" @click="open.adv = !open.adv">{{ open.adv ? '▾' : '▸' }} 進階（比例、翻轉、深度、群組）</button>
      <div v-show="open.adv" class="sec-body">
        <div class="frow"><label>比例</label>
          <div class="pair"><span class="pfx">X</span><NumField :value="one.scale[0]" :digits="3" label="比例 X" :min="0.001" :disabled="one.locked" @commit="(v) => setScale(0, v)" /></div>
          <div class="pair"><span class="pfx">Y</span><NumField :value="one.scale[1]" :digits="3" label="比例 Y" :min="0.001" :disabled="one.locked" @commit="(v) => setScale(1, v)" /></div>
        </div>
        <label class="faint"><input v-model="lockRatio" type="checkbox" /> 鎖定比例</label>
        <div class="frow"><label>角度</label><div class="pair"><NumField :value="one.rotation" label="角度（順時針）" :disabled="one.locked" @commit="(v) => set({ rotation: ((v % 360) + 360) % 360 }, '旋轉')" /></div>
          <label class="sub">深度偏移</label><div class="pair"><NumField :value="one.depthOffset" label="深度偏移" @commit="(v) => set({ depthOffset: v }, '設定深度偏移')" /></div>
        </div>
        <div class="frow"><label>翻轉</label>
          <button class="small" :class="{ active: one.flipX }" :disabled="one.locked" @click="flip('x')">↔ 水平</button>
          <button class="small" :class="{ active: one.flipY }" :disabled="one.locked" @click="flip('y')">↕ 垂直</button>
        </div>
        <div class="frow"><label>圖層群組</label>
          <select class="grow" :value="commonLayer" @change="editor.moveToLayer(ids, $event.target.value)">
            <option v-for="l in [...editor.doc.layers].sort((a, b) => b.order - a.order)" :key="l.id" :value="l.id">{{ l.name }}{{ l.sort === 'footY' ? '（自動深度）' : '' }}</option>
          </select>
        </div>
      </div>
    </template>

    <template v-else>
      <h4>已選取 {{ objs.length }} 個物件</h4>
      <div class="field">
        <label>透明度</label>
        <input type="range" min="0" max="1" step="0.05" :value="commonOpacity" aria-label="透明度" @change="set({ opacity: Number($event.target.value) }, '批次透明度')" />
      </div>
      <div class="section-title">對齊與分布</div>
      <div class="row wrap">
        <button class="small" title="靠左對齊" @click="editor.align('left')">⇤ 左</button>
        <button class="small" title="水平置中" @click="editor.align('centerX')">⇹ 中</button>
        <button class="small" title="靠右對齊" @click="editor.align('right')">⇥ 右</button>
        <button class="small" title="靠上對齊" @click="editor.align('top')">⤒ 上</button>
        <button class="small" title="垂直置中" @click="editor.align('centerY')">⇕ 中</button>
        <button class="small" title="靠下對齊" @click="editor.align('bottom')">⤓ 下</button>
        <button class="small" title="腳底對齊（錨點 Y 相同）" @click="editor.align('footY')">腳底</button>
        <button class="small" title="水平等距分布" @click="editor.distribute('h')">水平等距</button>
        <button class="small" title="垂直等距分布" @click="editor.distribute('v')">垂直等距</button>
      </div>
      <div v-if="outdated.length" class="note">
        {{ outdated.length }} 個物件可更新為素材新版
        <button class="small" @click="editor.applyLatestRevision(outdated.map((o) => o.id))">套用新版</button>
      </div>
      <div class="section-title">方向</div>
      <div class="row wrap">
        <button v-for="d in availableDirs" :key="d" class="small" :class="{ active: objs.every((o) => o.variant === d) }" :disabled="!hasVariant(d)" data-testid="dir-btn" @click="editor.setVariant(ids, d)">{{ DIRECTION_LABELS[d] }}</button>
      </div>
    </template>

    <template v-if="objs.length">
      <div class="section-title">前後順序</div>
      <div class="row wrap">
        <button class="small" title="Ctrl+Shift+]" @click="editor.changeOrder(ids, 'front')">移到最前</button>
        <button class="small" title="Ctrl+]" @click="editor.changeOrder(ids, 'forward')">往前一層</button>
        <button class="small" title="Ctrl+[" @click="editor.changeOrder(ids, 'backward')">往後一層</button>
        <button class="small" title="Ctrl+Shift+[" @click="editor.changeOrder(ids, 'back')">移到最後</button>
      </div>
      <div class="section-title">操作</div>
      <div class="row wrap">
        <button class="small" @click="editor.toggleFlag(ids, 'locked')">{{ objs.every((o) => o.locked) ? '🔓 解鎖' : '🔒 鎖定' }}</button>
        <button class="small" @click="editor.toggleFlag(ids, 'visible')">{{ objs.every((o) => o.visible !== false) ? '🙈 隱藏' : '👁 顯示' }}</button>
        <button class="small" title="Ctrl+D" @click="editor.duplicateSelection()">原位複製</button>
        <button class="small" title="Ctrl+G" :disabled="objs.length < 2" @click="editor.group()">組合</button>
        <button class="small" title="Ctrl+Shift+G" :disabled="!groupsInSel.length" @click="editor.ungroup()">解組</button>
        <button class="small primary" data-testid="save-prefab" @click="emit('save-prefab')">存為預製物件</button>
        <button class="small danger" title="Delete" @click="editor.deleteSelection()">刪除</button>
      </div>
      <div v-if="one && asset && editor.looksLikeBackground(asset)" class="bg-tip">
        這張看起來是場景底圖。
        <button class="small primary" data-testid="to-background" @click="editor.objectToBackground(one.id)">改為背景</button>
      </div>
      <div v-if="missing.length" class="relink">
        <div class="section-title">⚠ 缺圖：重新連結素材（{{ missing.length }}）</div>
        <input v-model="relinkKeyword" placeholder="搜尋素材" />
        <div class="relink-list">
          <button v-for="a in relinkCandidates" :key="a.id" class="small" @click="editor.relink(missing.map((o) => o.id), a.id)">{{ a.name }}</button>
        </div>
      </div>
    </template>

    <button class="sec" @click="open.layers = !open.layers">{{ open.layers ? '▾' : '▸' }} 圖層</button>
    <LayerPanel v-show="open.layers" compact />
  </div>
</template>

<style scoped>
.props { display: flex; flex-direction: column; gap: 6px; }
.head { display: flex; gap: 12px; align-items: center; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
.head-thumb { width: 84px; height: 72px; border-radius: 10px; background: radial-gradient(circle at 50% 60%, #333944 0%, #262a31 70%); border: 1px solid var(--line); display: flex; align-items: center; justify-content: center; flex-shrink: 0; overflow: hidden; }
.head-thumb img { max-width: 92%; max-height: 92%; object-fit: contain; }
.head-info { min-width: 0; }
.head-name { width: 100%; font-size: 19px; font-weight: 700; background: transparent; border-color: transparent; padding: 2px 4px; }
.head-name:hover, .head-name:focus { border-color: var(--line); }
.badges { gap: 4px; margin-top: 2px; }
.sec { justify-content: flex-start; background: transparent; border: none; border-top: 1px solid var(--line); border-radius: 0; padding: 8px 0 4px; font-weight: 600; font-size: 14px; width: 100%; }
.sec-body { display: flex; flex-direction: column; gap: 6px; }
.frow { display: grid; grid-template-columns: 54px 1fr 1fr; gap: 6px; align-items: center; }
.frow > label { font-size: 13px; color: var(--text-2); }
.frow:has(.sub) { grid-template-columns: 54px 1fr auto 1fr; }
.frow .sub { font-size: 12px; color: var(--text-2); }
.pair { display: flex; align-items: center; background: var(--bg-3); border: 1px solid var(--line); border-radius: 6px; padding-left: 8px; min-width: 0; }
.pair .pfx { color: var(--text-3); font-size: 12px; width: 14px; }
.pair :deep(input) { border: none; background: transparent; width: 100%; min-width: 0; }
.pair-sel { min-width: 0; }
.acts { display: flex; flex-wrap: wrap; gap: 6px; }
.dirs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.dir { flex-direction: column; padding: 4px; gap: 2px; border-radius: 10px; background: var(--bg-3); border: 1px solid var(--line); }
.dir.on { border: 2px solid var(--accent); background: var(--accent-soft); }
.dthumb { width: 100%; height: 48px; display: flex; align-items: center; justify-content: center; }
.dthumb img { max-width: 100%; max-height: 100%; object-fit: contain; }
.dthumb .none { color: var(--text-3); font-size: 18px; }
.dlabel { font-size: 11px; color: var(--text-2); white-space: nowrap; }
.anchor-row { display: grid; grid-template-columns: auto 1fr; gap: 10px; align-items: start; }
.anchor-grid { display: grid; grid-template-columns: repeat(3, 26px); grid-template-rows: repeat(3, 26px); gap: 2px; padding: 6px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-3); }
.adot { width: 26px; height: 26px; padding: 0; border-radius: 50%; background: transparent; border: none; justify-content: center; }
.adot::after { content: ''; width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--text-2); }
.adot.on::after { background: var(--accent); border-color: var(--accent); width: 14px; height: 14px; }
.anchor-row p { margin: 0; line-height: 1.5; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; column-gap: 8px; }
.grid2 .field { grid-template-columns: 52px 1fr; }
.field { grid-template-columns: 70px 1fr; margin-bottom: 4px; }
.note, .group-note { background: var(--accent-soft); border: 1px solid var(--accent); border-radius: 6px; padding: 6px 8px; font-size: 12px; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.relink-list { display: flex; flex-wrap: wrap; gap: 3px; max-height: 120px; overflow: auto; margin-top: 4px; }
.bg-tip { margin-top: 8px; padding: 6px 8px; background: #172554; border-radius: 6px; font-size: 12px; display: flex; align-items: center; gap: 6px; }
</style>
