<script setup>
// 事件編輯：只能選白名單類型，欄位依類型定義產生
import { computed, ref, watch } from 'vue'
import { EVENT_TYPES, validateEvent } from '../../core/gameplay.js'
import { useGameStore } from '../../stores/game.js'

const props = defineProps({ eventId: String, payload: Object, allowNone: Boolean })
const emit = defineEmits(['set-type', 'set-payload'])
const game = useGameStore()

const def = computed(() => EVENT_TYPES[props.eventId] || null)
const unknown = computed(() => props.eventId && !def.value)
const errors = computed(() => (props.eventId ? validateEvent(props.eventId, props.payload, { scenes: game.scenes }) : []))
const local = ref({})
watch(() => props.payload, (p) => (local.value = { ...(p || {}) }), { immediate: true, deep: true })

const sceneOptions = computed(() => [...game.scenes.entries()].map(([id, s]) => ({ id, name: s.name })))
const spawnOptions = computed(() => game.scenes.get(local.value.targetSceneId)?.spawns || [])

function setField(key, value) {
  const next = { ...local.value, [key]: value }
  if (key === 'targetSceneId') next.targetSpawnId = ''
  emit('set-payload', next)
}
function setNumber(key, text) {
  const n = Number(text)
  setField(key, text === '' ? '' : Number.isFinite(n) ? n : text)
}
// 移除不在白名單的欄位
function stripUnknown() {
  const next = {}
  for (const f of def.value.fields) if (f.key in local.value) next[f.key] = local.value[f.key]
  emit('set-payload', next)
}
const extraKeys = computed(() => (def.value ? Object.keys(local.value).filter((k) => !def.value.fields.some((f) => f.key === k)) : []))
</script>

<template>
  <div class="event">
    <div class="field">
      <label>事件</label>
      <select :value="unknown ? '__unknown' : eventId || ''" data-testid="event-type" @change="emit('set-type', $event.target.value)">
        <option v-if="allowNone" value="">（無）</option>
        <option v-if="unknown" value="__unknown" disabled>⚠ {{ eventId }}（不允許）</option>
        <option v-for="(d, key) in EVENT_TYPES" :key="key" :value="key">{{ d.label }}（{{ key }}）</option>
      </select>
    </div>
    <template v-if="def">
      <div v-for="f in def.fields" :key="f.key" class="field">
        <label>{{ f.label }}<span v-if="f.required" class="req">*</span></label>
        <textarea v-if="f.type === 'textarea'" rows="2" :value="local[f.key] ?? ''" :data-testid="`event-${f.key}`" @change="setField(f.key, $event.target.value)" />
        <input v-else-if="f.type === 'number'" type="number" :min="f.min" :value="local[f.key] ?? ''" :data-testid="`event-${f.key}`" @change="setNumber(f.key, $event.target.value)" />
        <select v-else-if="f.type === 'scene'" :value="local[f.key] || ''" :data-testid="`event-${f.key}`" @change="setField(f.key, $event.target.value)">
          <option value="">（請選擇）</option>
          <option v-for="s in sceneOptions" :key="s.id" :value="s.id">{{ s.name }}</option>
          <option v-if="local[f.key] && !game.scenes.has(local[f.key])" :value="local[f.key]">⚠ 不存在的場景</option>
        </select>
        <select v-else-if="f.type === 'spawn'" :value="local[f.key] || ''" :data-testid="`event-${f.key}`" @change="setField(f.key, $event.target.value)">
          <option value="">（請選擇）</option>
          <option v-for="s in spawnOptions" :key="s.id" :value="s.id">{{ s.name || s.id }}</option>
        </select>
        <input v-else :value="local[f.key] ?? ''" :data-testid="`event-${f.key}`" @change="setField(f.key, $event.target.value)" />
      </div>
      <div v-if="extraKeys.length" class="row faint">含不允許的欄位：{{ extraKeys.join('、') }} <button class="small" @click="stripUnknown">移除</button></div>
    </template>
    <div v-for="e in errors" :key="e" class="err">⚠ {{ e }}</div>
  </div>
</template>

<style scoped>
.req { color: #f87171; margin-left: 2px; }
.err { color: #fca5a5; font-size: 12px; margin: 2px 0; }
textarea { width: 100%; resize: vertical; }
</style>
