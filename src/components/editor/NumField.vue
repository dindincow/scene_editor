<script setup>
// 數值輸入：Enter 或失焦時提交，拒絕 NaN／無限值
import { ref, watch } from 'vue'
const props = defineProps({ value: Number, step: { type: Number, default: 1 }, digits: { type: Number, default: 2 }, min: Number, max: Number, disabled: Boolean, label: String })
const emit = defineEmits(['commit'])
const text = ref('')
const invalid = ref(false)
const fmt = (v) => (Number.isFinite(v) ? String(Math.round(v * 10 ** props.digits) / 10 ** props.digits) : '')
watch(() => props.value, (v) => {
  text.value = fmt(v)
  invalid.value = false
}, { immediate: true })
function commit() {
  const n = Number(text.value)
  if (text.value.trim() === '' || !Number.isFinite(n) || (props.min !== undefined && n < props.min) || (props.max !== undefined && n > props.max)) {
    invalid.value = true
    return
  }
  invalid.value = false
  if (Math.abs(n - props.value) > 1e-9) emit('commit', n)
  else text.value = fmt(props.value)
}
function revert() {
  text.value = fmt(props.value)
  invalid.value = false
}
</script>

<template>
  <input
    v-model="text"
    class="num"
    :class="{ invalid }"
    inputmode="decimal"
    :disabled="disabled"
    :aria-label="label"
    :title="invalid ? '請輸入有效數字' : label"
    @keydown.enter="commit"
    @keydown.esc="revert"
    @blur="commit"
  />
</template>

<style scoped>
.num { width: 100%; }
.num.invalid { border-color: var(--danger); background: #2a1111; }
</style>
