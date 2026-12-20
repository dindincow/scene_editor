import Ajv from 'ajv'

const num = { type: 'number' }
const vec2 = { type: 'array', items: num, minItems: 2, maxItems: 2 }
const point = vec2

export const sceneSchema = {
  $id: 'https://scene-studio.local/scene.schema.json',
  type: 'object',
  required: ['schemaVersion', 'sceneId', 'name', 'size', 'grid', 'layers', 'objects'],
  properties: {
    schemaVersion: { type: 'integer', minimum: 1 },
    projectId: { type: ['string', 'null'] },
    sceneId: { type: 'string', minLength: 1 },
    name: { type: 'string' },
    size: { type: 'array', items: { type: 'number', exclusiveMinimum: 0 }, minItems: 2, maxItems: 2 },
    background: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          required: ['assetId', 'revision', 'variant', 'x', 'y'],
          properties: { assetId: { type: 'string' }, revision: { type: 'integer' }, variant: { type: 'string' }, x: num, y: num, scale: vec2 }
        }
      ]
    },
    grid: {
      type: 'object',
      required: ['type', 'origin', 'u', 'v'],
      properties: { type: { enum: ['free', 'ortho', 'iso', 'custom'] }, origin: vec2, u: vec2, v: vec2, step: num }
    },
    assets: { type: 'array' },
    layers: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['id', 'name', 'order', 'sort'],
        properties: { id: { type: 'string' }, name: { type: 'string' }, order: num, sort: { enum: ['footY', 'fixed'] }, visible: { type: 'boolean' }, locked: { type: 'boolean' } }
      }
    },
    groups: { type: 'array', items: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } },
    objects: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'assetId', 'revision', 'variant', 'layerId', 'x', 'y'],
        properties: {
          id: { type: 'string', minLength: 1 },
          assetId: { type: 'string' },
          revision: { type: 'integer', minimum: 1 },
          variant: { type: 'string' },
          layerId: { type: 'string' },
          groupId: { type: ['string', 'null'] },
          x: num,
          y: num,
          scale: vec2,
          rotation: num,
          flipX: { type: 'boolean' },
          flipY: { type: 'boolean' },
          opacity: { type: 'number', minimum: 0, maximum: 1 },
          order: num,
          depthOffset: num,
          visible: { type: 'boolean' },
          locked: { type: 'boolean' },
          enabled: { type: 'boolean' },
          collider: { anyOf: [{ type: 'null' }, { type: 'array', items: point }] }
        }
      }
    },
    walkAreas: { type: 'array', items: area() },
    blockAreas: { type: 'array', items: area() },
    spawns: {
      type: 'array',
      items: { type: 'object', required: ['id', 'x', 'y'], properties: { id: { type: 'string', minLength: 1 }, x: num, y: num, facing: { type: 'string' } } }
    },
    npcs: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'x', 'y'],
        properties: { id: { type: 'string', minLength: 1 }, assetId: { type: ['string', 'null'] }, revision: { type: ['integer', 'null'] }, variant: { type: 'string' }, x: num, y: num, facing: { type: 'string' }, eventId: { type: 'string' }, payload: { type: 'object' } }
      }
    },
    portals: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'points'],
        properties: { id: { type: 'string', minLength: 1 }, points: { type: 'array', items: point }, targetSceneId: { type: 'string' }, targetSpawnId: { type: 'string' }, trigger: { type: 'string' }, enabled: { type: 'boolean' } }
      }
    },
    interactions: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'ownerId'],
        properties: { id: { type: 'string', minLength: 1 }, ownerId: { type: 'string' }, localStand: point, standByVariant: { type: 'object', additionalProperties: point }, radius: num, eventId: { type: 'string' }, payload: { type: 'object' } }
      }
    },
    game: { type: 'object', properties: { radius: num } }
  }
}

function area() {
  return { type: 'object', required: ['id', 'points'], properties: { id: { type: 'string', minLength: 1 }, points: { type: 'array', items: point }, enabled: { type: 'boolean' } } }
}

export const manifestSchema = {
  type: 'object',
  required: ['kind', 'schemaVersion', 'files'],
  properties: {
    kind: { enum: ['project', 'workspace', 'runtime'] },
    schemaVersion: { type: 'integer', minimum: 1 },
    projectIds: { type: 'array', items: { type: 'string' } },
    files: {
      type: 'array',
      items: { type: 'object', required: ['path', 'size', 'sha256'], properties: { path: { type: 'string' }, size: { type: 'integer' }, sha256: { type: 'string' } } }
    }
  }
}

const ajv = new Ajv({ allErrors: true, strict: false })
const sceneValidator = ajv.compile(sceneSchema)
const manifestValidator = ajv.compile(manifestSchema)

function formatErrors(errors) {
  return (errors || []).slice(0, 10).map((e) => `${e.instancePath || '(根)'} ${e.message}`)
}

export function validateScene(doc) {
  const ok = sceneValidator(doc)
  return { ok, errors: ok ? [] : formatErrors(sceneValidator.errors) }
}

export function validateManifest(m) {
  const ok = manifestValidator(m)
  return { ok, errors: ok ? [] : formatErrors(manifestValidator.errors) }
}
