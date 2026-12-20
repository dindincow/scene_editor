// 產生測試素材：30 張圖，含透明圖、同圖異名、同名異圖、壞檔、動畫、SVG
import fs from 'node:fs'
import path from 'node:path'
import { encodePng, isoDiamond } from './png.mjs'

const dir = path.resolve('fixtures/images')
fs.rmSync(dir, { recursive: true, force: true })
fs.mkdirSync(dir, { recursive: true })
fs.mkdirSync(path.join(dir, 'other'), { recursive: true })
const w = (name, buf) => fs.writeFileSync(path.join(dir, name), buf)

// 256×160 測試 PNG（PRD 7.2）
w('counter_SE.png', isoDiamond(256, 160, [183, 121, 63]))
w('counter_SW.png', isoDiamond(240, 180, [160, 82, 45]))
w('desk_SE.png', isoDiamond(192, 120, [139, 111, 71]))
w('chair_front.png', isoDiamond(96, 110, [37, 99, 235]))
w('chair_back.png', isoDiamond(96, 130, [30, 64, 175]))
// 透明邊很多的圖（測試裁邊）
w('padded_plant.png', encodePng(300, 300, (x, y) => ((x - 150) ** 2 + (y - 200) ** 2 < 40 ** 2 ? [22, 163, 74, 255] : [0, 0, 0, 0])))
// 半透明邊緣
w('glow.png', encodePng(64, 64, (x, y) => [255, 220, 120, Math.max(0, 255 - Math.hypot(x - 32, y - 32) * 8) | 0]))
// 一批彩色方塊家具
const colors = [[220, 38, 38], [234, 88, 12], [202, 138, 4], [22, 163, 74], [8, 145, 178], [79, 70, 229], [192, 38, 211], [100, 116, 139]]
for (let i = 0; i < 18; i++) {
  const c = colors[i % colors.length]
  w(`box_${String(i + 1).padStart(2, '0')}.png`, encodePng(64 + i * 4, 48 + i * 3, (x, y) => (x > 4 && y > 4 ? [c[0], c[1], (c[2] + i * 9) % 255, 255] : [0, 0, 0, 0])))
}
// 同圖異名
fs.copyFileSync(path.join(dir, 'box_01.png'), path.join(dir, 'box_01_copy.png'))
// 同名異圖（放在子資料夾）
fs.writeFileSync(path.join(dir, 'other', 'box_02.png'), encodePng(70, 50, () => [0, 0, 0, 255]))
// 壞檔
w('broken.png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('this is not a png')]))
// 動畫 PNG
w('anim.png', encodePng(16, 16, () => [255, 0, 0, 255], { animated: true }))
// SVG（應拒絕，不執行）
w('evil.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))
console.log('fixtures:', fs.readdirSync(dir).length - 1 + 1, 'files in', dir)
