import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { encodeFlac } from './flac'
import { decodeWav, encodeWav } from './wav'

const has = (() => {
  try {
    execFileSync('flac', ['--version'])
    return true
  } catch {
    return false
  }
})()

function signal(frames: number, kind: 'music' | 'noise' | '16bit' | 'silence') {
  const pcm = new Int32Array(frames * 2)
  const max = 8388607
  for (let i = 0; i < pcm.length; i++) {
    const tone = Math.sin((i >> 1) / 17) * 0.6 + (Math.random() - 0.5) * 0.01
    if (kind === 'music') pcm[i] = Math.round(tone * max)
    if (kind === '16bit') pcm[i] = Math.round(tone * 32767) * 256
    if (kind === 'noise') pcm[i] = Math.random() < 0.01 ? (i % 2 ? max : -max - 1) : Math.floor(Math.random() * max * 2 - max)
  }
  return pcm
}

it('WAV de 24 bits ida y vuelta', async () => {
  const pcm = signal(1000, 'noise')
  const out = decodeWav(await encodeWav([pcm.subarray(0, 300), pcm.subarray(300)], 48000).arrayBuffer())
  expect(out.sampleRate).toBe(48000)
  expect(out.pcm).toEqual(pcm)
})

// El decodificador oficial (flac) es el juez: debe salir bit a bit lo que entró.
describe.skipIf(!has)('FLAC sin pérdida', () => {
  const dir = mkdtempSync(join(tmpdir(), 'surco-'))
  const cases = [
    ['música', signal(20000, 'music')],
    ['ruido a tope', signal(10000, 'noise')],
    ['fuente de 16 bits', signal(9000, '16bit')],
    ['silencio', signal(5000, 'silence')],
    ['más de 128 bloques', signal(4096 * 130 + 3, '16bit')],
    ['bloque diminuto', signal(4097, 'music')],
  ] as const

  it.each(cases)('%s', (name, pcm) => {
    const file = join(dir, `${name}.flac`)
    const tags = { comments: [['TITLE', 'Canción ñ']] as [string, string][], picture: { mime: 'image/jpeg', data: new Uint8Array(5000) } }
    writeFileSync(file, encodeFlac(pcm, 48000, tags))
    execFileSync('flac', ['-d', '-s', '-f', file, '-o', `${file}.raw`, '--force-raw-format', '--endian=little', '--sign=signed'])
    const raw = readFileSync(`${file}.raw`)
    expect(raw.length).toBe(pcm.length * 3)
    for (let i = 0; i < pcm.length; i++) if (raw.readIntLE(i * 3, 3) !== pcm[i]) throw new Error(`difiere en la muestra ${i}`)
  })
})

// En Mac, además, el de Apple (el de Finder, QuickTime y Música) tiene que sacar lo mismo.
describe.skipIf(process.platform !== 'darwin')('FLAC en el decodificador de Apple', () => {
  const dir = mkdtempSync(join(tmpdir(), 'surco-apple-'))

  it.each([44100, 48000, 96000, 37000])('a %i Hz', (rate) => {
    const pcm = signal(9000, 'music')
    const file = join(dir, `${rate}.flac`)
    writeFileSync(file, encodeFlac(pcm, rate))
    execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI24', file, `${file}.wav`])
    // Apple mete bloques de relleno antes de las muestras: se busca el bloque "data"
    const wav = readFileSync(`${file}.wav`)
    let at = 12
    while (wav.toString('latin1', at, at + 4) !== 'data') at += 8 + wav.readUInt32LE(at + 4)
    expect(wav.readUInt32LE(at + 4)).toBe(pcm.length * 3)
    for (let i = 0; i < pcm.length; i++) if (wav.readIntLE(at + 8 + i * 3, 3) !== pcm[i]) throw new Error(`difiere en la muestra ${i}`)
  })
})
