<script setup>
import { useUiStore } from '../stores/ui.js'
const ui = useUiStore()
</script>

<template>
  <div class="toasts" role="status" aria-live="polite">
    <div v-for="t in ui.toasts" :key="t.id" class="toast" :class="t.type" @click="ui.dismiss(t.id)">
      <span>{{ t.type === 'error' ? '⛔' : t.type === 'warn' ? '⚠️' : t.type === 'ok' ? '✅' : 'ℹ️' }}</span>
      <span>{{ t.message }}</span>
    </div>
  </div>
</template>

<style scoped>
.toasts { position: fixed; right: 16px; bottom: 44px; display: flex; flex-direction: column; gap: 8px; z-index: 1000; max-width: 440px; }
.toast { background: var(--bg-3); border: 1px solid var(--line); border-left: 4px solid var(--accent); padding: 9px 12px; border-radius: 6px; display: flex; gap: 8px; box-shadow: 0 6px 20px rgba(0,0,0,.4); cursor: pointer; }
.toast.error { border-left-color: var(--danger); }
.toast.warn { border-left-color: var(--warn); }
.toast.ok { border-left-color: var(--ok); }
</style>
