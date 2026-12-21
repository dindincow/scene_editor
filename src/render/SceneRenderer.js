import Konva from 'konva'
import { drawOrder } from '../core/sort.js'
import { displaySize, variantCrop, objectMatrix, invertMatrix, applyMatrix, objectBounds } from '../core/transform.js'
import { pointerToWorld, zoomAround, snapPoint, gridLines } from '../core/grid.js'
import { loadImage, getLoadedImage, getAlphaMask, missingPlaceholder, isFailed } from './imageCache.js'

const PLACEHOLDER_VARIANT = { size: [128, 128], crop: [0, 0, 128, 128], anchor: [0.5, 1], baseScale: 1 }

// 依物件資料設定 Konva.Image 屬性（編輯器與匯出共用）
export function applyImageNode(node, obj, info, image) {
  const missing = !info || info.missing || !image
  const variant = missing ? PLACEHOLDER_VARIANT : info.variant
  const crop = missing ? [0, 0, 128, 128] : variantCrop(variant)
  const [w, h] = missing ? [128, 128] : displaySize(variant)
  const anchor = variant.anchor || [0.5, 1]
  node.setAttrs({
    image: missing ? (info?.loading ? null : missingPlaceholder()) : image,
    x: obj.x,
    y: obj.y,
    width: w,
    height: h,
    crop: { x: crop[0], y: crop[1], width: crop[2], height: crop[3] },
    offsetX: anchor[0] * w,
    offsetY: anchor[1] * h,
    scaleX: (obj.scale?.[0] ?? 1) * (obj.flipX ? -1 : 1),
    scaleY: (obj.scale?.[1] ?? 1) * (obj.flipY ? -1 : 1),
    rotation: obj.rotation || 0,
    opacity: obj.opacity ?? 1,
    visible: obj.visible !== false
  })
}

export class SceneRenderer {
  /**
   * @param {HTMLElement} container
   * @param {object} opts { resolve(ref) => {variant, hash, missing}, callbacks }
   */
  constructor(container, opts) {
    this.container = container
    this.resolve = opts.resolve
    this.cb = opts.callbacks || {}
    this.doc = null
    this.awaitingImages = new Set()
    this.renderQueued = false
    this.view = { zoom: 1, pan: { x: 0, y: 0 } }
    this.selection = []
    this.nodes = new Map()
    this.layerGroups = new Map()
    this.tool = 'select'
    this.spaceDown = false
    this.altDown = false
    this.drag = null
    this.stage = new Konva.Stage({ container, width: container.clientWidth || 800, height: container.clientHeight || 600 })
    this.content = new Konva.Layer({ listening: false })
    this.overlay = new Konva.Layer()
    this.stage.add(this.content)
    this.stage.add(this.overlay)

    this.sceneBg = new Konva.Rect({ x: 0, y: 0, width: 100, height: 100, listening: false, fillPatternImage: checkerPattern() })
    this.content.add(this.sceneBg)
    this.bgNode = new Konva.Image({ listening: false, visible: false })
    this.content.add(this.bgNode)

    this.gridShape = new Konva.Shape({ listening: false, sceneFunc: (ctx) => this.drawGrid(ctx) })
    this.boundsRect = new Konva.Rect({ listening: false, stroke: '#7c8cff', strokeWidth: 1, strokeScaleEnabled: false, dash: [6, 4] })
    this.groupOutline = new Konva.Rect({ listening: false, stroke: '#facc15', strokeWidth: 1, strokeScaleEnabled: false, dash: [4, 4], visible: false })
    this.transformer = new Konva.Transformer({
      rotateEnabled: true,
      keepRatio: true,
      shouldOverdrawWholeArea: false,
      ignoreStroke: true,
      anchorSize: 9,
      borderStroke: '#60a5fa',
      anchorStroke: '#60a5fa',
      boundBoxFunc: (oldBox, newBox) => (Math.abs(newBox.width) < 2 || Math.abs(newBox.height) < 2 ? oldBox : newBox)
    })
    this.marquee = new Konva.Rect({ listening: false, visible: false, fill: 'rgba(96,165,250,0.15)', stroke: '#60a5fa', strokeWidth: 1, strokeScaleEnabled: false })
    this.snapHint = new Konva.Circle({ listening: false, visible: false, radius: 5, stroke: '#facc15', strokeWidth: 2, strokeScaleEnabled: false })
    this.ghost = new Konva.Image({ listening: false, visible: false, opacity: 0.55 })
    this.calib = new Konva.Group({ listening: false })
    this.guideShape = new Konva.Shape({ listening: false, sceneFunc: (ctx) => this.drawGuides(ctx._context) })
    this.gameShape = new Konva.Shape({ listening: false, sceneFunc: (ctx) => this.cb.drawGame?.(ctx._context, this.view.zoom) })
    this.refPerson = createRefPerson()
    this.refPerson.visible(false)
    this.refPerson.on('dragend', () => this.cb.onRefPersonMove?.({ x: this.refPerson.x(), y: this.refPerson.y() }))
    this.overlay.add(this.gridShape, this.guideShape, this.gameShape, this.boundsRect, this.groupOutline, this.ghost, this.calib, this.refPerson, this.transformer, this.marquee, this.snapHint)

    this.transformer.on('transformend', () => this.commitTransform())
    this.bindEvents()
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
  }

