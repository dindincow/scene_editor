<script setup>
import { onMounted } from 'vue'
import { useRoute } from 'vue-router'
import AppNav from './components/AppNav.vue'
import ToastHost from './components/ToastHost.vue'
import DialogHost from './components/DialogHost.vue'
import { useAssetStore } from './stores/assets.js'

const route = useRoute()
const assets = useAssetStore()
onMounted(() => assets.load())
</script>

<template>
  <div class="app-shell">
    <AppNav v-if="route.name !== 'editor'" />
    <main class="app-main">
      <RouterView />
    </main>
    <ToastHost />
    <DialogHost />
  </div>
</template>
