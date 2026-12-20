// 同一場景第二個分頁預設唯讀：以 BroadcastChannel 詢問是否已有分頁持有
const tabId = globalThis.crypto?.randomUUID?.() || String(Math.random())
const held = new Set()
let channel = null

function getChannel() {
  if (channel || typeof BroadcastChannel === 'undefined') return channel
  channel = new BroadcastChannel('scene-studio-locks')
  channel.onmessage = (e) => {
    const m = e.data
    if (m?.type === 'query' && held.has(m.sceneId) && m.tabId !== tabId) {
      channel.postMessage({ type: 'held', sceneId: m.sceneId, tabId, to: m.tabId })
    }
  }
  return channel
}

// 回傳 true 代表其他分頁已持有（本分頁應唯讀）
export function claimScene(sceneId, wait = 200) {
  const ch = getChannel()
  if (!ch) {
    held.add(sceneId)
    return Promise.resolve(false)
  }
  return new Promise((resolve) => {
    let taken = false
    const listener = (e) => {
      if (e.data?.type === 'held' && e.data.sceneId === sceneId && e.data.to === tabId) taken = true
    }
    ch.addEventListener('message', listener)
    ch.postMessage({ type: 'query', sceneId, tabId })
    setTimeout(() => {
      ch.removeEventListener('message', listener)
      if (!taken) held.add(sceneId)
      resolve(taken)
    }, wait)
  })
}

export function releaseScene(sceneId) {
  held.delete(sceneId)
}
