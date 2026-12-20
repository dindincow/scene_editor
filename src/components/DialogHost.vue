<script setup>
import { ref, watch, nextTick } from 'vue'
import { useUiStore } from '../stores/ui.js'

const ui = useUiStore()
const value = ref('')
const inputEl = ref(null)
const okEl = ref(null)

watch(
  () => ui.dialog,
  async (d) => {
    if (!d) return
    value.value = d.value ?? ''
    await nextTick()
    if (d.kind === 'prompt') {
      inputEl.value?.focus()
      inputEl.value?.select()
    } else okEl.value?.focus()
  }
)

function ok() {
  const d = ui.dialog
  if (d.kind === 'prompt') {
    if (!value.value.trim()) return
    ui.close(value.value.trim())
  } else ui.close(true)
}
function cancel() {
  ui.close(ui.dialog?.kind === 'prompt' ? null : false)
}
</script>

<template>
  <div v-if="ui.dialog" class="backdrop" @keydown.esc.stop="cancel" @mousedown.self="cancel">
    <div class="dialog panel" role="dialog" aria-modal="true" :aria-label="ui.dialog.title">
      <h3>{{ ui.dialog.title }}</h3>
      <p class="msg">{{ ui.dialog.message }}</p>
      <ul v-if="ui.dialog.details?.length" class="details">
        <li v-for="(d, i) in ui.dialog.details" :key="i">{{ d }}</li>
      </ul>
      <input v-if="ui.dialog.kind === 'prompt'" ref="inputEl" v-model="value" class="input" @keydown.enter="ok" />
      <div class="row actions">
        <span class="spacer" />
        <button v-if="ui.dialog.kind !== 'alert'" @click="cancel">{{ ui.dialog.cancelText || '取消' }}</button>
        <button v-if="ui.dialog.altText" data-testid="dialog-alt" @click="ui.close('alt')">{{ ui.dialog.altText }}</button>
        <button ref="okEl" :class="ui.dialog.danger ? 'danger' : 'primary'" @click="ok">{{ ui.dialog.okText }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.55); display: flex; align-items: center; justify-content: center; z-index: 900; }
.dialog { width: 460px; max-width: 92vw; padding: 18px; }
.msg { white-space: pre-wrap; color: var(--text-2); line-height: 1.6; }
.details { max-height: 220px; overflow: auto; background: var(--bg); border-radius: 6px; padding: 8px 8px 8px 26px; font-size: 13px; color: #fca5a5; }
.input { width: 100%; margin-bottom: 8px; }
.actions { margin-top: 12px; }
</style>
