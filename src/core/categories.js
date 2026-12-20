// 預設分類種子（PRD 5.1），使用者可再自訂多層分類（以 / 分隔）
export const SEED_CATEGORIES = [
  '都市/結構', '都市/家具', '都市/設備', '都市/陳設',
  '武俠/建築', '武俠/家具', '武俠/裝飾', '武俠/戶外',
  '共用/角色比例尺', '共用/NPC', '共用/陰影', '共用/特效', '共用/參考底圖', '共用/預製組合',
  '角色/主角', '角色/NPC',
  '未分類'
]

export const LICENSE_VALUES = { yes: '是', no: '否', unknown: '未確認' }

export function buildCategoryTree(paths) {
  const root = { name: '', path: '', children: [] }
  for (const p of [...new Set(paths)].filter(Boolean).sort()) {
    let node = root
    const parts = p.split('/').filter(Boolean)
    parts.forEach((part, idx) => {
      const path = parts.slice(0, idx + 1).join('/')
      let child = node.children.find((c) => c.name === part)
      if (!child) {
        child = { name: part, path, children: [] }
        node.children.push(child)
      }
      node = child
    })
  }
  return root.children
}

export function defaultLicense() {
  return {
    sourceUrl: '',
    author: '',
    referenceSource: '',
    licenseNote: '',
    commercial: 'unknown',
    resale: 'unknown',
    attribution: '',
    privateNote: ''
  }
}
