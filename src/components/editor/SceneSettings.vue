<script setup>
import { ref, computed, onMounted } from 'vue'
import { useEditorStore } from '../../stores/editor.js'
import { useAssetStore } from '../../stores/assets.js'
import { useUiStore } from '../../stores/ui.js'
import { useCalibrationStore, ANGLE_WARN } from '../../stores/calibration.js'
import { defaultGrid, GRID_TYPE_LABELS } from '../../core/grid.js'
import { listProfiles } from '../../storage/profileRepo.js'
import { saveSceneTemplate } from '../../storage/prefabRepo.js'
import { deepClone } from '../../core/id.js'
import NumField from './NumField.vue'

const editor = useEditorStore()
const assets = useAssetStore()
const ui = useUiStore()
const calib = useCalibrationStore()
const d = computed(() => editor.doc)
const profiles = ref([])
const bgPicker = ref(false)
const bgKeyword = ref('')
const bgMode = ref('original')

onMounted(async () => (profiles.value = await listProfiles()))

const bgAsset = computed(() => (d.value.background ? assets.byId.get(d.value.background.assetId) : null))
const bgCandidates = computed(() => {
  const k = bgKeyword.value.trim().toLowerCase()
  return assets.list
    .filter((a) => !a.archived && (!k || `${a.name} ${a.category} ${a.tags.join(' ')}`.toLowerCase().includes(k)))
    .sort((a, b) => (b.category.includes('底圖') ? 1 : 0) - (a.category.includes('底圖') ? 1 : 0))
    .slice(0, 60)
})

function setGridField(path, idx, value) {
  const g = deepClone(d.value.grid)
  if (idx === null) g[path] = value
  else g[path][idx] = value
  editor.setGrid(g)
}
function setGridType(type) {
  const g = type === 'custom' ? { ...deepClone(d.value.grid), type: 'custom' } : defaultGrid(type, d.value.size)
  if (type === 'iso' && d.value.grid.type === 'iso') return
  editor.setGrid(g, `切換為${GRID_TYPE_LABELS[type]}網格`)
}
async function applyProfile(e) {
  const p = profiles.value.find((x) => x.id === e.target.value)
  e.target.value = ''
  if (!p) return
  const ok = await ui.confirm(`套用美術規格「${p.name}」的網格（${GRID_TYPE_LABELS[p.grid.type]}）與參考人物身高 ${p.refHeight}px？\n不同風格可以混搭，已放置的物件不會移動。`, { okText: '套用' })
  if (!ok) return
  editor.setGrid(p.grid, `套用美術規格 ${p.name}`)
  editor.refPerson.height = p.refHeight
}
async function pickBg(a) {
  bgPicker.value = false
  await editor.setBackground(a.id, bgMode.value)
}
async function saveTemplate() {
  const name = await ui.prompt('模板名稱', `${d.value.name} 模板`)
  if (!name) return
  await editor.saveNow()
  await saveSceneTemplate(editor.doc, name)
  ui.toast('已存為場景模板', 'ok')
}
</script>

