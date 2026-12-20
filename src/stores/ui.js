import { defineStore } from 'pinia'
import { ref } from 'vue'

// 全域提示、確認與輸入視窗
export const useUiStore = defineStore('ui', () => {
  const toasts = ref([])
  const dialog = ref(null)
  let seq = 0

  function toast(message, type = 'info', timeout = 3500) {
    const id = ++seq
    toasts.value.push({ id, message, type })
    if (timeout) setTimeout(() => dismiss(id), timeout)
    return id
  }
  function dismiss(id) {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }

  function open(config) {
    return new Promise((resolve) => {
      dialog.value = { ...config, resolve }
    })
  }
  function close(result) {
    const d = dialog.value
    dialog.value = null
    d?.resolve(result)
  }

  // altText：第三個選項，按下時回傳 'alt'；取消／Esc 回傳 false
  const confirm = (message, { title = '請確認', okText = '確定', danger = false, details = [], altText = '', cancelText = '取消' } = {}) =>
    open({ kind: 'confirm', title, message, okText, danger, details, altText, cancelText })
  const prompt = (message, defaultValue = '', { title = '輸入', okText = '確定' } = {}) =>
    open({ kind: 'prompt', title, message, value: defaultValue, okText })
  const alert = (message, { title = '提示', details = [] } = {}) => open({ kind: 'alert', title, message, details, okText: '知道了' })

  return { toasts, dialog, toast, dismiss, confirm, prompt, alert, close }
})
