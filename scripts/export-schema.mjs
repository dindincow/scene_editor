// 將場景 JSON Schema 輸出成 docs/scene.schema.json
import fs from 'node:fs'
import { sceneSchema, manifestSchema } from '../src/io/schema.js'
fs.writeFileSync('docs/scene.schema.json', JSON.stringify(sceneSchema, null, 2))
fs.writeFileSync('docs/manifest.schema.json', JSON.stringify(manifestSchema, null, 2))
console.log('已輸出 docs/scene.schema.json、docs/manifest.schema.json')