  destroy() {
    this.resizeObserver.disconnect()
    window.removeEventListener('keydown', this._keydown, true)
    window.removeEventListener('keyup', this._keyup, true)
    window.removeEventListener('blur', this._blur)
    this.stage.destroy()
  }

  resize() {
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    if (w && h) {
      this.stage.size({ width: w, height: h })
      this.overlay.batchDraw()
    }
  }

  // ---------- 視圖 ----------
  setView(view) {
    this.view = { zoom: view.zoom, pan: { ...view.pan } }
    this.stage.position(this.view.pan)
    this.stage.scale({ x: this.view.zoom, y: this.view.zoom })
    this.transformer.forceUpdate()
    this.stage.batchDraw()
  }

  screenToWorld(clientX, clientY) {
    const rect = this.container.getBoundingClientRect()
    return pointerToWorld({ x: clientX - rect.left, y: clientY - rect.top }, this.view.pan, this.view.zoom)
  }

  pointerWorld() {
    const p = this.stage.getPointerPosition()
    if (!p) return null
    return pointerToWorld(p, this.view.pan, this.view.zoom)
  }

  // ---------- 渲染 ----------
  render(doc) {
    this.doc = doc
    if (!doc) return
    const [W, H] = doc.size
    this.sceneBg.size({ width: W, height: H })
    this.boundsRect.size({ width: W, height: H })
    this.renderBackground(doc)
    const seen = new Set()
    const groups = drawOrder(doc, { includeNpcs: true })
    groups.forEach(({ layer, objects }, layerIndex) => {
      let g = this.layerGroups.get(layer.id)
      if (!g) {
        g = new Konva.Group({ listening: false })
        this.layerGroups.set(layer.id, g)
        this.content.add(g)
      }
      g.visible(layer.visible !== false)
      g.zIndex(layerIndex + 2)
      objects.forEach((obj, index) => {
        seen.add(obj.id)
        let node = this.nodes.get(obj.id)
        if (!node) {
          node = new Konva.Image({ listening: false, perfectDrawEnabled: false })
          node.setAttr('objectId', obj.id)
          node.setAttr('isNpc', !!obj.isNpc)
          this.nodes.set(obj.id, node)
        }
        if (node.getParent() !== g) node.moveTo(g)
        this.updateNode(node, obj)
        if (node.zIndex() !== index) node.zIndex(index)
      })
    })
    for (const [layerId, g] of this.layerGroups) {
      if (!doc.layers.some((l) => l.id === layerId)) {
        g.destroy()
        this.layerGroups.delete(layerId)
      }
    }
    for (const [id, node] of this.nodes) {
      if (!seen.has(id)) {
        node.destroy()
        this.nodes.delete(id)
      }
    }
    this.setSelection(this.selection.filter((id) => this.nodes.has(id)))
    this.content.batchDraw()
    this.overlay.batchDraw()
  }

  scheduleRender() {
    if (this.renderQueued) return
    this.renderQueued = true
    requestAnimationFrame(() => {
      this.renderQueued = false
      if (this.doc) this.render(this.doc)
    })
  }

