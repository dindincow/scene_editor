// 出圖規格：由場景網格推算美術需要遵守的角度、格子尺寸與比例
// 垂直比例採近似：1 公分高度 = 地面格邊投影長度 / 每格公分數（等角與 2:1 皆適用的常見作法）

const STANDARD_ANGLE = Math.atan(0.5) * 180 / Math.PI // 26.565°

function deg(rad) { return rad * 180 / Math.PI }

// 軸向與水平的夾角（0~90°，不分左右）
export function axisAngle(vec) {
  const a = Math.abs(deg(Math.atan2(vec[1], vec[0])))
  return a > 90 ? 180 - a : a
}

export function computeArtSpec(grid, { cmPerCell = 50, personCm = 170 } = {}) {
  const g = grid || { type: 'iso', u: [64, 32], v: [-64, 32] }
  const u = g.u
  const v = g.v
  const angleU = axisAngle(u)
  const angleV = axisAngle(v)
  const cellW = Math.abs(u[0]) + Math.abs(v[0])
  const cellH = Math.abs(u[1]) + Math.abs(v[1])
  const edgeU = Math.hypot(u[0], u[1])
  const edgeV = Math.hypot(v[0], v[1])
  const cm = Math.max(1, Number(cmPerCell) || 50)
  const pxPerCm = ((edgeU + edgeV) / 2) / cm
  const isFlat = g.type === 'ortho' || g.type === 'free' || (angleU < 0.5 && angleV > 89.5) || (angleV < 0.5 && angleU > 89.5)
  const isStandard = !isFlat && Math.abs(angleU - STANDARD_ANGLE) < 0.5 && Math.abs(angleV - STANDARD_ANGLE) < 0.5
  const slope = (a) => (a < 0.01 ? '水平' : `1:${(1 / Math.tan(a * Math.PI / 180)).toFixed(2)}`)
  const personPx = Math.round(personCm * pxPerCm)
  return {
    type: g.type,
    isFlat,
    isStandard,
    angleU, angleV,
    slopeU: slope(angleU), slopeV: slope(angleV),
    cellW: Math.round(cellW * 10) / 10,
    cellH: Math.round(cellH * 10) / 10,
    ratio: cellH ? Math.round((cellW / cellH) * 100) / 100 : 0,
    cmPerCell: cm,
    pxPerCm,
    personCm,
    personPx,
    u: [...u], v: [...v]
  }
}

// 物件尺寸（公分）→ 佔幾格、大約幾 px 高
export function sizeInCells(spec, lengthCm, depthCm, heightCm) {
  return {
    cellsLong: Math.round((lengthCm / spec.cmPerCell) * 10) / 10,
    cellsDeep: Math.round((depthCm / spec.cmPerCell) * 10) / 10,
    heightPx: Math.round(heightCm * spec.pxPerCm)
  }
}

export function viewLabel(spec) {
  if (spec.isFlat) return '正交俯視／側視（非斜角）'
  if (spec.isStandard) return '標準 2:1 等角（26.565°）'
  return `自訂斜角（約 ${spec.angleU.toFixed(1)}° / ${spec.angleV.toFixed(1)}°）`
}

export function aiPrompt(spec, subject = 'three-seat leather sofa') {
  const view = spec.isFlat
    ? 'top-down orthographic view'
    : spec.isStandard
      ? '2:1 isometric (dimetric) view, 26.565 degree floor lines'
      : `isometric-style view, floor lines at about ${spec.angleU.toFixed(1)} degrees (left) and ${spec.angleV.toFixed(1)} degrees (right) from horizontal`
  return `${subject}, game asset, ${view}, transparent background, single object centered, full object visible, light from top-left, consistent scale: a ${spec.personCm} cm person is ${spec.personPx} px tall`
}

export function specMarkdown(spec, sceneName = '') {
  const lines = [
    `# 出圖規格${sceneName ? `：${sceneName}` : ''}`,
    '',
    `- 視角：${viewLabel(spec)}`,
    `- 左軸角度：${spec.angleU.toFixed(2)}°（斜率 ${spec.slopeU}）`,
    `- 右軸角度：${spec.angleV.toFixed(2)}°（斜率 ${spec.slopeV}）`,
    `- 一格大小（菱形外框）：寬 ${spec.cellW}px × 高 ${spec.cellH}px（寬高比 ${spec.ratio}:1）`,
    `- 比例：1 格 = ${spec.cmPerCell} 公分；1 公分 ≈ ${spec.pxPerCm.toFixed(2)} px`,
    `- 參考人物：${spec.personCm} 公分 ≈ ${spec.personPx} px 高`,
    '',
    '## 背景',
    '- 空房間，地板線要沿上述兩個角度；尺寸與場景相同。',
    '',
    '## 素材',
    '- 去背 PNG，與背景同視角、同光源（左上）、同畫風。',
    '- 依比例出圖，可用上面的「1 公分 ≈ px」換算高度。',
    '- 圖片四周不要留大片透明邊。',
    '- 多方向素材命名：名稱_方向，例如 sofa_SW.png、sofa_SE.png。',
    '- 腳底點（錨點）＝家具底面與地板接觸範圍的中心。',
    '',
    '## AI 生圖提示詞範例',
    '```',
    aiPrompt(spec),
    '```',
    ''
  ]
  return lines.join('\n')
}
