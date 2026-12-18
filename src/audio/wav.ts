/** WAV estéreo de 24 bits. Las muestras van en Int32, intercaladas. */
const HEADER = 44

/** Recorta un WAV de encodeWav sin cargarlo completo en memoria. */
export async function sliceWav(wav: Blob, start: number, end: number): Promise<Blob> {
  const rate = new DataView(await wav.slice(0, HEADER).arrayBuffer()).getUint32(24, true)
  const at = (s: number) => HEADER + Math.max(0, Math.min((wav.size - HEADER) / 6, Math.round(s * rate))) * 6
  const data = wav.slice(at(start), at(end))
  return new Blob([header(data.size, rate), data], { type: 'audio/wav' })
}

/** Pega WAV de encodeWav uno tras otro, sin tocar las muestras. `marks`: dónde empieza cada uno y el final. */
export async function joinWavs(wavs: Blob[]) {
  const rates = await Promise.all(wavs.map(async (w) => new DataView(await w.slice(0, HEADER).arrayBuffer()).getUint32(24, true)))
  if (rates.some((r) => r !== rates[0])) throw new Error('Esas rolas se grabaron con distinta frecuencia y no se pueden unir')
  const data = wavs.map((w) => w.slice(HEADER))
  const marks = [0]
  let frames = 0
  for (const d of data) marks.push((frames += d.size / 6) / rates[0])
  return { wav: new Blob([header(frames * 6, rates[0]), ...data], { type: 'audio/wav' }), marks }
}

export function encodeWav(chunks: Int32Array[], sampleRate: number): Blob {
  const parts = chunks.map((chunk) => {
    const bytes = new Uint8Array(chunk.length * 3)
    for (let i = 0, o = 0; i < chunk.length; i++) {
      const v = chunk[i]
      bytes[o++] = v & 255
      bytes[o++] = (v >> 8) & 255
      bytes[o++] = (v >> 16) & 255
    }
    return bytes
  })
  const size = parts.reduce((n, p) => n + p.length, 0)
  return new Blob([header(size, sampleRate), ...parts], { type: 'audio/wav' })
}

function header(size: number, sampleRate: number) {
  const view = new DataView(new ArrayBuffer(HEADER))
  const text = (at: number, s: string) => [...s].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + size, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 2, true) // estéreo
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 6, true)
  view.setUint16(32, 6, true)
  view.setUint16(34, 24, true)
  text(36, 'data')
  view.setUint32(40, size, true)
  return view.buffer
}

/** Solo para los WAV que genera encodeWav. */
export function decodeWav(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer, HEADER)
  const pcm = new Int32Array(bytes.length / 3)
  for (let i = 0, o = 0; i < pcm.length; i++, o += 3) {
    pcm[i] = ((bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16)) << 8) >> 8
  }
  return { sampleRate: new DataView(buffer).getUint32(24, true), pcm }
}