<template>
  <div class="scene-settings">
    <h4>場景設定</h4>
    <div class="field"><label>名稱</label><input :value="d.name" @change="editor.setSceneProps({ name: $event.target.value || d.name })" /></div>
    <div class="field">
      <label>尺寸</label>
      <div class="row">
        <NumField :value="d.size[0]" :digits="0" :min="1" label="場景寬度" @commit="(v) => editor.setSceneProps({ size: [Math.round(v), d.size[1]] })" />
        ×
        <NumField :value="d.size[1]" :digits="0" :min="1" label="場景高度" @commit="(v) => editor.setSceneProps({ size: [d.size[0], Math.round(v)] })" />
      </div>
    </div>

    <div class="section-title">背景</div>
    <template v-if="d.background">
      <div class="row">
        <span class="grow muted">{{ bgAsset?.name || '（缺少素材）' }}</span>
        <span v-if="!bgAsset || assets.resolveRef(d.background).missing" class="badge danger">⚠ 缺圖</span>
      </div>
      <div class="row wrap">
        <button class="small" :class="{ active: d.background.locked }" @click="editor.updateBackground({ locked: !d.background.locked }, d.background.locked ? '解鎖背景' : '鎖定背景')">{{ d.background.locked ? '🔒 已鎖定' : '🔓 未鎖定' }}</button>
        <button class="small" @click="editor.updateBackground({ visible: d.background.visible === false }, '切換背景顯示')">{{ d.background.visible === false ? '👁 顯示' : '🙈 隱藏' }}</button>
        <button class="small" @click="bgPicker = !bgPicker">更換</button>
        <button class="small" @click="editor.sizeToBackground()">場景尺寸配合背景</button>
        <button class="small danger" @click="editor.updateBackground(null, '移除背景')">移除</button>
      </div>
      <div class="field">
        <label>透明度</label>
        <input type="range" min="0" max="1" step="0.05" :value="d.background.opacity ?? 1" @change="editor.updateBackground({ opacity: Number($event.target.value) }, '背景透明度')" />
      </div>
      <div v-if="!d.background.locked" class="grid2">
        <div class="field"><label>X</label><NumField :value="d.background.x" label="背景 X" @commit="(v) => editor.updateBackground({ x: v })" /></div>
        <div class="field"><label>Y</label><NumField :value="d.background.y" label="背景 Y" @commit="(v) => editor.updateBackground({ y: v })" /></div>
        <div class="field"><label>比例</label><NumField :value="d.background.scale[0]" :digits="3" :min="0.01" label="背景比例" @commit="(v) => editor.updateBackground({ scale: [v, v] })" /></div>
      </div>
    </template>
    <button v-else class="small" data-testid="set-bg" @click="bgPicker = !bgPicker">＋ 選擇背景圖</button>
    <div v-if="bgPicker" class="bg-picker">
      <div class="row">
        <input v-model="bgKeyword" placeholder="搜尋素材" class="grow" />
        <select v-model="bgMode" title="擺放方式"><option value="original">原始尺寸</option><option value="fit">等比例置中</option></select>
      </div>
      <div class="bg-list">
        <button v-for="a in bgCandidates" :key="a.id" class="bg-item checker" :title="a.name" @click="pickBg(a)">
          <img :src="assets.thumbUrl((a.variants[a.defaultVariant] || Object.values(a.variants)[0])?.hash)" alt="" />
        </button>
      </div>
    </div>

    <div class="section-title">網格與吸附</div>
    <div class="field">
      <label>類型</label>
      <select :value="d.grid.type" @change="setGridType($event.target.value)">
        <option v-for="(l, k) in GRID_TYPE_LABELS" :key="k" :value="k">{{ l }}</option>
      </select>
    </div>
    <template v-if="d.grid.type !== 'free'">
      <div class="grid2">
        <div class="field"><label>原點 X</label><NumField :value="d.grid.origin[0]" label="原點 X" @commit="(v) => setGridField('origin', 0, v)" /></div>
        <div class="field"><label>原點 Y</label><NumField :value="d.grid.origin[1]" label="原點 Y" @commit="(v) => setGridField('origin', 1, v)" /></div>
        <div class="field"><label>U.x</label><NumField :value="d.grid.u[0]" label="U 向量 x" @commit="(v) => setGridField('u', 0, v)" /></div>
        <div class="field"><label>U.y</label><NumField :value="d.grid.u[1]" label="U 向量 y" @commit="(v) => setGridField('u', 1, v)" /></div>
        <div class="field"><label>V.x</label><NumField :value="d.grid.v[0]" label="V 向量 x" @commit="(v) => setGridField('v', 0, v)" /></div>
        <div class="field"><label>V.y</label><NumField :value="d.grid.v[1]" label="V 向量 y" @commit="(v) => setGridField('v', 1, v)" /></div>
      </div>
    </template>
    <div class="row wrap">
      <label><input type="checkbox" :checked="d.view.showGrid" @change="editor.setViewFlags({ showGrid: $event.target.checked })" /> 顯示網格</label>
      <select :value="d.view.snapMode" title="吸附模式" @change="editor.setViewFlags({ snapMode: $event.target.value })">
        <option value="full">整格吸附</option>
        <option value="half">半格吸附</option>
        <option value="off">不吸附</option>
      </select>
    </div>
    <div class="field">
      <label>美術規格</label>
      <select value="" @change="applyProfile">
        <option value="">套用規格…</option>
        <option v-for="p in profiles" :key="p.id" :value="p.id">{{ p.name }}</option>
      </select>
    </div>

    <div class="section-title">地板校準（解決斜率不合）</div>
    <ol class="faint steps">
      <li>點「開始點選」，在背景地板依序點：交點 O → 沿一邊的點 A → 沿另一邊的點 B</li>
      <li>填入 OA、OB 各跨幾格，按「套用網格」</li>
      <li>可用「量家具底邊」比對角度，偏差 &gt; {{ ANGLE_WARN }}° 會標黃</li>
    </ol>
    <div class="row wrap">
      <button class="small" :class="{ active: calib.mode === 'grid' }" data-testid="calib-start" @click="calib.start('grid')">
        {{ calib.mode === 'grid' ? `點選中（${calib.points.length}/3）` : '開始點選 O/A/B' }}
      </button>
      <label class="faint">OA 格數</label><input v-model.number="calib.countA" type="number" min="0.5" step="0.5" style="width: 56px" aria-label="OA 格數" />
      <label class="faint">OB 格數</label><input v-model.number="calib.countB" type="number" min="0.5" step="0.5" style="width: 56px" aria-label="OB 格數" />
    </div>
    <div class="row wrap">
      <button class="small primary" :disabled="calib.points.length < 3" data-testid="calib-apply" @click="calib.apply()">套用網格</button>
      <button class="small" :class="{ active: calib.mode === 'measure' }" @click="calib.start('measure')">量家具底邊</button>
      <button class="small" @click="calib.clear()">清除輔助線</button>
    </div>
    <div v-if="calib.angle !== null" class="angle" :class="{ warn: calib.angle > ANGLE_WARN }">
      底邊與最近格線差 {{ calib.angle.toFixed(1) }}°
      <template v-if="calib.angle > ANGLE_WARN">：偏差過大，可改用另一方向圖、微調角度、重設或關閉吸附（僅提示，不會自動拉扯像素）</template>
      <template v-else>：吻合</template>
    </div>

    <div class="section-title">參考人物</div>
    <div class="row">
      <label><input v-model="editor.refPerson.visible" type="checkbox" /> 顯示可拖動參考人物</label>
      <label class="faint">身高</label>
      <input v-model.number="editor.refPerson.height" type="number" min="10" max="2000" style="width: 64px" aria-label="參考人物身高" />
    </div>
    <p class="faint">用來比對門高、桌高與家具尺度。不會被匯出。</p>

    <div class="section-title">其他</div>
    <div class="row wrap">
      <button class="small" @click="saveTemplate">存為場景模板</button>
    </div>
  </div>
</template>

<style scoped>
.scene-settings { display: flex; flex-direction: column; gap: 4px; }
.field { grid-template-columns: 70px 1fr; margin-bottom: 4px; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; column-gap: 8px; }
.grid2 .field { grid-template-columns: 50px 1fr; }
.bg-picker { background: var(--bg); border-radius: 6px; padding: 6px; display: flex; flex-direction: column; gap: 6px; }
.bg-list { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; max-height: 200px; overflow: auto; }
.bg-item { height: 56px; padding: 2px; justify-content: center; }
.bg-item img { max-width: 100%; max-height: 100%; object-fit: contain; }
.steps { margin: 0; padding-left: 18px; line-height: 1.6; }
.angle { font-size: 12px; padding: 6px; border-radius: 6px; background: #052e16; color: #86efac; }
.angle.warn { background: #422006; color: #fcd34d; }
</style>
