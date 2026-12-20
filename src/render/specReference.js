// 比例參考圖：依場景網格畫地板格、1 格方塊、家具佔地框、參考人物與標註
import { sizeInCells, viewLabel } from '../core/artSpec.js'

const C = {
  bg: '#ffffff', grid: '#9aa7b8', gridStrong: '#2dd6a6', text: '#1d2433', sub: '#5b6577',
  cube: ['#dfe7f3', '#b8c6db', '#93a6c2'], foot: 'rgba(255,170,60,.25)', footLine: '#e08a1e',
  person: '#4a78d6', anchor: '#e5484d'
}

function add(a, b, k = 1) { return [a[0] + b[0] * k, a[1] + b[1] * k] }

function poly(ctx, pts, fill, stroke, w = 1.5) {
  ctx.beginPath()
  pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])))
  ctx.closePath()
  if (fill) { ctx.fillStyle = fill; ctx.fill() }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.stroke() }
}

function anchorMark(ctx, p) {
  ctx.strokeStyle = C.anchor
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(p[0] - 7, p[1]); ctx.lineTo(p[0] + 7, p[1])
  ctx.moveTo(p[0], p[1] - 7); ctx.lineTo(p[0], p[1] + 7)
  ctx.stroke()
  ctx.beginPath(); ctx.arc(p[0], p[1], 4, 0, Math.PI * 2); ctx.stroke()
}

function label(ctx, text, x, y, color = C.text, size = 14, align = 'left') {
  ctx.fillStyle = color
  ctx.font = `${size}px "Microsoft JhengHei", "Noto Sans TC", sans-serif`
  ctx.textAlign = align
  ctx.fillText(text, x, y)
}

// 方塊：底面四點 + 往上 h px
function box(ctx, o, u, v, a, b, h, colors, stroke = '#5b6577') {
  const p0 = o, p1 = add(o, u, a), p2 = add(add(o, u, a), v, b), p3 = add(o, v, b)
  const up = (p) => [p[0], p[1] - h]
  const pts = [p0, p1, p2, p3]
  // 找出最靠前（y 最大）的點，畫兩個可見側面
  const front = pts.reduce((m, p, i) => (p[1] > pts[m][1] ? i : m), 0)
  const prev = pts[(front + 3) % 4], next = pts[(front + 1) % 4], f = pts[front]
  poly(ctx, [prev, f, up(f), up(prev)], colors[1], stroke)
  poly(ctx, [f, next, up(next), up(f)], colors[2], stroke)
  poly(ctx, pts.map(up), colors[0], stroke)
}