  updateNode(node, obj) {
    if (obj.isNpc && !obj.assetId) {
      applyImageNode(node, obj, { variant: NPC_VARIANT }, npcPlaceholder())
      return
    }
    const info = this.resolve(obj)
    let image = null
    if (info && !info.missing) {
      image = getLoadedImage(info.hash)
      if (!image && !isFailed(info.hash)) {
        info.loading = true
        // 每個 hash 只掛一次回呼，載完後合併成下一格重畫一次；否則每次重畫都會再掛回呼，物件多時呈指數爆量而卡死
        if (!this.awaitingImages.has(info.hash)) {
          this.awaitingImages.add(info.hash)
          loadImage(info.hash).finally(() => {
            this.awaitingImages.delete(info.hash)
            this.scheduleRender()
          })
        }
      } else if (!image) info.missing = true
    }
    applyImageNode(node, obj, info, image)
  }

  renderBackground(doc) {
    const bg = doc.background
    if (!bg) {
      this.bgNode.visible(false)
      return
    }
    this.updateNode(this.bgNode, { ...bg, scale: bg.scale || [1, 1], rotation: 0, opacity: bg.opacity ?? 1 })
    this.bgNode.visible(bg.visible !== false)
  }

  drawGrid(ctx) {
    const doc = this.doc
    if (!doc || !doc.view?.showGrid || doc.grid?.type === 'free') return
    const { zoom, pan } = this.view
    const vis = {
      x: Math.max(0, -pan.x / zoom),
      y: Math.max(0, -pan.y / zoom),
      width: 0,
      height: 0
    }
    vis.width = Math.min(doc.size[0], (this.stage.width() - pan.x) / zoom) - vis.x
    vis.height = Math.min(doc.size[1], (this.stage.height() - pan.y) / zoom) - vis.y
    if (vis.width <= 0 || vis.height <= 0) return
    const lines = gridLines(doc.grid, vis, 600)
    const c = ctx._context
    c.save()
    c.beginPath()
    c.rect(0, 0, doc.size[0], doc.size[1])
    c.clip()
    // 雙層描線：深色底線＋亮色線，淺色或深色底圖上都看得清楚；濃度可調
    const strength = doc.view?.gridStrength ?? 0.8
    c.beginPath()
    for (const [x1, y1, x2, y2] of lines) {
      c.moveTo(x1, y1)
      c.lineTo(x2, y2)
    }
    c.lineWidth = 3 / zoom
    c.strokeStyle = `rgba(10, 20, 30, ${0.35 * strength})`
    c.stroke()
    c.lineWidth = 1.25 / zoom
    c.strokeStyle = `rgba(120, 240, 210, ${0.95 * strength})`
    c.stroke()
    const o = doc.grid.origin
    c.fillStyle = '#f472b6'
    c.beginPath()
    c.arc(o[0], o[1], 4 / zoom, 0, Math.PI * 2)
    c.fill()
    c.restore()
  }

  // 單選物件時：通過錨點（腳底）的水平／垂直虛線，方便對齊
  drawGuides(c) {
    if (!this.doc || this.selection.length !== 1 || this.drag?.type === 'move') return
    const o = this.doc.objects.find((x) => x.id === this.selection[0])
    if (!o) return
    const z = this.view.zoom
    const [W, H] = this.doc.size
    c.save()
    c.setLineDash([6 / z, 5 / z])
    c.lineWidth = 1.2 / z
    c.strokeStyle = 'rgba(45, 214, 166, 0.9)'
    c.beginPath()
    c.moveTo(-4000, o.y)
    c.lineTo(W + 4000, o.y)
    c.moveTo(o.x, -4000)
    c.lineTo(o.x, H + 4000)
    c.stroke()
    c.setLineDash([])
    c.beginPath()
    c.arc(o.x, o.y, 4.5 / z, 0, Math.PI * 2)
    c.fillStyle = '#fff'
    c.fill()
    c.lineWidth = 2 / z
    c.stroke()
    c.restore()
  }

  redrawOverlay() {
    this.overlay.batchDraw()
  }

