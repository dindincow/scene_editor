import { db } from './db.js'
import { nowIso } from '../core/id.js'

// 美術規格：投影、網格基底、參考角色身高、光源、允許方向與比例
export const SEED_PROFILES = [
  {
    id: 'profile-modern-iso',
    name: '現代等角',
    projection: 'iso',
    grid: { type: 'iso', origin: [960, 160], u: [64, 32], v: [-64, 32], step: 1 },
    size: [1920, 1080],
    refHeight: 170,
    light: '左上',
    shadow: '右下',
    directions: ['NE', 'SE', 'SW', 'NW', 'front', 'back', 'default']
  },
  {
    id: 'profile-ancient-oblique',
    name: '古代斜俯視',
    projection: 'oblique',
    grid: { type: 'ortho', origin: [0, 0], u: [64, 0], v: [0, 48], step: 1 },
    size: [1920, 1080],
    refHeight: 150,
    light: '左上',
    shadow: '右下',
    directions: ['front', 'back', 'left', 'right', 'default']
  }
]

export async function ensureProfiles() {
  for (const p of SEED_PROFILES) {
    if (!(await db.profiles.get(p.id))) await db.profiles.put({ ...p, createdAt: nowIso() })
  }
}

export async function listProfiles() {
  return db.profiles.toArray()
}

export async function saveProfile(profile) {
  await db.profiles.put({ ...profile, updatedAt: nowIso() })
}
