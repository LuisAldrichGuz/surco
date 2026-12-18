import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { encodeAlac } from './alac'

// Solo en Mac: el juez es el decodificador de Apple.
describe.skipIf(process.platform !== 'darwin')('Apple Lossless', () => {
  const dir = mkdtempSync(join(tmpdir(), 'surco-alac-'))

  it.each([
    [44100, 9000],
    [48000, 4096],
    [96000, 100],
  ])('a %i Hz, %i muestras: sale lo mismo que entró', (rate, frames) => {
    const pcm = new Int32Array(frames * 2).map(() => Math.floor(Math.random() * 16777216) - 8388608)
    const file = join(dir, `${rate}.m4a`)
    writeFileSync(file, encodeAlac(pcm, rate, { title: 'Canción ñ', track: 1, total: 2 }))
    execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI24', file, `${file}.wav`])
    const wav = readFileSync(`${file}.wav`)
    let at = 12
    while (wav.toString('latin1', at, at + 4) !== 'data') at += 8 + wav.readUInt32LE(at + 4)
    expect(wav.readUInt32LE(at + 4)).toBe(pcm.length * 3)
    for (let i = 0; i < pcm.length; i++) if (wav.readIntLE(at + 8 + i * 3, 3) !== pcm[i]) throw new Error(`difiere en la muestra ${i}`)
  })
})