export function drawSpecReference(canvas, spec, opts = {}) {
  const furn = { name: '三人沙發', length: 200, depth: 90, height: 85, ...(opts.furniture || {}) }
  const W = 1600, H = 1000
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, W, H)

  const u = spec.u, v = spec.v
  const N = 8
  // 原點：讓 N×N 格地板置中於左側區域
  const corners = [[0, 0], add([0, 0], u, N), add(add([0, 0], u, N), v, N), add([0, 0], v, N)]
  const minX = Math.min(...corners.map((p) => p[0])), maxX = Math.max(...corners.map((p) => p[0]))
  const minY = Math.min(...corners.map((p) => p[1])), maxY = Math.max(...corners.map((p) => p[1]))
  const areaW = 1050, areaH = 820
  const k = Math.min(1, areaW / (maxX - minX), (areaH - 260) / (maxY - minY))
  const su = [u[0] * k, u[1] * k], sv = [v[0] * k, v[1] * k]
  const O = [40 + (areaW - (maxX - minX) * k) / 2 - minX * k, 120 + 260 + (areaH - 260 - (maxY - minY) * k) / 2 - minY * k]
  const g = (i, j) => add(add(O, su, i), sv, j)

  label(ctx, `比例參考圖　${viewLabel(spec)}`, 40, 50, C.text, 26)
  label(ctx, `1 格 = ${spec.cmPerCell} 公分　｜　1 公分 ≈ ${spec.pxPerCm.toFixed(2)} px　｜　一格 ${spec.cellW}×${spec.cellH} px${k < 1 ? `　｜　本圖縮小為 ${Math.round(k * 100)}%` : ''}`, 40, 84, C.sub, 16)

  // 地板格
  for (let i = 0; i <= N; i++) {
    ctx.strokeStyle = i % 4 === 0 ? C.gridStrong : C.grid
    ctx.lineWidth = i % 4 === 0 ? 2 : 1
    let a = g(i, 0), b = g(i, N)
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke()
    a = g(0, i); b = g(N, i)
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke()
  }

  const pxCm = spec.pxPerCm * k
  // 1 格方塊（高 = 1 格公分數）
  box(ctx, g(1, 1), su, sv, 1, 1, spec.cmPerCell * pxCm, C.cube)
  const cubeTop = g(1.5, 1.5)
  label(ctx, `1 格方塊（${spec.cmPerCell}×${spec.cmPerCell}×${spec.cmPerCell} 公分）`, cubeTop[0], cubeTop[1] - spec.cmPerCell * pxCm - 14, C.text, 13, 'center')

  // 家具佔地框
  const fs = sizeInCells(spec, furn.length, furn.depth, furn.height)
  const fo = g(3, 4.5)
  const fp = [fo, add(fo, su, fs.cellsLong), add(add(fo, su, fs.cellsLong), sv, fs.cellsDeep), add(fo, sv, fs.cellsDeep)]
  poly(ctx, fp, C.foot, C.footLine, 2)
  box(ctx, fo, su, sv, fs.cellsLong, fs.cellsDeep, furn.height * pxCm, ['#f6dcb8', '#e9be8a', '#d9a46a'], C.footLine)
  const fc = add(add(fo, su, fs.cellsLong / 2), sv, fs.cellsDeep / 2)
  anchorMark(ctx, fc)
  label(ctx, `${furn.name} ${furn.length}×${furn.depth}×${furn.height} 公分`, fc[0], fc[1] + 34, C.text, 13, 'center')
  label(ctx, `佔 ${fs.cellsLong}×${fs.cellsDeep} 格，高約 ${fs.heightPx} px`, fc[0], fc[1] + 52, C.sub, 12, 'center')

  // 參考人物
  const pp = g(6.5, 2)
  const ph = spec.personCm * pxCm
  ctx.fillStyle = C.person
  ctx.beginPath(); ctx.arc(pp[0], pp[1] - ph * 0.9, ph * 0.09, 0, Math.PI * 2); ctx.fill()
  ctx.beginPath()
  ctx.roundRect(pp[0] - ph * 0.12, pp[1] - ph * 0.8, ph * 0.24, ph * 0.8, ph * 0.06)
  ctx.fill()
  anchorMark(ctx, pp)
  ctx.strokeStyle = C.person; ctx.lineWidth = 1; ctx.setLineDash([4, 4])
  ctx.beginPath(); ctx.moveTo(pp[0] + ph * 0.2, pp[1]); ctx.lineTo(pp[0] + ph * 0.2, pp[1] - ph); ctx.stroke()
  ctx.setLineDash([])
  label(ctx, `${spec.personCm} 公分`, pp[0] + ph * 0.2 + 6, pp[1] - ph / 2, C.person, 13)
  label(ctx, `≈ ${spec.personPx} px`, pp[0] + ph * 0.2 + 6, pp[1] - ph / 2 + 18, C.person, 13)

  // 右側說明
  const x = 1130
  let y = 150
  const rows = [
    ['視角', viewLabel(spec)],
    ['左軸', `${spec.angleU.toFixed(2)}°（斜率 ${spec.slopeU}）`],
    ['右軸', `${spec.angleV.toFixed(2)}°（斜率 ${spec.slopeV}）`],
    ['一格', `${spec.cellW} × ${spec.cellH} px`],
    ['比例', `1 格 = ${spec.cmPerCell} 公分`],
    ['人物', `${spec.personCm} 公分 ≈ ${spec.personPx} px`]
  ]
  label(ctx, '規格', x, y - 30, C.text, 20)
  for (const [kk, vv] of rows) {
    label(ctx, kk, x, y, C.sub, 15)
    label(ctx, vv, x + 60, y, C.text, 15)
    y += 30
  }
  y += 20
  label(ctx, '圖例', x, y, C.text, 20); y += 32
  anchorMark(ctx, [x + 8, y - 5]); label(ctx, '腳底點（錨點）：底面中心', x + 28, y, C.text, 14); y += 28
  poly(ctx, [[x, y - 10], [x + 16, y - 16], [x + 32, y - 10], [x + 16, y - 4]], C.foot, C.footLine)
  label(ctx, '家具佔地範圍', x + 40, y - 5, C.text, 14); y += 34
  label(ctx, '出圖規則', x, y, C.text, 20); y += 30
  for (const t of ['地板線沿上面兩個角度', '去背 PNG、光源在左上', '依「1 公分 ≈ px」換算大小', '四周不要留大片透明邊', '腳底點＝底面接觸範圍中心']) {
    label(ctx, `・${t}`, x, y, C.text, 14); y += 26
  }
  return canvas
}

export function specReferenceBlob(spec, opts) {
  const canvas = drawSpecReference(document.createElement('canvas'), spec, opts)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}
