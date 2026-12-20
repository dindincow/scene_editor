<script setup>
import { computed, ref, onMounted } from 'vue'
import { useEditorStore } from '../../stores/editor.js'
import { useAssetStore } from '../../stores/assets.js'
import { useGameStore, KIND_LIST, KIND_LABEL } from '../../stores/game.js'
import { DIRECTIONS, DIRECTION_LABELS } from '../../core/transform.js'
import { PORTAL_TRIGGERS, interactionStandWorld, findOwner, localStandOf } from '../../core/gameplay.js'
import { versionKey } from '../../storage/assetRepo.js'
import NumField from './NumField.vue'
import EventEditor from './EventEditor.vue'

const editor = useEditorStore()
const assets = useAssetStore()
const game = useGameStore()
const npcKeyword = ref('')
const open = ref({ walkArea: true, blockArea: true, portal: true, spawn: true, npc: true, interaction: true })

onMounted(() => game.loadScenes())

const doc = computed(() => (editor.tick, editor.doc))
const sel = computed(() => game.sel)
const ent = computed(() => game.selected)
const kind = computed(() => sel.value?.kind)
const obj = computed(() => (editor.selectedObjects.length === 1 ? editor.selectedObjects[0] : null))
const colliderObj = computed(() => (kind.value === 'collider' ? ent.value : obj.value))
const objInteractions = computed(() => (colliderObj.value ? doc.value.interactions.filter((it) => it.ownerId === colliderObj.value.id) : []))

const stand = computed(() => (kind.value === 'interaction' && ent.value ? interactionStandWorld(doc.value, ent.value) : null))
const standStatus = computed(() => (stand.value ? game.standCheck(stand.value.x, stand.value.y) : null))
const owner = computed(() => (kind.value === 'interaction' && ent.value ? findOwner(doc.value, ent.value.ownerId) : null))
const spawnStatus = computed(() => (kind.value === 'spawn' && ent.value ? game.standCheck(ent.value.x, ent.value.y) : null))

const targetSpawns = computed(() => (kind.value === 'portal' && ent.value?.targetSceneId ? game.scenes.get(ent.value.targetSceneId)?.spawns || [] : []))
const sceneOptions = computed(() => [...game.scenes.entries()].map(([id, s]) => ({ id, name: id === editor.sceneId ? `${s.name}（本場景）` : s.name })))

const npcAsset = computed(() => (kind.value === 'npc' && ent.value?.assetId ? assets.byId.get(ent.value.assetId) : null))
const npcCandidates = computed(() => {
  const k = npcKeyword.value.trim().toLowerCase()
  return assets.list.filter((a) => !a.archived && (!k || `${a.name} ${a.category} ${(a.tags || []).join(' ')}`.toLowerCase().includes(k))).slice(0, 40)
})
const npcVariants = computed(() => (npcAsset.value ? Object.keys(npcAsset.value.variants) : []))

const errors = computed(() => game.issues.filter((i) => i.level === 'error'))
const warns = computed(() => game.issues.filter((i) => i.level === 'warn'))