  // ---------- 選取 ----------
  setSelection(ids) {
    this.selection = [...ids]
    const nodes = ids.map((id) => this.nodes.get(id)).filter(Boolean)
    const objs = ids.map((id) => this.doc?.objects.find((o) => o.id === id)).filter(Boolean)
    const allLocked = objs.length && objs.every((o) => o.locked || this.isLayerLocked(o.layerId))
    this.transformer.nodes(allLocked ? [] : nodes)
    const multi = nodes.length > 1
    this.transformer.rotateEnabled(!multi)
    this.transformer.keepRatio(true)
    this.transformer.enabledAnchors(multi ? ['top-left', 'top-right', 'bottom-left', 'bottom-right'] : ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'])
    this.updateGroupOutline()
    this.overlay.batchDraw()
  }

  updateGroupOutline() {
    const objs = this.selection.map((id) => this.doc?.objects.find((o) => o.id === id)).filter(Boolean)
    if (objs.length > 1) {
      const boxes = objs.map((o) => objectBounds(o, this.resolveVariant(o)))
      const x = Math.min(...boxes.map((b) => b.x))
      const y = Math.min(...boxes.map((b) => b.y))
      const r = Math.max(...boxes.map((b) => b.x + b.width))
      const b = Math.max(...boxes.map((b) => b.y + b.height))
      this.groupOutline.setAttrs({ x, y, width: r - x, height: b - y, visible: true })
    } else this.groupOutline.visible(false)
  }

  resolveVariant(obj) {
    const info = this.resolve(obj)
    return info && !info.missing ? info.variant : PLACEHOLDER_VARIANT
  }

  isLayerLocked(layerId) {
    return !!this.doc?.layers.find((l) => l.id === layerId)?.locked
  }

  isLayerHidden(layerId) {
    return this.doc?.layers.find((l) => l.id === layerId)?.visible === false
  }

  // 透明區域點穿：依繪製順序由上往下，檢查遮罩 alpha
  pick(wx, wy, { includeLocked = false } = {}) {
    if (!this.doc) return null
    const order = drawOrder(this.doc)
    for (let li = order.length - 1; li >= 0; li--) {
      const { layer, objects } = order[li]
      if (layer.visible === false || (!includeLocked && layer.locked)) continue
      for (let i = objects.length - 1; i >= 0; i--) {
        const o = objects[i]
        if (o.isNpc) continue
        if (o.visible === false || (!includeLocked && o.locked)) continue
        if (this.hitTest(o, wx, wy)) return o.id
      }
    }
    return null
  }

  hitTest(obj, wx, wy) {
    const info = this.resolve(obj)
    const variant = info && !info.missing ? info.variant : PLACEHOLDER_VARIANT
    const inv = invertMatrix(objectMatrix(obj, variant))
    if (!inv) return false
    const p = applyMatrix(inv, wx, wy)
    const [w, h] = displaySize(variant)
    if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) return false
    if (!info || info.missing) return true
    const mask = getAlphaMask(info.hash)
    if (!mask) return true
    const crop = variantCrop(variant)
    const sx = crop[0] + (p.x / w) * crop[2]
    const sy = crop[1] + (p.y / h) * crop[3]
    const mx = Math.min(mask.w - 1, Math.floor(sx * mask.ratio))
    const my = Math.min(mask.h - 1, Math.floor(sy * mask.ratio))
    return mask.alpha[my * mask.w + mx] > 20
  }

  // ---------- 事件 ----------
  bindEvents() {
    const stage = this.stage
    this.container.addEventListener('contextmenu', (e) => e.preventDefault())
    stage.on('wheel', (e) => {
      e.evt.preventDefault()
      const p = stage.getPointerPosition()
      const factor = e.evt.deltaY > 0 ? 1 / 1.1 : 1.1
      const next = zoomAround(this.view, p, this.view.zoom * factor)
      this.setView(next)
      this.cb.onViewChange?.(next)
    })
    stage.on('mousedown touchstart', (e) => this.onDown(e))
    stage.on('mousemove touchmove', (e) => this.onMove(e))
    stage.on('mouseup touchend', (e) => this.onUp(e))
    stage.on('dblclick', () => {
      const w = this.pointerWorld()
      if (w && this.tool === 'select' && this.cb.onGameDblClick?.(w)) return
      const id = w && this.pick(w.x, w.y)
      this.cb.onDblClick?.(id)
    })
    stage.on('mouseleave', () => this.cb.onPointerWorld?.(null))
    this._keydown = (e) => {
      if (e.code === 'Space' && !isTyping(e)) {
        this.spaceDown = true
        this.container.style.cursor = 'grab'
        e.preventDefault()
      }
      if (e.key === 'Alt') {
        this.altDown = true
        e.preventDefault()
      }
      if (e.key === 'Escape' && this.drag?.type === 'move') {
        this.cancelDrag()
        e.stopPropagation()
      }
    }
    this._keyup = (e) => {
      if (e.code === 'Space') {
        this.spaceDown = false
        this.container.style.cursor = ''
      }
      if (e.key === 'Alt') this.altDown = false
    }
    this._blur = () => {
      this.spaceDown = false
      this.altDown = false
    }
    window.addEventListener('keydown', this._keydown, true)
    window.addEventListener('keyup', this._keyup, true)
    window.addEventListener('blur', this._blur)
  }

