import { describe, expect, it } from 'vitest'
import { RECOMMENDED, restore, type Restore } from './restore'

const RATE = 48000
const off: Restore = { rumble: false, declick: false, hum: false, denoise: 0 }

function make(seconds: number, at: (t: number, i: number) => number) {
  const pcm = new Int32Array(RATE * seconds * 2)
  for (let i = 0; i < pcm.length / 2; i++) pcm[i * 2] = pcm[i * 2 + 1] = Math.round(at(i / RATE, i) * 8388607)
  return pcm
}
const sine = (f: number, a: number) => (t: number) => a * Math.sin(2 * Math.PI * f * t)
const rms = (pcm: Int32Array, from: number, to: number) => {
  let sum = 0
  for (let i = from * RATE * 2; i < to * RATE * 2; i++) sum += (pcm[i] / 8388608) ** 2
  return Math.sqrt(sum / ((to - from) * RATE * 2))
}
const db = (a: number, b: number) => 20 * Math.log10(a / b)
let seed = 1
const noise = (a: number) => () => a * (((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1)

describe('limpieza', () => {
  it('apagada no toca ni un bit', () => {
    const pcm = make(1, sine(440, 0.5))
    expect(restore(pcm, RATE, off)).toBe(pcm)
  })

  it.each([
    ['rumble', { ...off, rumble: true }, 6, -30],
    ['zumbido', { ...off, hum: true }, 60, -30],
  ] as const)('%s: quita lo suyo y deja la música', (_, settings, bad, atLeast) => {
    const noisy = make(3, sine(bad, 0.3))
    expect(db(rms(restore(noisy, RATE, settings), 1, 3), rms(noisy, 1, 3))).toBeLessThan(atLeast)
    const music = make(3, sine(1000, 0.3))
    expect(Math.abs(db(rms(restore(music, RATE, settings), 1, 3), rms(music, 1, 3)))).toBeLessThan(0.1)
  })

  it('repara clics sin mover la señal', () => {
    const clean = make(2, sine(300, 0.3))
    const clicked = clean.slice()
    for (const at of [20000, 50000, 70000]) for (let i = at; i < at + 12; i++) clicked[i * 2] = clicked[i * 2 + 1] = 7_000_000
    const fixed = restore(clicked, RATE, { ...off, declick: true })
    let worst = 0
    for (let i = 0; i < fixed.length; i++) worst = Math.max(worst, Math.abs(fixed[i] - clean[i]) / 8388608)
    expect(worst).toBeLessThan(0.01)
    // y lo que no tenía clics sale idéntico y alineado
    expect(restore(clean, RATE, { ...off, declick: true })).toEqual(clean)
  })

  const strong: Restore = { ...off, denoise: 0.75 }
  /** nivel de una frecuencia concreta en el canal izquierdo */
  const tone = (pcm: Int32Array, f: number, from: number, to: number) => {
    let re = 0
    let im = 0
    for (let i = from * RATE; i < to * RATE; i++) {
      re += (pcm[i * 2] / 8388608) * Math.cos((2 * Math.PI * f * i) / RATE)
      im += (pcm[i * 2] / 8388608) * Math.sin((2 * Math.PI * f * i) / RATE)
    }
    return (2 * Math.hypot(re, im)) / ((to - from) * RATE)
  }
  // 1 s de surco vacío y luego música: graves, medios y un agudo suave
  const record = () => {
    const hiss = noise(0.005)
    const parts = [sine(60, 0.3), sine(200, 0.15), sine(800, 0.1), sine(8000, 0.03)]
    return make(4, (t) => hiss() + (t >= 1 ? parts.reduce((sum, part) => sum + part(t), 0) : 0))
  }

  it('baja la estática del surco', () => {
    const pcm = record()
    expect(db(rms(restore(pcm, RATE, strong), 0, 1), rms(pcm, 0, 1))).toBeLessThan(-8)
  })

  it.each([60, 200, 800, 8000])('no le quita nada a la música en %d Hz', (f) => {
    const pcm = record()
    expect(Math.abs(db(tone(restore(pcm, RATE, strong), f, 2, 4), tone(pcm, f, 2, 4)))).toBeLessThan(0.3)
  })

  it('sin surco vacío del cual aprender, no toca la toma', () => {
    const pcm = make(2, (t) => sine(60, 0.3)(t) + sine(5000, 0.05)(t))
    const out = restore(pcm, RATE, strong)
    let worst = 0
    for (let i = 0; i < out.length; i++) worst = Math.max(worst, Math.abs(out[i] - pcm[i]) / 8388608)
    expect(worst).toBeLessThan(1e-5)
  })

  it('lo recomendado conserva el largo y no reduce ruido', () => {
    expect(RECOMMENDED.denoise).toBe(0)
    const pcm = make(1, sine(440, 0.5))
    expect(restore(pcm, RATE, RECOMMENDED).length).toBe(pcm.length)
  })
})
