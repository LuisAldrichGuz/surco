import { expect, it } from 'vitest'
import { autoTrim, peaks, suggestCuts, trimPcm } from './trim'
import { decodeWav, encodeWav, sliceWav } from './wav'

const RATE = 8000
// 2 s de silencio, 3 s de sonido, 4 s de silencio
const pcm = new Int32Array(RATE * 9 * 2)
pcm.fill(4_000_000, RATE * 2 * 2, RATE * 5 * 2)

it('recorta por segundos sin salirse', () => {
  expect(trimPcm(pcm, RATE)).toBe(pcm)
  expect(trimPcm(pcm, RATE, { start: 2, end: 5 }).length).toBe(RATE * 3 * 2)
  expect(trimPcm(pcm, RATE, { start: -1, end: 99 }).length).toBe(pcm.length)
})

it('detecta los silencios de las orillas', () => {
  const trim = autoTrim(pcm, RATE, -45)!
  expect(trim.start).toBeCloseTo(1.7, 1)
  expect(trim.end).toBeCloseTo(6, 1)
  expect(autoTrim(new Int32Array(RATE * 2), RATE, -45)).toBeUndefined()
})

it('resume la onda', () => {
  expect([...peaks(pcm, 9)].map((p) => (p > 0.4 ? 1 : 0))).toEqual([0, 0, 1, 1, 1, 0, 0, 0, 0])
})

it('corta un lado en sus silencios, con y sin duraciones', () => {
  // rolas de 20, 30 y 25 s separadas por 3 s; la segunda tiene un respiro a la mitad
  const side = new Int32Array(RATE * 85 * 2)
  const sound = (from: number, to: number) => side.fill(4_000_000, from * RATE * 2, to * RATE * 2)
  sound(2, 22)
  sound(25, 39)
  sound(40, 55)
  sound(58, 83)
  for (const durations of [[20, 30, 25], undefined]) {
    const bounds = suggestCuts(side, RATE, 3, -45, durations)
    expect(bounds).toHaveLength(4)
    expect(bounds[1]).toBeCloseTo(23.5, 0)
    expect(bounds[2]).toBeCloseTo(56.5, 0)
  }
})

it('propone cortes crecientes aunque no haya silencios', () => {
  const bounds = suggestCuts(new Int32Array(RATE * 60 * 2).fill(4_000_000), RATE, 4, -45)
  expect(bounds).toEqual([0, 15, 30, 45, 60])
})

it('rebana un WAV sin alterar muestras', async () => {
  const source = Int32Array.from({ length: RATE * 2 }, (_, i) => i - 5000)
  const part = decodeWav(await (await sliceWav(encodeWav([source], RATE), 0.25, 0.5)).arrayBuffer())
  expect(part.sampleRate).toBe(RATE)
  expect(part.pcm).toEqual(source.slice(RATE * 0.25 * 2, RATE * 0.5 * 2))
})
