#!/usr/bin/env node
// AI 生圖：呼叫 OpenAI（ChatGPT）或 xAI（Grok）圖片 API，結果存到 inbox/
// 用法：
//   npm run ai:gen -- --provider openai --name potted_plant --prompt "咖啡廳的落地盆栽"
//   npm run ai:gen -- --provider grok --name potted_plant --prompt "..." --n 2 --ref assets/reference/比例對照.png
// API key 放在 .env.local（不進 git），見 .env.example
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const INBOX = path.join(ROOT, 'inbox')

// 與現有素材一致的畫風；改這裡就能統一調整之後生成的所有圖
export const STYLE = [
  'Single game asset for a cozy 2D isometric life-sim game.',
  'Isometric 2:1 dimetric view seen from the front-right, matching classic isometric room games.',
  'Hand-painted illustration style: warm wood tones, soft cel shading, thin dark-brown outlines, gentle highlights.',
  'Exactly one object, centered, fully visible with nothing cropped, no people, no text, no floor, no cast shadow.'
].join(' ')

// 人物動作表（--kind sheet）：同一個角色的多個動作排成一張，長相一致
export const SHEET_STYLE = [
  'Character sprite sheet for a cozy 2D isometric life-sim game.',
  'TRUE PIXEL ART like a 16-bit / modern indie pixel game sprite: clearly visible square pixels, hard stair-stepped pixel edges, no anti-aliasing, no smooth gradients, no vector or painted look, limited flat color palette with 2-3 shade steps, 1-pixel dark-brown pixel outline.',
  'Chibi proportions, about 2.5 heads tall, big head, light from top-left.',
  'The SAME single character drawn several times, one pose per cell, all poses the same size and the same camera angle, evenly spaced in a neat grid with generous white space between poses, no overlapping, nothing cropped.',
  'No text, no labels, no floor, no furniture, no cast shadow.'
].join(' ')

function loadEnv() {
  const file = path.join(ROOT, '.env.local')
  if (!fs.existsSync(file)) return
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}

function parseArgs(argv) {
  const a = { provider: 'openai', n: 1 }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    if (!k.startsWith('--')) continue
    a[k.slice(2)] = argv[i + 1]
    i++
  }
  a.n = Math.max(1, Math.min(4, Number(a.n) || 1))
  return a
}

function need(name) {
  const v = process.env[name]
  if (!v) throw new Error(`缺少 ${name}：請在 .env.local 設定（參考 .env.example）`)
  return v
}

async function check(res) {
  if (res.ok) return res.json()
  const body = await res.text()
  throw new Error(`API ${res.status}：${body.slice(0, 500)}`)
}

// OpenAI：GPT Image 2.5 起支援透明背景，直接輸出去背 PNG
async function openai({ prompt, n, ref }) {
  const key = need('OPENAI_API_KEY')
  const model = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.5-flare'
  const base = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1'
  const fullPrompt = `${STYLE} Isolated subject with a transparent background. Object: ${prompt}`
  let res
  if (ref) {
    // 有參考圖：走 edits，讓畫風與比例對齊參考圖
    const form = new FormData()
    form.append('model', model)
    form.append('prompt', `${fullPrompt} Match the art style and scale of the reference image, but draw only the requested object.`)
    form.append('n', String(n))
    form.append('size', '1024x1024')
    form.append('background', 'transparent')
    form.append('output_format', 'png')
    form.append('image', new Blob([fs.readFileSync(ref)], { type: 'image/png' }), path.basename(ref))
    res = await fetch(`${base}/images/edits`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form })
  } else {
    res = await fetch(`${base}/images/generations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: fullPrompt, n, size: '1024x1024', background: 'transparent', output_format: 'png' })
    })
  }
  const json = await check(res)
  return json.data.map((d) => Buffer.from(d.b64_json, 'base64'))
}

// Grok：不支援透明背景，要求純白底，之後由 process.py 去白底
async function grok({ prompt, n, ref, kind, aspect, res: resolution }) {
  const key = need('XAI_API_KEY')
  const model = process.env.XAI_IMAGE_MODEL || 'grok-imagine-image-2.0'
  const base = process.env.XAI_BASE_URL || 'https://api.grok.com/v1'
  const style = kind === 'sheet' ? SHEET_STYLE : STYLE
  const fullPrompt = `${style} Plain solid pure white background (#FFFFFF), nothing else in the background. ${kind === 'sheet' ? 'Character and poses' : 'Object'}: ${prompt}`
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
  const common = { model, n, aspect_ratio: aspect || '1:1', resolution: resolution || '1k', response_format: 'b64_json' }
  let res
  if (ref) {
    const dataUrl = `data:image/png;base64,${fs.readFileSync(ref).toString('base64')}`
    res = await fetch(`${base}/images/edits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...common, prompt: kind === 'sheet' ? `${fullPrompt} Match the art style, line weight, proportions and rendering quality of <IMAGE_0>, but draw the character described here.` : `${fullPrompt} Match the art style and scale of <IMAGE_0>, but draw only the requested object.`, images: [{ url: dataUrl, type: 'image_url' }] })
    })
  } else {
    res = await fetch(`${base}/images/generations`, { method: 'POST', headers, body: JSON.stringify({ ...common, prompt: fullPrompt }) })
  }
  const json = await check(res)
  return Promise.all(
    json.data.map(async (d) => (d.b64_json ? Buffer.from(d.b64_json, 'base64') : Buffer.from(await (await fetch(d.url)).arrayBuffer())))
  )
}

async function main() {
  loadEnv()
  const args = parseArgs(process.argv.slice(2))
  if (!args.prompt || !args.name) {
    console.log('用法：npm run ai:gen -- --provider openai|grok --name 英文檔名 --prompt "要畫的物件" [--n 1-4] [--ref 參考圖.png] [--kind sheet] [--aspect 3:2] [--res 1k|2k]')
    process.exit(1)
  }
  if (!/^[a-z0-9_]+$/.test(args.name)) throw new Error('--name 只能用小寫英文、數字、底線，例如 potted_plant')
  if (args.ref && !fs.existsSync(args.ref)) throw new Error(`找不到參考圖：${args.ref}`)
  const run = { openai, grok }[args.provider]
  if (!run) throw new Error('--provider 只能是 openai 或 grok')
  console.log(`生成中（${args.provider}，${args.n} 張）…`)
  const images = await run(args)
  fs.mkdirSync(INBOX, { recursive: true })
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
  const rand = Math.random().toString(36).slice(2, 6) // 同一秒產的圖不會互相覆蓋
  images.forEach((buf, i) => {
    // 依實際內容決定副檔名（Grok 會回傳 JPEG）
    const ext = buf[0] === 0xff && buf[1] === 0xd8 ? 'jpg' : buf.slice(0, 4).toString() === 'RIFF' ? 'webp' : 'png'
    const file = path.join(INBOX, `${args.name}__${args.provider}_${stamp}_${rand}${images.length > 1 ? `_${i + 1}` : ''}.${ext}`)
    fs.writeFileSync(file, buf)
    console.log('已存：', path.relative(ROOT, file))
  })
}

main().catch((err) => {
  console.error('失敗：', err.message)
  process.exit(1)
})