  onDown(e) {
    const evt = e.evt
    const target = e.target
    if (target?.getParent?.() instanceof Konva.Transformer || target?.hasName?.('_anchor')) return
    if (target && target !== this.stage && this.refPerson.isAncestorOf?.(target)) return
    const p = this.stage.getPointerPosition()
    if (!p) return
    if (evt.button === 1 || evt.button === 2 || this.spaceDown || (this.tool === 'pan' && evt.button === 0)) {
      evt.preventDefault?.()
      this.drag = { type: 'pan', start: p, pan: { ...this.view.pan } }
      this.container.style.cursor = 'grabbing'
      return
    }
    const w = pointerToWorld(p, this.view.pan, this.view.zoom)
    if (this.tool === 'select' && this.cb.onGamePointer?.('down', w, evt, { pickObject: () => this.pick(w.x, w.y) })) {
      this.drag = { type: 'game' }
      return
    }
    if (this.tool !== 'select') {
      this.cb.onToolClick?.(w, evt)
      return
    }
    const id = this.pick(w.x, w.y)
    const additive = evt.shiftKey || evt.ctrlKey || evt.metaKey
    if (id) {
      const wasSelected = this.selection.includes(id)
      let sel = this.selection
      if (additive && wasSelected) {
        sel = this.cb.onSelect?.([id], { toggle: true }) || sel
        return
      }
      if (!wasSelected) sel = this.cb.onSelect?.([id], { additive }) || [id]
      this.beginMove(sel, id, w)
    } else {
      this.drag = { type: 'marquee', start: w, additive }
      this.marquee.setAttrs({ x: w.x, y: w.y, width: 0, height: 0, visible: true })
    }
  }

  beginMove(sel, primaryId, w) {
    const doc = this.doc
    const movable = sel
      .map((id) => doc.objects.find((o) => o.id === id))
      .filter((o) => o && !o.locked && !this.isLayerLocked(o.layerId))
    if (!movable.length) return
    const primary = movable.find((o) => o.id === primaryId) || movable[0]
    this.drag = {
      type: 'move',
      start: w,
      moved: false,
      primary: { x: primary.x, y: primary.y },
      items: movable.map((o) => ({ id: o.id, x: o.x, y: o.y, node: this.nodes.get(o.id) }))
    }
  }

  onMove(e) {
    const p = this.stage.getPointerPosition()
    if (!p) return
    const w = pointerToWorld(p, this.view.pan, this.view.zoom)
    this.cb.onPointerWorld?.(w)
    const d = this.drag
    if (!d) {
      if (this.tool === 'select') this.cb.onGamePointer?.('hover', w, e.evt)
      return
    }
    if (d.type === 'game') {
      this.cb.onGamePointer?.('move', w, e.evt)
      return
    }
    if (d.type === 'pan') {
      const pan = { x: d.pan.x + p.x - d.start.x, y: d.pan.y + p.y - d.start.y }
      this.setView({ zoom: this.view.zoom, pan })
      this.cb.onViewChange?.(this.view)
    } else if (d.type === 'move') {
      const dx = w.x - d.start.x
      const dy = w.y - d.start.y
      if (!d.moved && Math.hypot(dx, dy) * this.view.zoom < 2) return
      d.moved = true
      const target = { x: d.primary.x + dx, y: d.primary.y + dy }
      const snapOn = !(e.evt.altKey || this.altDown)
      const snapped = snapOn ? snapPoint(this.doc.grid, target.x, target.y, this.doc.view?.snapMode || 'full') : target
      d.delta = { x: snapped.x - d.primary.x, y: snapped.y - d.primary.y }
      for (const it of d.items) it.node?.position({ x: it.x + d.delta.x, y: it.y + d.delta.y })
      const snappedActive = snapOn && this.doc.grid.type !== 'free' && this.doc.view?.snapMode !== 'off'
      this.snapHint.setAttrs({ x: snapped.x, y: snapped.y, visible: snappedActive })
      this.transformer.forceUpdate()
      this.groupOutline.visible(false)
      this.content.batchDraw()
      this.overlay.batchDraw()
    } else if (d.type === 'marquee') {
      this.marquee.setAttrs({
        x: Math.min(d.start.x, w.x),
        y: Math.min(d.start.y, w.y),
        width: Math.abs(w.x - d.start.x),
        height: Math.abs(w.y - d.start.y)
      })
      this.overlay.batchDraw()
    }
  }

