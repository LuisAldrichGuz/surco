import { expect, it } from 'vitest'
import { Segmenter, type Block, type SegmenterOptions } from './segmenter'

const opts: SegmenterOptions = { thresholdDb: -45, waitForSound: true, autoSplit: true, silenceSeconds: 2 }
const block = (db: number): Block => ({ pcm: new Int32Array(2), db, seconds: 0.1 })

function feed(s: Segmenter, db: number, seconds: number) {
  for (let i = 0; i < Math.round(seconds * 10); i++) {
    const done = s.push(block(db))
    if (done) return done
  }
  return null
}
const length = (b: Block[] | null) => (b?.length ?? 0) / 10

it('ignora el silencio previo y el golpe de la aguja', () => {
  const s = new Segmenter(opts)
  feed(s, -70, 10)
  feed(s, -10, 0.1)
  feed(s, -70, 1)
  expect(s.state).toBe('waiting')
  expect(s.finish()).toBeNull()
})

it('corta en el silencio y recorta sobrantes', () => {
  const s = new Segmenter(opts)
  feed(s, -70, 5)
  feed(s, -20, 60)
  const done = feed(s, -70, 10)
  expect(length(done)).toBeGreaterThan(61)
  expect(length(done)).toBeLessThan(62)
  expect(s.state).toBe('waiting')
})

it('no corta un pasaje callado antes de la duración esperada', () => {
  const s = new Segmenter({ ...opts, expectedSeconds: 200 })
  feed(s, -20, 60)
  expect(feed(s, -70, 5)).toBeNull()
})

it('en modo manual no corta solo', () => {
  const s = new Segmenter({ ...opts, autoSplit: false, waitForSound: false })
  feed(s, -20, 60)
  expect(feed(s, -70, 10)).toBeNull()
  expect(length(s.finish())).toBeCloseTo(61, 0)
})
