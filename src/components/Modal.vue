<script setup>
defineProps({ title: String, width: { type: String, default: '640px' } })
const emit = defineEmits(['close'])
</script>

<template>
  <div class="backdrop" @keydown.esc.stop="emit('close')" @mousedown.self="emit('close')">
    <div class="modal panel" role="dialog" aria-modal="true" :aria-label="title" :style="{ width }">
      <header class="row">
        <h3>{{ title }}</h3>
        <span class="spacer" />
        <button class="icon" title="關閉" aria-label="關閉" @click="emit('close')">✕</button>
      </header>
      <div class="body"><slot /></div>
      <footer v-if="$slots.footer" class="row"><slot name="footer" /></footer>
    </div>
  </div>
</template>

<style scoped>
.backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.55); display: flex; align-items: center; justify-content: center; z-index: 800; }
.modal { max-width: 95vw; max-height: 90vh; display: flex; flex-direction: column; }
header { padding: 12px 16px; border-bottom: 1px solid var(--line); }
.body { padding: 16px; overflow: auto; flex: 1; min-height: 0; }
footer { padding: 10px 16px; border-top: 1px solid var(--line); justify-content: flex-end; }
</style>
