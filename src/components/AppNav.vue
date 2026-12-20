<script setup>
import { RouterLink } from 'vue-router'
</script>

<template>
  <header class="nav">
    <div class="brand">🎬 SceneStudio <span class="faint">場景工作室 V1.0</span></div>
    <nav class="links">
      <RouterLink to="/" exact-active-class="on">專案</RouterLink>
      <RouterLink to="/library" active-class="on">素材庫</RouterLink>
      <RouterLink to="/prefabs" active-class="on">預製物件</RouterLink>
      <RouterLink to="/spec" active-class="on">出圖規格</RouterLink>
    </nav>
  </header>
</template>

<style scoped>
.nav { height: 52px; display: flex; align-items: center; gap: 28px; padding: 0 20px; background: var(--bg-2); border-bottom: 1px solid var(--line); }
.brand { font-weight: 700; font-size: 16px; }
.links { display: flex; gap: 4px; }
.links a { color: var(--text-2); text-decoration: none; padding: 6px 14px; border-radius: 6px; }
.links a:hover { background: var(--bg-3); }
.links a.on { color: #fff; background: var(--accent-soft); }
</style>
