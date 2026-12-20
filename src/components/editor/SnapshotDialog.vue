<script setup>
import { ref, onMounted, reactive, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import Modal from '../Modal.vue'
import { useEditorStore } from '../../stores/editor.js'
import { useAssetStore } from '../../stores/assets.js'
import { useUiStore } from '../../stores/ui.js'
import { listSnapshots } from '../../storage/snapshotRepo.js'
import { createScene } from '../../storage/projectRepo.js'
import { duplicateSceneDoc, assetRefsOfDoc } from '../../core/scene.js'
import { renderSceneThumbnail } from '../../render/exportImage.js'

const emit = defineEmits(['close'])
const router = useRouter()
const editor = useEditorStore()
const assets = useAssetStore()
const ui = useUiStore()
const snaps = ref([])
const thumbs = reactive({})

async function load() {
  snaps.value = await listSnapshots(editor.sceneId)
  for (const s of snaps.value) {
    if (thumbs[s.id]) continue
    await assets.ensureVersions(assetRefsOfDoc(s.doc))
    try {
      const blob = await renderSceneThumbnail(s.doc, assets.resolveRef, 240)
      thumbs[s.id] = URL.createObjectURL(blob)
    } catch {
      thumbs[s.id] = ''
    }
  }
}
onMounted(load)
onBeforeUnmount(() => Object.values(thumbs).forEach((u) => u && URL.revokeObjectURL(u)))

async function take() {
  await editor.manualSnapshot('手動')
  ui.toast('已建立快照（每個場景保留最近 10 份）', 'ok')
  await load()
}

async function restore(s) {
  const ok = await ui.confirm(`將 ${new Date(s.createdAt).toLocaleString('zh-TW')} 的快照還原成「新的場景副本」？目前場景不會被覆蓋。`, { okText: '還原為新副本' })
  if (!ok) return
  const { doc } = duplicateSceneDoc(s.doc, { projectId: editor.projectId, name: `${s.sceneName}（快照還原 ${new Date(s.createdAt).toLocaleString('zh-TW', { hour12: false })}）` })
  const rec = await createScene(editor.projectId, { doc })
  emit('close')
  router.push(`/editor/${rec.id}`)
}
</script>

<template>
  <Modal title="快照" width="640px" @close="emit('close')">
    <div class="row" style="margin-bottom: 10px">
      <span class="muted">有變更時每 5 分鐘自動建立快照，保留最近 10 份。還原時預設建立新副本。</span>
      <span class="spacer" />
      <button class="primary" @click="take">建立快照</button>
    </div>
    <div v-for="s in snaps" :key="s.id" class="snap row">
      <div class="thumb checker"><img v-if="thumbs[s.id]" :src="thumbs[s.id]" alt="" /></div>
      <div class="grow">
        <div>{{ new Date(s.createdAt).toLocaleString('zh-TW', { hour12: false }) }}</div>
        <div class="faint">{{ s.reason }} · {{ s.doc.objects.length }} 個物件</div>
      </div>
      <button @click="restore(s)">還原為新副本</button>
    </div>
    <div v-if="!snaps.length" class="empty">尚無快照</div>
  </Modal>
</template>

<style scoped>
.snap { border-bottom: 1px solid var(--line); padding: 8px 0; gap: 12px; }
.thumb { width: 120px; height: 68px; display: flex; align-items: center; justify-content: center; border-radius: 4px; overflow: hidden; }
.thumb img { max-width: 100%; max-height: 100%; }
</style>
