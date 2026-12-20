// 示範資料：以 canvas 自行繪製簡單幾何測試素材，走真實匯入流程
import { importFiles, updateVariantGeometry, getAsset, deleteAsset, findReferences } from '../storage/assetRepo.js'
import { createProject, createScene, listProjects, purgeProject } from '../storage/projectRepo.js'
import { savePrefab, deletePrefab } from '../storage/prefabRepo.js'
import { createSceneDoc, createObject, worldLayerId } from '../core/scene.js'
import { buildPrefab, instantiatePrefab } from '../core/prefab.js'
import { gridToWorld } from '../core/grid.js'
import { db, setSetting } from '../storage/db.js'
import { defaultGrid } from '../core/grid.js'
import { createArea, createSpawn, createNpc, createPortal, createInteraction, nearestStandable, worldToLocalStand, findOwner } from '../core/gameplay.js'

const U = [64, 32]
const V = [-64, 32]

// 使用 OffscreenCanvas：convertToBlob 不受 Chrome 閒置排程延遲（canvas.toBlob 每次可能等 1 秒）
function canvas(w, h) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

async function toFile(c, name) {
  const blob = c.convertToBlob
    ? await c.convertToBlob({ type: 'image/png' })
    : await new Promise((resolve) => c.toBlob(resolve, 'image/png'))
  return new File([blob], name, { type: 'image/png' })
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16)
  const r = Math.min(255, Math.round(((n >> 16) & 255) * f))
  const g = Math.min(255, Math.round(((n >> 8) & 255) * f))
  const b = Math.min(255, Math.round((n & 255) * f))
  return `rgb(${r},${g},${b})`
}

// 等角方塊：a 格沿 U、b 格沿 V、高 h。錨點為前方底角
function isoBox(a, b, h, color, { label = '', pad = 0 } = {}) {
  const w = (a + b) * 64
  const H = (a + b) * 32 + h
  const c = canvas(w + pad * 2, H + pad)
  const ctx = c.getContext('2d')
  ctx.translate(pad, pad)
  const P0 = [b * 64, h]
  const P1 = [P0[0] + a * U[0], P0[1] + a * U[1]]
  const P2 = [P1[0] + b * V[0], P1[1] + b * V[1]]
  const P3 = [P0[0] + b * V[0], P0[1] + b * V[1]]
  const up = (p) => [p[0], p[1] - h]
  const poly = (pts, fill) => {
    ctx.beginPath()
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])))
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
  poly([P3, P2, up(P2), up(P3)], shade(color, 0.75)) // 左前面
  poly([P2, P1, up(P1), up(P2)], shade(color, 0.55)) // 右前面
  poly([up(P0), up(P1), up(P2), up(P3)], shade(color, 1.1)) // 頂面
  if (label) {
    ctx.fillStyle = '#fff'
    ctx.font = 'bold 15px sans-serif'
    ctx.textAlign = 'center'
    const top = up(P0)
    const bottom = up(P2)
    ctx.fillText(label, (top[0] + bottom[0]) / 2, (top[1] + bottom[1]) / 2 + 5)
  }
  const anchor = [(P2[0] + pad) / c.width, 1]
  const collider = [
    [P3[0] - P2[0], P3[1] - P2[1]],
    [P0[0] - P2[0], P0[1] - P2[1]],
    [P1[0] - P2[0], P1[1] - P2[1]],
    [0, 0]
  ]
  return { canvas: c, anchor, collider }
}

