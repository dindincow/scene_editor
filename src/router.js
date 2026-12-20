import { createRouter, createWebHashHistory } from 'vue-router'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('./views/HomeView.vue') },
    { path: '/library', name: 'library', component: () => import('./views/LibraryView.vue') },
    { path: '/prefabs', name: 'prefabs', component: () => import('./views/PrefabsView.vue') },
    { path: '/spec/:sceneId?', name: 'spec', component: () => import('./views/SpecView.vue'), props: true },
    { path: '/editor/:sceneId', name: 'editor', component: () => import('./views/EditorView.vue'), props: true },
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ]
})