  onUp(e) {
    const d = this.drag
    this.drag = null
    if (!d) return
    if (d.type === 'game') {
      const p = this.stage.getPointerPosition()
      this.cb.onGamePointer?.('up', p ? pointerToWorld(p, this.view.pan, this.view.zoom) : null, e?.evt)
      return
    }
    if (d.type === 'pan') {
      this.container.style.cursor = this.spaceDown || this.tool === 'pan' ? 'grab' : ''
    } else if (d.type === 'move') {
      this.snapHint.visible(false)
      if (d.moved && d.delta && (d.delta.x || d.delta.y)) {
        this.cb.onMoveCommit?.(d.items.map((it) => ({ id: it.id, x: it.x + d.delta.x, y: it.y + d.delta.y })))
      } else {
        for (const it of d.items) it.node?.position({ x: it.x, y: it.y })
      }
      this.updateGroupOutline()
      this.overlay.batchDraw()
    } else if (d.type === 'marquee') {
      const r = this.marquee.getAttrs()
      this.marquee.visible(false)
      this.overlay.batchDraw()
      if (r.width * this.view.zoom < 3 && r.height * this.view.zoom < 3) {
        this.cb.onSelect?.([], { additive: d.additive })
        return
      }
      const ids = []
      for (const o of this.doc.objects) {
        if (o.visible === false || o.locked || this.isLayerHidden(o.layerId) || this.isLayerLocked(o.layerId)) continue
        const b = objectBounds(o, this.resolveVariant(o))
        if (b.x < r.x + r.width && b.x + b.width > r.x && b.y < r.y + r.height && b.y + b.height > r.y) ids.push(o.id)
      }
      this.cb.onSelect?.(ids, { additive: d.additive, marquee: true })
    }
  }

  cancelDrag() {
    const d = this.drag
    if (d?.type === 'move') {
      for (const it of d.items) it.node?.position({ x: it.x, y: it.y })
      this.snapHint.visible(false)
      this.transformer.forceUpdate()
      this.content.batchDraw()
      this.overlay.batchDraw()
    }
    this.drag = null
  }

  commitTransform() {
    const updates = this.transformer.nodes().map((node) => {
      const sx = node.scaleX()
      const sy = node.scaleY()
      return {
        id: node.getAttr('objectId'),
        x: node.x(),
        y: node.y(),
        scale: [Math.abs(sx), Math.abs(sy)],
        flipX: sx < 0,
        flipY: sy < 0,
        rotation: ((node.rotation() % 360) + 360) % 360
      }
    })
    if (updates.length) this.cb.onTransformCommit?.(updates)
  }

  // ---------- 拖入預覽 ----------
  showGhost(info, world, grid, snapMode, noSnap) {
    if (!info) return this.hideGhost()
    const p = noSnap ? world : snapPoint(grid, world.x, world.y, snapMode)
    const img = info.missing ? null : getLoadedImage(info.hash)
    if (!img && info.hash) loadImage(info.hash).then(() => this.overlay.batchDraw())
    applyImageNode(this.ghost, { x: p.x, y: p.y, scale: [1, 1] }, { ...info, loading: !img }, img)
    this.ghost.opacity(0.55)
    this.ghost.visible(true)
    this.overlay.batchDraw()
    return p
  }

  hideGhost() {
    this.ghost.visible(false)
    this.overlay.batchDraw()
  }