function itemsOf(k) {
  return doc.value?.[KIND_LIST[k]] || []
}
function labelOf(k, e, i) {
  if (k === 'interaction') {
    const o = findOwner(doc.value, e.ownerId)
    return `${e.name || '互動'} · ${o ? o.entity.name || KIND_LABEL[o.kind] : '⚠ 無來源'}`
  }
  if (k === 'portal') return `${e.name || `傳送點 ${i + 1}`} → ${game.scenes.get(e.targetSceneId)?.name || '未設定'}`
  return e.name || `${KIND_LABEL[k]} ${i + 1}`
}
function pick(k, e) {
  game.select({ kind: k, id: e.id })
}
function upd(patch, label) {
  game.update(kind.value, ent.value.id, patch, label)
}
function setTargetScene(id) {
  upd({ targetSceneId: id, targetSpawnId: '' }, '修改傳送目標場景')
}
async function chooseNpcAsset(a) {
  const variant = a.variants[ent.value.facing] ? ent.value.facing : a.defaultVariant in a.variants ? a.defaultVariant : Object.keys(a.variants)[0]
  await assets.ensureVersions([{ assetId: a.id, revision: a.revision }])
  upd({ assetId: a.id, revision: a.revision, variant, name: ent.value.name === 'NPC' || /^NPC \d+$/.test(ent.value.name) ? a.name : ent.value.name }, '設定 NPC 圖片')
}
function setNpcFacing(f) {
  const a = npcAsset.value
  const patch = { facing: f }
  if (a?.variants[f]) patch.variant = f
  upd(patch, '切換 NPC 朝向')
}
function standLocal() {
  return ent.value ? localStandOf(doc.value, ent.value) : [0, 0]
}
function setStandLocal(i, v) {
  const cur = [...standLocal()]
  cur[i] = v
  const o = owner.value
  if (o?.kind === 'object') upd({ standByVariant: { ...(ent.value.standByVariant || {}), [o.entity.variant]: cur } }, '修改互動站位')
  else upd({ localStand: cur }, '修改互動站位')
}
function colliderEnabled(o) {
  return o.enabled !== false
}
function toggleColliderEnabled(o) {
  editor.setProps([o.id], { enabled: !colliderEnabled(o) }, colliderEnabled(o) ? '停用碰撞' : '啟用碰撞')
}
function variantHasCollider(o) {
  return !!assets.versions[versionKey(o.assetId, o.revision)]?.variants?.[o.variant]?.collider?.length
}
function thumbOf(a) {
  const v = a.variants[a.defaultVariant] || Object.values(a.variants)[0]
  return assets.thumbUrl(v?.hash)
}
async function check() {
  const list = await game.runCheck()
  if (!list.length) game.issues = []
}
</script>