function officeRoom() {
  const c = canvas(1920, 1080)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#1f2430'
  ctx.fillRect(0, 0, 1920, 1080)
  const grid = defaultGrid('iso')
  const P = (i, j) => {
    const p = gridToWorld(grid, i, j)
    return [p.x, p.y]
  }
  const N = 13
  // 牆面
  const wallH = 150
  const wall = (a, b, fill) => {
    ctx.beginPath()
    ctx.moveTo(a[0], a[1])
    ctx.lineTo(b[0], b[1])
    ctx.lineTo(b[0], b[1] - wallH)
    ctx.lineTo(a[0], a[1] - wallH)
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()
  }
  wall(P(0, 0), P(N, 0), '#7b8496')
  wall(P(0, 0), P(0, N), '#9aa3b5')
  // 地板格
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const pts = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)]
      ctx.beginPath()
      pts.forEach((p, k) => (k ? ctx.lineTo(...p) : ctx.moveTo(...p)))
      ctx.closePath()
      ctx.fillStyle = (i + j) % 2 ? '#c9b48f' : '#bfa982'
      ctx.fill()
      ctx.strokeStyle = 'rgba(90,70,40,0.35)'
      ctx.stroke()
    }
  }
  // 玻璃會議室示意
  ctx.strokeStyle = 'rgba(140,220,255,0.9)'
  ctx.lineWidth = 3
  const g = [P(8, 0), P(8, 4), P(13, 4)]
  ctx.beginPath()
  g.forEach((p, k) => (k ? ctx.lineTo(...p) : ctx.moveTo(...p)))
  ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.font = 'bold 28px sans-serif'
  ctx.fillText('示範：空辦公室（等角 2:1）', 40, 60)
  ctx.font = '18px sans-serif'
  ctx.fillText('地板格與預設等角網格對齊，原點 (960,160)', 40, 92)
  return c
}

function innRoom() {
  const c = canvas(1920, 1080)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#3b2a1e'
  ctx.fillRect(0, 0, 1920, 260)
  for (let x = 0; x < 1920; x += 160) {
    ctx.fillStyle = '#5a3d27'
    ctx.fillRect(x + 10, 40, 140, 180)
    ctx.strokeStyle = '#2a1a10'
    ctx.lineWidth = 4
    ctx.strokeRect(x + 10, 40, 140, 180)
  }
  for (let y = 260; y < 1080; y += 48) {
    ctx.fillStyle = (y / 48) % 2 ? '#8a6a48' : '#7d5f40'
    ctx.fillRect(0, y, 1920, 48)
    ctx.strokeStyle = 'rgba(40,25,10,0.4)'
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(1920, y)
    ctx.stroke()
  }
  ctx.fillStyle = '#ffe9c4'
  ctx.font = 'bold 30px serif'
  ctx.fillText('示範：古代客棧（斜俯視）', 40, 310)
  return c
}

function flatSprite(w, h, draw) {
  const c = canvas(w, h)
  draw(c.getContext('2d'), w, h)
  return c
}