  // ---------- 校準輔助 ----------
  setCalibration(state) {
    this.calib.destroyChildren()
    if (!state) return this.overlay.batchDraw()
    const z = this.view.zoom
    const { points = [], measure = [], measureWarn = false } = state
    const labels = ['O', 'A', 'B']
    if (points.length >= 2) {
      for (const idx of [1, 2]) {
        if (!points[idx]) continue
        const o = points[0]
        const a = points[idx]
        const dx = a.x - o.x
        const dy = a.y - o.y
        const len = Math.hypot(dx, dy) || 1
        const k = 4000 / len
        this.calib.add(new Konva.Line({ points: [o.x - dx * k, o.y - dy * k, o.x + dx * k, o.y + dy * k], stroke: idx === 1 ? '#22d3ee' : '#f472b6', strokeWidth: 1.5, strokeScaleEnabled: false, dash: [8, 6] }))
      }
    }
    points.forEach((pt, i) => {
      this.calib.add(new Konva.Circle({ x: pt.x, y: pt.y, radius: 6 / z, fill: '#facc15', stroke: '#111', strokeWidth: 1, strokeScaleEnabled: false }))
      this.calib.add(new Konva.Text({ x: pt.x + 8 / z, y: pt.y - 18 / z, text: labels[i], fontSize: 14 / z, fill: '#facc15', fontStyle: 'bold' }))
    })
    if (measure.length) {
      const color = measureWarn ? '#facc15' : '#4ade80'
      measure.forEach((pt) => this.calib.add(new Konva.Circle({ x: pt.x, y: pt.y, radius: 5 / z, fill: color })))
      if (measure.length === 2) {
        this.calib.add(new Konva.Line({ points: [measure[0].x, measure[0].y, measure[1].x, measure[1].y], stroke: color, strokeWidth: 2, strokeScaleEnabled: false }))
        if (state.measureText) this.calib.add(new Konva.Text({ x: measure[1].x + 8 / z, y: measure[1].y, text: state.measureText, fontSize: 14 / z, fill: color }))
      }
    }
    this.overlay.batchDraw()
  }

  setRefPerson(state) {
    if (!state?.visible) {
      this.refPerson.visible(false)
    } else {
      this.refPerson.visible(true)
      this.refPerson.position({ x: state.x, y: state.y })
      const body = this.refPerson.findOne('.body')
      const head = this.refPerson.findOne('.head')
      const label = this.refPerson.findOne('.label')
      const h = state.height || 170
      body.setAttrs({ y: -h * 0.82, height: h * 0.82, width: h * 0.24, x: -h * 0.12, cornerRadius: h * 0.08 })
      head.setAttrs({ y: -h * 0.9, radius: h * 0.09 })
      label.setAttrs({ y: 4, text: `參考人物 ${h}px` })
    }
    this.overlay.batchDraw()
  }

  setTool(tool) {
    this.tool = tool
    this.container.style.cursor = tool === 'select' ? '' : tool === 'pan' ? 'grab' : 'crosshair'
  }

  setShowBounds(show) {
    this.boundsRect.visible(show)
  }
}

function isTyping(e) {
  const t = e.target
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
}

const NPC_VARIANT = { size: [48, 128], crop: [0, 0, 48, 128], anchor: [0.5, 0.97], baseScale: 1 }
let npcCanvas = null
// 未指定圖片的 NPC：比例人形測試圖
function npcPlaceholder() {
  if (npcCanvas) return npcCanvas
  const c = document.createElement('canvas')
  c.width = 48
  c.height = 128
  const ctx = c.getContext('2d')
  ctx.fillStyle = 'rgba(0,0,0,0.3)'
  ctx.beginPath()
  ctx.ellipse(24, 124, 16, 4, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#f59e0b'
  ctx.strokeStyle = '#78350f'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(12, 30, 24, 92, 8)
  ctx.fill()
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(24, 18, 12, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#78350f'
  ctx.font = 'bold 12px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('NPC', 24, 80)
  npcCanvas = c
  return c
}

let checker = null
function checkerPattern() {
  if (checker) return checker
  const c = document.createElement('canvas')
  c.width = 32
  c.height = 32
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#3a3d45'
  ctx.fillRect(0, 0, 32, 32)
  ctx.fillStyle = '#4a4e58'
  ctx.fillRect(0, 0, 16, 16)
  ctx.fillRect(16, 16, 16, 16)
  checker = c
  return c
}

function createRefPerson() {
  const g = new Konva.Group({ draggable: true, name: 'refPerson' })
  g.add(new Konva.Ellipse({ radiusX: 22, radiusY: 8, fill: 'rgba(0,0,0,0.35)' }))
  g.add(new Konva.Rect({ name: 'body', fill: 'rgba(52, 211, 153, 0.75)', stroke: '#064e3b', strokeWidth: 1, strokeScaleEnabled: false }))
  g.add(new Konva.Circle({ name: 'head', fill: 'rgba(52, 211, 153, 0.9)', stroke: '#064e3b', strokeWidth: 1, strokeScaleEnabled: false }))
  g.add(new Konva.Text({ name: 'label', x: -40, width: 80, align: 'center', fontSize: 12, fill: '#a7f3d0' }))
  return g
}