<template>
  <div class="game" data-testid="game-panel">
    <div class="row wrap">
      <label class="row"><input v-model="game.show" type="checkbox" data-testid="game-show" /> 顯示遊戲輔助線</label>
      <span class="spacer" />
      <label class="row faint">腳底半徑 <NumField :value="game.radius" :min="1" :max="200" :digits="0" style="width: 56px" @commit="game.setRadius" /></label>
    </div>

    <div class="section-title">繪製工具</div>
    <div class="tools">
      <button :class="{ active: game.tool === 'walkRect' }" data-testid="tool-walkRect" @click="game.setTool('walkRect')">▭ 可走區</button>
      <button :class="{ active: game.tool === 'walkPoly' }" data-testid="tool-walkPoly" @click="game.setTool('walkPoly')">⬠ 可走區</button>
      <button :class="{ active: game.tool === 'blockRect' }" data-testid="tool-blockRect" @click="game.setTool('blockRect')">▭ 阻擋區</button>
      <button :class="{ active: game.tool === 'blockPoly' }" data-testid="tool-blockPoly" @click="game.setTool('blockPoly')">⬠ 阻擋區</button>
      <button :class="{ active: game.tool === 'portalRect' }" data-testid="tool-portalRect" @click="game.setTool('portalRect')">▭ 傳送點</button>
      <button :class="{ active: game.tool === 'portalPoly' }" data-testid="tool-portalPoly" @click="game.setTool('portalPoly')">⬠ 傳送點</button>
      <button :class="{ active: game.tool === 'spawn' }" data-testid="tool-spawn" @click="game.setTool('spawn')">📍 出生點</button>
      <button :class="{ active: game.tool === 'npc' }" data-testid="tool-npc" @click="game.setTool('npc')">🧑 NPC</button>
    </div>
    <p class="faint">選取區域後：拖曳頂點移動 · Shift＋點邊插入頂點 · Alt＋點頂點刪除 · Delete 刪除</p>

    <!-- 物件碰撞與互動 -->
    <template v-if="colliderObj">
      <div class="section-title">物件：{{ colliderObj.name || '未命名' }}</div>
      <div class="box">
        <div class="row wrap">
          <span>碰撞區：{{ colliderObj.collider?.length ? `${colliderObj.collider.length} 點` : '無' }}</span>
          <span v-if="colliderObj.collider?.length && !colliderEnabled(colliderObj)" class="badge warn">已停用</span>
          <span v-if="colliderObj.collider?.length && colliderObj.visible === false && colliderEnabled(colliderObj)" class="badge danger">隱藏但仍阻擋</span>
          <span v-if="!variantHasCollider(colliderObj) && colliderObj.colliderVariant !== colliderObj.variant && colliderObj.collider?.length" class="badge warn">{{ colliderObj.variant }} 方向未設碰撞</span>
        </div>
        <div class="row wrap" style="margin-top: 6px">
          <button class="small" data-testid="collider-generate" @click="game.generateCollider(colliderObj.id)">依底邊產生</button>
          <button class="small" :class="{ active: game.tool === 'colliderPoly' }" @click="game.select({ kind: 'collider', id: colliderObj.id }); game.setTool('colliderPoly')">⬠ 手繪</button>
          <button class="small" :class="{ active: kind === 'collider' }" :disabled="!colliderObj.collider?.length" data-testid="collider-edit" @click="game.select(kind === 'collider' ? null : { kind: 'collider', id: colliderObj.id })">編輯頂點</button>
          <button class="small" :disabled="!colliderObj.collider?.length" @click="toggleColliderEnabled(colliderObj)">{{ colliderEnabled(colliderObj) ? '停用' : '啟用' }}</button>
          <button class="small danger" :disabled="!colliderObj.collider?.length" @click="game.setCollider(colliderObj.id, null, '清除物件碰撞')">清除</button>
          <button class="small" title="寫入素材此方向的碰撞資料，之後放置時自動帶入" @click="game.saveColliderToAsset(colliderObj.id)">存回素材</button>
        </div>
        <div class="row wrap" style="margin-top: 6px">
          <button class="small primary" data-testid="add-interaction" @click="game.addInteraction(colliderObj.id)">＋ 新增互動</button>
          <button v-for="it in objInteractions" :key="it.id" class="small" @click="pick('interaction', it)">{{ it.name || '互動' }}</button>
        </div>
      </div>
    </template>

    <!-- 已選遊戲實體 -->
    <template v-if="ent && kind !== 'collider'">
      <div class="section-title">{{ KIND_LABEL[kind] }}</div>
      <div class="box" data-testid="game-entity">
        <div class="field"><label>名稱</label><input :value="ent.name" data-testid="entity-name" @change="upd({ name: $event.target.value }, '重新命名')" /></div>
        <div class="field"><label>ID</label><code class="id">{{ ent.id }}</code></div>

        <template v-if="ent.points">
          <div class="field"><label>頂點</label><span>{{ ent.points.length }} 點<span v-if="sel.vertex != null">（已選第 {{ sel.vertex + 1 }} 點）</span></span></div>
          <div class="field"><label>啟用</label><input type="checkbox" :checked="ent.enabled !== false" @change="upd({ enabled: $event.target.checked }, $event.target.checked ? '啟用' : '停用')" /></div>
        </template>

        <template v-if="kind === 'portal'">
          <div class="field">
            <label>目標場景</label>
            <select :value="ent.targetSceneId" data-testid="portal-scene" @change="setTargetScene($event.target.value)">
              <option value="">（請選擇）</option>
              <option v-for="s in sceneOptions" :key="s.id" :value="s.id">{{ s.name }}</option>
              <option v-if="ent.targetSceneId && !game.scenes.has(ent.targetSceneId)" :value="ent.targetSceneId">⚠ 不存在的場景</option>
            </select>
          </div>
          <div class="field">
            <label>目標出生點</label>
            <select :value="ent.targetSpawnId" data-testid="portal-spawn" @change="upd({ targetSpawnId: $event.target.value }, '修改傳送目標出生點')">
              <option value="">（請選擇）</option>
              <option v-for="s in targetSpawns" :key="s.id" :value="s.id">{{ s.name || s.id }}</option>
              <option v-if="ent.targetSpawnId && !targetSpawns.some((s) => s.id === ent.targetSpawnId)" :value="ent.targetSpawnId">⚠ 不存在的出生點</option>
            </select>
          </div>
          <div class="field">
            <label>觸發</label>
            <select :value="ent.trigger" @change="upd({ trigger: $event.target.value }, '修改觸發方式')">
              <option v-for="(t, k) in PORTAL_TRIGGERS" :key="k" :value="k">{{ t }}</option>
            </select>
          </div>
          <p class="faint">遊戲中抵達目標後，需先離開目標場景的傳送區才會再次觸發，避免來回傳送。</p>
        </template>

        <template v-if="kind === 'spawn' || kind === 'npc'">
          <div class="field"><label>X / Y</label>
            <div class="row"><NumField :value="ent.x" :digits="0" @commit="(v) => upd({ x: v }, '修改位置')" /><NumField :value="ent.y" :digits="0" @commit="(v) => upd({ y: v }, '修改位置')" /></div>
          </div>
          <div class="field">
            <label>朝向</label>
            <select :value="ent.facing" @change="kind === 'npc' ? setNpcFacing($event.target.value) : upd({ facing: $event.target.value }, '修改朝向')">
              <option v-for="d in DIRECTIONS" :key="d" :value="d" :disabled="kind === 'npc' && npcAsset && !npcAsset.variants[d]">{{ DIRECTION_LABELS[d] }}</option>
            </select>
          </div>
        </template>
        <div v-if="spawnStatus" class="status" :class="spawnStatus.ok ? 'ok' : 'bad'">
          {{ spawnStatus.ok ? '✓ 可站立' : `⚠ ${spawnStatus.reason}` }}
        </div>

        <template v-if="kind === 'npc'">
          <div class="field">
            <label>圖片</label>
            <span>{{ npcAsset ? npcAsset.name : ent.assetId ? '⚠ 缺圖' : '比例人形（未指定）' }}
              <button v-if="ent.assetId" class="small" @click="upd({ assetId: null, revision: null, variant: 'default' }, '移除 NPC 圖片')">移除</button>
            </span>
          </div>
          <div v-if="npcVariants.length" class="faint">可用方向：{{ npcVariants.map((v) => DIRECTION_LABELS[v] || v).join('、') }}</div>
          <input v-model="npcKeyword" placeholder="搜尋素材以指定 NPC 圖片" />
          <div class="cands">
            <button v-for="a in npcCandidates" :key="a.id" class="cand" :title="a.name" @click="chooseNpcAsset(a)">
              <img v-if="thumbOf(a)" :src="thumbOf(a)" alt="" /><span>{{ a.name }}</span>
            </button>
          </div>
          <div class="section-title">交談事件</div>
          <EventEditor :event-id="ent.eventId" :payload="ent.payload" allow-none @set-type="(t) => (t ? game.setEvent('npc', ent.id, t) : upd({ eventId: '', payload: {} }, '移除事件'))" @set-payload="(p) => upd({ payload: p }, '修改事件內容')" />
          <button class="small" @click="game.addInteraction(ent.id)">＋ 另加互動熱區</button>
        </template>

        <template v-if="kind === 'interaction'">
          <div class="field"><label>來源</label>
            <span v-if="owner">{{ owner.entity.name || KIND_LABEL[owner.kind] }}<span v-if="owner.kind === 'object'" class="faint">（{{ owner.entity.variant }} 方向）</span></span>
            <span v-else class="bad">⚠ 來源已不存在</span>
          </div>
          <div class="field"><label>站位（局部）</label>
            <div class="row"><NumField :value="standLocal()[0]" @commit="(v) => setStandLocal(0, v)" /><NumField :value="standLocal()[1]" @commit="(v) => setStandLocal(1, v)" /></div>
          </div>
          <p class="faint">站位相對來源錨點，物件移動、翻轉、旋轉時一起跟隨；每個方向可各自設定，在畫布上拖曳黃點即可。</p>
          <div class="field"><label>觸發距離</label><NumField :value="ent.radius" :min="1" :digits="0" @commit="(v) => upd({ radius: v }, '修改觸發距離')" /></div>
          <div v-if="standStatus" class="status" :class="standStatus.ok ? 'ok' : 'bad'">{{ standStatus.ok ? '✓ 站位可抵達' : `⚠ 站位${standStatus.reason}` }}</div>
          <EventEditor :event-id="ent.eventId" :payload="ent.payload" @set-type="(t) => game.setEvent('interaction', ent.id, t)" @set-payload="(p) => upd({ payload: p }, '修改事件內容')" />
        </template>

        <div class="row" style="margin-top: 8px">
          <span class="spacer" />
          <button class="small danger" data-testid="entity-delete" @click="game.remove(kind, ent.id)">刪除{{ KIND_LABEL[kind] }}</button>
        </div>
      </div>
    </template>

    <!-- 檢查清單 -->
    <div class="section-title row">檢查清單 <span class="spacer" /><button class="small primary" data-testid="run-check" @click="check">執行檢查</button></div>
    <div v-if="game.checkedAt" class="box" data-testid="check-result">
      <div v-if="!game.issues.length" class="ok">✓ 沒有發現問題（{{ game.checkedAt.toLocaleTimeString() }}）</div>
      <div v-else class="faint">錯誤 {{ errors.length }} · 警告 {{ warns.length }}（{{ game.checkedAt.toLocaleTimeString() }}）</div>
      <div v-for="(iss, i) in game.issues" :key="i" class="issue" :class="iss.level" data-testid="issue">
        <span class="msg">{{ iss.level === 'error' ? '⛔' : '⚠' }} {{ iss.message }}</span>
        <span class="row">
          <button v-if="iss.target?.id" class="small" data-testid="issue-locate" @click="game.locate(iss)">定位</button>
          <button v-if="iss.fix" class="small" data-testid="issue-fix" @click="game.fix(iss)">修復</button>
        </span>
      </div>
    </div>

    <!-- 清單 -->
    <div v-for="k in ['walkArea', 'blockArea', 'portal', 'spawn', 'npc', 'interaction']" :key="k" class="list">
      <button class="list-head" @click="open[k] = !open[k]">{{ open[k] ? '▾' : '▸' }} {{ KIND_LABEL[k] }}（{{ itemsOf(k).length }}）</button>
      <template v-if="open[k]">
        <div v-for="(e, i) in itemsOf(k)" :key="e.id" class="item" :class="{ active: sel?.id === e.id }" :data-testid="`item-${k}`" @click="pick(k, e)">
          <span class="grow ellipsis">{{ labelOf(k, e, i) }}</span>
          <span v-if="e.enabled === false" class="badge">停用</span>
        </div>
        <div v-if="!itemsOf(k).length" class="faint pad">{{ k === 'walkArea' ? '未畫可走區時，整個畫布內部皆可走' : '尚無' }}</div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.tools { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
.tools button { justify-content: flex-start; font-size: 12px; }
.box { background: var(--bg-3); border: 1px solid var(--line); border-radius: 6px; padding: 8px; margin-bottom: 6px; }
.id { font-size: 11px; color: var(--text-3); word-break: break-all; }
.status { font-size: 12px; margin: 4px 0; }
.ok { color: #86efac; }
.bad { color: #fca5a5; }
.issue { display: flex; gap: 6px; align-items: flex-start; justify-content: space-between; padding: 5px 0; border-top: 1px solid var(--line); font-size: 12px; }
.issue.error .msg { color: #fca5a5; }
.issue.warn .msg { color: #fcd34d; }
.list { margin-top: 4px; }
.list-head { width: 100%; justify-content: flex-start; background: transparent; border: none; padding: 4px 2px; font-size: 12px; color: var(--text-2); }
.item { display: flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 4px; cursor: pointer; font-size: 12px; }
.item:hover { background: var(--bg-3); }
.item.active { background: var(--accent-soft); }
.ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pad { padding: 2px 8px; }
.cands { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3px; max-height: 150px; overflow: auto; margin: 4px 0; }
.cand { flex-direction: column; padding: 2px; font-size: 10px; gap: 1px; overflow: hidden; }
.cand img { width: 100%; height: 40px; object-fit: contain; }
.cand span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
</style>