function person(color = '#34d399', h = 170) {
  return flatSprite(60, h + 6, (ctx) => {
    ctx.fillStyle = 'rgba(0,0,0,0.3)'
    ctx.beginPath()
    ctx.ellipse(30, h, 22, 6, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = color
    ctx.fillRect(18, h * 0.22, 24, h * 0.5)
    ctx.fillRect(18, h * 0.7, 9, h * 0.3)
    ctx.fillRect(33, h * 0.7, 9, h * 0.3)
    ctx.beginPath()
    ctx.arc(30, h * 0.12, h * 0.1, 0, Math.PI * 2)
    ctx.fill()
  })
}

async function buildDemoFiles() {
  const files = []
  const geometry = {}
  const add = async (name, art) => {
    files.push(await toFile(art.canvas || art, name))
    if (art.anchor) geometry[name] = { anchor: art.anchor, collider: art.collider }
  }
  await add('demo_office_room.png', officeRoom())
  await add('demo_inn_room.png', innRoom())
  await add('demo_counter_SE.png', isoBox(3, 1, 32, '#b7793f', { label: '櫃檯' }))
  await add('demo_counter_SW.png', isoBox(1, 3, 44, '#a0522d', { label: '櫃檯' }))
  await add('demo_desk_SE.png', isoBox(2, 1, 26, '#8b6f47', { label: '桌' }))
  await add('demo_desk_SW.png', isoBox(1, 2, 26, '#8b6f47', { label: '桌' }))
  await add('demo_chair_front.png', isoBox(1, 1, 36, '#2563eb', { label: '椅' }))
  await add('demo_chair_back.png', isoBox(1, 1, 52, '#1e40af', { label: '椅背' }))
  const computer = flatSprite(70, 70, (ctx) => {
    ctx.fillStyle = '#111827'
    ctx.fillRect(5, 0, 60, 42)
    ctx.fillStyle = '#38bdf8'
    ctx.fillRect(10, 5, 50, 32)
    ctx.fillStyle = '#374151'
    ctx.fillRect(30, 42, 10, 16)
    ctx.fillRect(15, 58, 40, 10)
  })
  await add('demo_computer.png', { canvas: computer, anchor: [0.5, 1], collider: null })
  const poster = flatSprite(120, 160, (ctx) => {
    ctx.fillStyle = '#f43f5e'
    ctx.fillRect(0, 0, 120, 160)
    ctx.fillStyle = '#fff'
    ctx.font = 'bold 26px sans-serif'
    ctx.fillText('廣告', 32, 70)
    ctx.font = '14px sans-serif'
    ctx.fillText('SALE 50%', 26, 110)
  })
  await add('demo_poster.png', { canvas: poster, anchor: [0.5, 1], collider: null })
  const plant = flatSprite(80, 120, (ctx) => {
    ctx.fillStyle = '#92400e'
    ctx.fillRect(22, 80, 36, 38)
    ctx.fillStyle = '#16a34a'
    for (const [x, y, r] of [[40, 50, 26], [24, 62, 18], [56, 60, 18], [40, 26, 18]]) {
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
  })
  await add('demo_plant.png', { canvas: plant, anchor: [0.5, 1], collider: null })
  await add('demo_person.png', { canvas: person(), anchor: [0.5, 0.965], collider: null })
  const table = flatSprite(200, 130, (ctx) => {
    ctx.fillStyle = '#4a2c17'
    ctx.fillRect(20, 50, 14, 78)
    ctx.fillRect(166, 50, 14, 78)
    ctx.fillStyle = '#6b3f1f'
    ctx.fillRect(0, 20, 200, 40)
    ctx.fillStyle = '#7c4a26'
    ctx.fillRect(0, 10, 200, 14)
    ctx.fillStyle = '#ffe9c4'
    ctx.font = 'bold 16px serif'
    ctx.fillText('八仙桌', 75, 46)
  })
  await add('demo_table.png', { canvas: table, anchor: [0.5, 1], collider: [[-100, -30], [100, -30], [100, 0], [-100, 0]] })
  const benchFront = flatSprite(180, 60, (ctx) => {
    ctx.fillStyle = '#5b3a1e'
    ctx.fillRect(10, 20, 10, 40)
    ctx.fillRect(160, 20, 10, 40)
    ctx.fillStyle = '#8a5a2b'
    ctx.fillRect(0, 10, 180, 16)
  })
  await add('demo_bench_front.png', { canvas: benchFront, anchor: [0.5, 1], collider: [[-90, -12], [90, -12], [90, 0], [-90, 0]] })
  const benchLeft = flatSprite(50, 120, (ctx) => {
    ctx.fillStyle = '#5b3a1e'
    ctx.fillRect(15, 10, 10, 110)
    ctx.fillStyle = '#8a5a2b'
    ctx.fillRect(8, 0, 34, 110)
  })
  await add('demo_bench_left.png', { canvas: benchLeft, anchor: [0.5, 1], collider: [[-17, -110], [17, -110], [17, 0], [-17, 0]] })
  const screenArt = flatSprite(260, 200, (ctx) => {
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 2 ? '#c2a878' : '#d6bf8f'
      ctx.fillRect(i * 65, 0, 63, 190)
      ctx.strokeStyle = '#5a3d27'
      ctx.lineWidth = 4
      ctx.strokeRect(i * 65, 0, 63, 190)
    }
    ctx.fillStyle = '#5a3d27'
    ctx.fillRect(0, 188, 260, 12)
  })
  await add('demo_screen.png', { canvas: screenArt, anchor: [0.5, 1], collider: [[-130, -10], [130, -10], [130, 0], [-130, 0]] })
  const lantern = flatSprite(60, 110, (ctx) => {
    ctx.strokeStyle = '#222'
    ctx.beginPath()
    ctx.moveTo(30, 0)
    ctx.lineTo(30, 20)
    ctx.stroke()
    ctx.fillStyle = '#dc2626'
    ctx.beginPath()
    ctx.ellipse(30, 60, 26, 38, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#facc15'
    ctx.fillRect(18, 18, 24, 6)
    ctx.fillRect(18, 96, 24, 6)
  })
  await add('demo_lantern.png', { canvas: lantern, anchor: [0.5, 0], collider: null })
  return { files, geometry }
}

const CATEGORY = {
  office_room: '共用/參考底圖',
  inn_room: '共用/參考底圖',
  counter: '都市/家具',
  desk: '都市/家具',
  chair: '都市/家具',
  computer: '都市/設備',
  poster: '都市/陳設',
  plant: '都市/陳設',
  person: '共用/角色比例尺',
  table: '武俠/家具',
  bench: '武俠/家具',
  screen: '武俠/家具',
  lantern: '武俠/裝飾'
}
const NAMES = {
  office_room: '示範空辦公室',
  inn_room: '示範客棧底圖',
  counter: '接待櫃檯',
  desk: '辦公桌',
  chair: '辦公椅',
  computer: '電腦',
  poster: '廣告海報',
  plant: '盆栽',
  person: '比例角色',
  table: '八仙桌',
  bench: '長凳',
  screen: '屏風',
  lantern: '燈籠'
}

export async function seedDemo(onProgress = () => {}) {
  onProgress('繪製示範素材')
  const { files, geometry } = await buildDemoFiles()
  onProgress('匯入示範素材')
  const results = await importFiles(files, { category: '未分類', setName: '示範素材', tags: ['demo'], autoTrim: false, mergeDirections: true })
  const ids = {}
  for (const r of results) {
    if (!r.assetId) continue
    const key = r.name.replace(/^demo_/, '').replace(/\.png$/, '').replace(/_(SE|SW|front|back|left)$/, '')
    ids[key] = r.assetId
  }
  // 設定名稱、分類、風格、錨點與碰撞
  for (const [key, id] of Object.entries(ids)) {
    const a = await getAsset(id)
    a.name = NAMES[key] || a.name
    a.category = CATEGORY[key] || '未分類'
    a.style = ['table', 'bench', 'screen', 'lantern', 'inn_room'].includes(key) ? '古代' : '現代'
    a.tags = [...new Set([...a.tags, 'demo', a.style])]
    a.needsCalibration = false
    a.license.commercial = 'yes'
    a.license.resale = 'yes'
    a.license.author = 'SceneStudio 自製測試素材'
    await db.assets.put(a)
    for (const [dir, v] of Object.entries(a.variants)) {
      const g = geometry[v.originalName]
      if (g) await updateVariantGeometry(id, dir, { anchor: g.anchor, collider: g.collider || null })
    }
  }
  const asset = async (key) => getAsset(ids[key])

  onProgress('建立示範專案')
  const project = await createProject({ name: '示範專案', profileId: 'profile-modern-iso', isDemo: true })

  // 古代客棧先建立文件，讓兩個場景的傳送點能互相指向
  const inn = createSceneDoc({ projectId: project.id, name: '古代客棧', grid: { type: 'ortho', origin: [0, 0], u: [64, 0], v: [0, 48], step: 1 } })

  // 現代廣告公司
  const office = createSceneDoc({ projectId: project.id, name: '廣告公司大廳', gridType: 'iso' })
  const room = await asset('office_room')
  office.background = { assetId: room.id, revision: room.revision, variant: room.defaultVariant, x: 960, y: 1080, scale: [1, 1], opacity: 1, visible: true, locked: true }
  const wl = worldLayerId(office)
  const grid = office.grid
  const place = async (key, i, j, variant, extra = {}) => {
    const a = await asset(key)
    const p = gridToWorld(grid, i, j)
    const o = createObject({ assetId: a.id, revision: a.revision, variant: variant || a.defaultVariant, layerId: wl, x: p.x, y: p.y, name: a.name })
    o.collider = a.variants[o.variant].collider || null
    Object.assign(o, extra)
    office.objects.push(o)
    return o
  }
  const counter = await place('counter', 4, 2, 'SE')
  const pc = await place('computer', 3.5, 1.5, 'default', { depthOffset: 2 })
  await place('desk', 6, 6, 'SE')
  await place('chair', 6, 7, 'front')
  await place('plant', 1, 1, 'default')
  const posterAsset = await asset('poster')
  const fgLayer = office.layers.find((l) => l.role === 'foreground')
  office.objects.push({ ...createObject({ assetId: posterAsset.id, revision: posterAsset.revision, variant: 'default', layerId: office.layers.find((l) => l.role === 'ground').id, x: 700, y: 210, name: '牆上海報' }) })
  void fgLayer
  await place('person', 7, 3, 'default')
  const officeFromInn = addOfficeGame(office, counter, inn)
  await createScene(project.id, { doc: office })

  // 預製物件：接待區 A（櫃檯＋電腦）
  const recPrefab = buildPrefab([counter, pc], office.layers, { name: '接待區 A', category: '都市/預製組合' })
  recPrefab.isDemo = true
  await savePrefab(recPrefab)

  // 古代客棧
  const innRoomA = await asset('inn_room')
  inn.background = { assetId: innRoomA.id, revision: innRoomA.revision, variant: innRoomA.defaultVariant, x: 960, y: 1080, scale: [1, 1], opacity: 1, visible: true, locked: true }
  const iwl = worldLayerId(inn)
  const table = await asset('table')
  const bench = await asset('bench')
  const mk = (a, variant, x, y) => {
    const o = createObject({ assetId: a.id, revision: a.revision, variant, layerId: iwl, x, y, name: a.name })
    o.collider = a.variants[variant]?.collider || null
    return o
  }
  const setObjs = [mk(table, 'default', 640, 624), mk(bench, 'front', 640, 576), mk(bench, 'front', 640, 720), mk(bench, 'left', 490, 672), mk(bench, 'left', 790, 672)]
  const innPrefab = buildPrefab(setObjs, inn.layers, { name: '客棧一桌四凳', category: '武俠/預製組合' })
  innPrefab.isDemo = true
  await savePrefab(innPrefab)
  for (const [x, y] of [[640, 624], [1280, 816]]) {
    const r = instantiatePrefab(innPrefab, x, y + 96, inn.layers)
    if (r.group) inn.groups.push(r.group)
    inn.objects.push(...r.objects)
  }
  const scr = await asset('screen')
  inn.objects.push(mk(scr, 'default', 1500, 480))
  const lan = await asset('lantern')
  const lightLayer = inn.layers.find((l) => l.role === 'foreground')
  for (const x of [400, 960, 1520]) inn.objects.push({ ...mk(lan, 'default', x, 250), layerId: lightLayer.id })
  const per = await asset('person')
  inn.objects.push(mk(per, 'default', 1100, 700))
  addInnGame(inn, office, officeFromInn)
  await createScene(project.id, { doc: inn })
  // 大廳的門此時才知道客棧出生點 ID，寫回大廳場景
  const officeRec = await db.scenes.get(office.sceneId)
  officeRec.doc.portals = JSON.parse(JSON.stringify(office.portals))
  await db.scenes.put(officeRec)
  await setSetting('demoSeeded', true)
  return project
}

// 一鍵清除示範資料：只刪除未被使用者專案引用的示範內容
export async function clearDemo() {
  const projects = await listProjects({ includeDeleted: true })
  for (const p of projects.filter((x) => x.isDemo)) await purgeProject(p.id)
  for (const p of await db.prefabs.toArray()) if (p.isDemo) await deletePrefab(p.id)
  const demoAssets = (await db.assets.toArray()).filter((a) => a.tags?.includes('demo'))
  const kept = []
  for (const a of demoAssets) {
    const refs = await findReferences(a.id)
    if (refs.length) kept.push(a.name)
    else await deleteAsset(a.id)
  }
  await setSetting('demoSeeded', false)
  return { kept }
}

// ---------- 第二份測試資料：可走區、阻擋、NPC、互動、屏風與跨房門 ----------
function standNear(doc, x, y, ignore = null) {
  return nearestStandable(doc, x, y, 8, { ignore }) || { x, y }
}

function addOfficeGame(office, counter, inn) {
  const grid = office.grid
  const P = (i, j) => {
    const p = gridToWorld(grid, i, j)
    return [p.x, p.y]
  }
  office.walkAreas.push({ ...createArea([P(0.3, 0.3), P(12.7, 0.3), P(12.7, 12.7), P(0.3, 12.7)], 'wa'), name: '大廳地板' })
  office.blockAreas.push({ ...createArea([P(8, 0), P(13, 0), P(13, 4), P(8, 4)], 'ba'), name: '玻璃會議室' })
  const main = createSpawn(...P(6, 10.5))
  main.name = '大廳入口'
  const fromInn = createSpawn(...P(10.2, 10.6))
  fromInn.name = '從客棧回來'
  fromInn.facing = 'NW'
  office.spawns.push(main, fromInn)
  const door = createPortal([P(10.6, 11.6), P(12.6, 11.6), P(12.6, 12.6), P(10.6, 12.6)])
  door.name = '往客棧的門'
  door.targetSceneId = inn.sceneId
  office.portals.push(door)
  // 接待員站在櫃檯後方
  const npcPos = standNear(office, ...P(3, 1.4))
  const npc = createNpc(npcPos.x, npcPos.y)
  npc.name = '接待員'
  npc.facing = 'SE'
  npc.eventId = 'dialogue.open'
  npc.payload = { speaker: '接待員', text: '歡迎來到星光廣告！要洽談通告請到櫃檯前。' }
  office.npcs.push(npc)
  // 櫃檯前方的洽談通告互動
  const owner = findOwner(office, counter.id)
  const front = standNear(office, counter.x + 30, counter.y + 46)
  const local = worldToLocalStand(owner, front.x, front.y).map((n) => Math.round(n))
  const it = createInteraction(counter.id, local)
  it.name = '洽談通告'
  it.standByVariant = { [counter.variant]: [...local] }
  it.eventId = 'ad.offer'
  it.payload = { title: '飲料廣告拍攝', reward: 3000, text: '下週一早上九點，攝影棚 B。' }
  office.interactions.push(it)
  return { door, fromInn }
}

function addInnGame(inn, office, { door, fromInn }) {
  inn.walkAreas.push({ ...createArea([[20, 300], [1900, 300], [1900, 1066], [20, 1066]], 'wa'), name: '客棧地板' })
  const main = createSpawn(960, 960)
  main.name = '客棧大門'
  main.facing = 'back'
  const fromOffice = createSpawn(330, 930)
  fromOffice.name = '從大廳進來'
  fromOffice.facing = 'right'
  inn.spawns.push(main, fromOffice)
  const back = createPortal([[40, 960], [220, 960], [220, 1060], [40, 1060]])
  back.name = '往大廳的門'
  back.targetSceneId = office.sceneId
  back.targetSpawnId = fromInn.id
  inn.portals.push(back)
  door.targetSpawnId = fromOffice.id
  // 掌櫃站在屏風前
  const pos = standNear(inn, 1500, 540)
  const npc = createNpc(pos.x, pos.y)
  npc.name = '掌櫃'
  npc.facing = 'front'
  npc.eventId = 'dialogue.open'
  npc.payload = { speaker: '掌櫃', text: '客官裡面請！屏風後是雅座。' }
  inn.npcs.push(npc)
}
