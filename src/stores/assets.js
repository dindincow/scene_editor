import { defineStore } from 'pinia'
import { ref, reactive, computed, shallowRef } from 'vue'
import * as repo from '../storage/assetRepo.js'
import { db } from '../storage/db.js'
import { SEED_CATEGORIES } from '../core/categories.js'
import { getSetting, setSetting } from '../storage/db.js'
import { assetRefsOfDoc } from '../core/scene.js'
import { ensureDefaultAssets } from '../demo/defaultAssets.js'

export const useAssetStore = defineStore('assets', () => {
  const list = shallowRef([])
  const versions = reactive({})
  const thumbUrls = reactive({})
  const customCategories = ref([])
  const projectUsage = ref(new Map()) // assetId -> count in current project
  const allUsage = ref(new Map())
  const loaded = ref(false)

  const filters = reactive({
    keyword: '',
    category: '',
    style: '',
    direction: '',
    license: '',
    quick: '',
    showArchived: false,
    sort: 'recent'
  })

  const byId = computed(() => new Map(list.value.map((a) => [a.id, a])))

  async function load() {
    // 首次開啟：匯入內建預設素材（之後使用者刪除也不會自動再加）
    try {
      await ensureDefaultAssets()
    } catch (err) {
      console.warn('預設素材載入失敗', err)
    }
    list.value = await repo.listAssets()
    customCategories.value = await getSetting('customCategories', [])
    loaded.value = true
  }

  async function refreshUsage(projectId) {
    const scenes = await db.scenes.toArray()
    const proj = new Map()
    const all = new Map()
    for (const s of scenes) {
      if (s.deletedAt) continue
      for (const r of assetRefsOfDoc(s.doc)) {
        all.set(r.assetId, (all.get(r.assetId) || 0) + 1)
        if (s.projectId === projectId) proj.set(r.assetId, (proj.get(r.assetId) || 0) + 1)
      }
    }
    projectUsage.value = proj
    allUsage.value = all
  }

  const categories = computed(() => [...new Set([...SEED_CATEGORIES, ...customCategories.value, ...list.value.map((a) => a.category)])].filter(Boolean).sort())
  const styles = computed(() => [...new Set(list.value.map((a) => a.style).filter(Boolean))].sort())

  async function addCategory(path) {
    const clean = path.split('/').map((s) => s.trim()).filter(Boolean).join('/')
    if (!clean || categories.value.includes(clean)) return
    customCategories.value = [...customCategories.value, clean]
    await setSetting('customCategories', customCategories.value)
  }

  function matches(a, f = filters) {
    if (!f.showArchived && a.archived) return false
    if (f.keyword) {
      const k = f.keyword.toLowerCase().trim()
      const hay = [a.name, a.originalName, ...(a.aliases || []), ...(a.tags || []), ...Object.values(a.variants || {}).map((v) => v.originalName || '')]
        .join(' ')
        .toLowerCase()
      if (!k.split(/\s+/).every((part) => hay.includes(part))) return false
    }
    if (f.category && !(a.category === f.category || a.category?.startsWith(f.category + '/'))) return false
    if (f.style && a.style !== f.style) return false
    if (f.direction && !a.variants?.[f.direction]) return false
    if (f.license) {
      const lic = a.license || {}
      if (f.license === 'unknown' && !(lic.commercial === 'unknown' || lic.resale === 'unknown')) return false
      if (f.license === 'commercial' && lic.commercial !== 'yes') return false
      if (f.license === 'nocommercial' && lic.commercial !== 'no') return false
    }
    switch (f.quick) {
      case 'favorite':
        return !!a.favorite
      case 'recent':
        return !!a.lastUsedAt
      case 'project':
        return projectUsage.value.has(a.id)
      case 'unused':
        return !allUsage.value.has(a.id)
      case 'missingDir': {
        const keys = Object.keys(a.variants || {})
        const iso = ['NE', 'SE', 'SW', 'NW'].filter((d) => keys.includes(d)).length
        const fb = ['front', 'back'].filter((d) => keys.includes(d)).length
        return (iso > 0 && iso < 4) || fb === 1
      }
      case 'calibrate':
        return !!a.needsCalibration
      case 'license':
        return a.license?.commercial === 'unknown' || a.license?.resale === 'unknown'
      case 'missingImage':
        return !!missingImages.value.has(a.id)
      default:
        return true
    }
  }

  const missingImages = ref(new Set())
  async function checkMissingImages() {
    const keys = new Set(await db.blobs.toCollection().primaryKeys())
    const miss = new Set()
    for (const a of list.value) if (Object.values(a.variants || {}).some((v) => !keys.has(v.hash))) miss.add(a.id)
    missingImages.value = miss
  }

  const filtered = computed(() => {
    const out = list.value.filter((a) => matches(a))
    const s = filters.sort
    if (s === 'name') out.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
    else if (s === 'usage') out.sort((a, b) => (b.usageCount || 0) - (a.usageCount || 0))
    else if (s === 'recentUsed') out.sort((a, b) => (b.lastUsedAt || '').localeCompare(a.lastUsedAt || ''))
    else out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return out
  })

  function thumbUrl(hash) {
    if (!hash) return ''
    if (thumbUrls[hash] === undefined) {
      thumbUrls[hash] = ''
      repo.getThumbBlob(hash).then(async (blob) => {
        if (!blob) blob = await repo.rebuildThumbnail(hash)
        if (blob) thumbUrls[hash] = URL.createObjectURL(blob)
        else thumbUrls[hash] = null
      })
    }
    return thumbUrls[hash]
  }

  function releaseThumbs() {
    for (const k of Object.keys(thumbUrls)) {
      if (thumbUrls[k]) URL.revokeObjectURL(thumbUrls[k])
      delete thumbUrls[k]
    }
  }

  async function ensureVersions(refs) {
    const keys = [...new Set(refs.filter((r) => r.assetId).map((r) => repo.versionKey(r.assetId, r.revision)))]
    const missing = keys.filter((k) => !versions[k])
    if (!missing.length) return
    const rows = await db.assetVersions.bulkGet(missing)
    rows.forEach((row, i) => {
      versions[missing[i]] = row || { missing: true }
    })
  }

  // 只在版本內容可能就地變更時呼叫（補方向圖、修改未被引用版本的錨點）
  function invalidateVersions(assetId) {
    for (const k of Object.keys(versions)) if (k.startsWith(assetId + '@')) delete versions[k]
    versionsTick.value++
  }

  // 快取未命中時延遲載入，載入完成後 versionsTick 遞增讓畫布重繪
  const versionsTick = ref(0)
  const pendingLoads = new Set()
  function lazyLoad(ref) {
    const key = repo.versionKey(ref.assetId, ref.revision)
    if (pendingLoads.has(key) || !ref.assetId) return
    pendingLoads.add(key)
    ensureVersions([ref]).finally(() => {
      pendingLoads.delete(key)
      versionsTick.value++
    })
  }

  // 渲染器使用：物件引用 → 方向圖幾何與圖片 hash
  function resolveRef(ref) {
    const v = versions[repo.versionKey(ref.assetId, ref.revision)]
    if (!v) {
      lazyLoad(ref)
      return { missing: true, loading: true, variant: null, hash: null }
    }
    if (v.missing) return { missing: true, variant: null, hash: null }
    const variant = v.variants?.[ref.variant] || null
    if (!variant) return { missing: true, variant: null, hash: null }
    return { missing: false, variant, hash: variant.hash }
  }

  async function update(asset) {
    await repo.saveAsset(asset)
    replaceInList(asset)
  }

  function replaceInList(asset) {
    const arr = list.value.slice()
    const i = arr.findIndex((a) => a.id === asset.id)
    if (i >= 0) arr[i] = { ...asset }
    else arr.push({ ...asset })
    list.value = arr
  }

  async function toggleFavorite(id) {
    const a = await repo.getAsset(id)
    a.favorite = !a.favorite
    await update(a)
  }

  async function markUsed(id) {
    await repo.bumpUsage(id)
    const a = await repo.getAsset(id)
    if (a) replaceInList(a)
  }

  async function reloadOne(id) {
    const a = await repo.getAsset(id)
    if (a) replaceInList(a)
    else list.value = list.value.filter((x) => x.id !== id)
  }

  return {
    list, versions, versionsTick, filters, filtered, categories, styles, customCategories, byId, loaded, projectUsage, allUsage, missingImages,
    load, refreshUsage, addCategory, matches, thumbUrl, releaseThumbs, ensureVersions, invalidateVersions, resolveRef,
    update, replaceInList, toggleFavorite, markUsed, reloadOne, checkMissingImages
  }
})
