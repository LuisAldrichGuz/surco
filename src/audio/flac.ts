/** Codificador FLAC (sin pérdida) para estéreo de 24 bits: predictores fijos + Rice. */

export interface FlacTags {
  comments: [string, string][]
  picture?: { mime: string; data: Uint8Array }
}

const BLOCK = 4096
const BPS = 24

class BitWriter {
  private buf = new Uint8Array(1 << 16)
  length = 0
  private acc = 0
  private bits = 0

  write(value: number, count: number) {
    if (count > 24) {
      this.write(Math.floor(value / 0x1000000), count - 24)
      count = 24
    }
    this.acc = (this.acc << count) | (value & ((1 << count) - 1))
    this.bits += count
    while (this.bits >= 8) {
      this.bits -= 8
      this.push((this.acc >>> this.bits) & 255)
    }
    this.acc &= (1 << this.bits) - 1
  }

  /** `zeros` ceros seguidos de un uno */
  unary(zeros: number) {
    for (; zeros >= 24; zeros -= 24) this.write(0, 24)
    this.write(1, zeros + 1)
  }

  align() {
    if (this.bits) this.write(0, 8 - this.bits)
  }

  private push(byte: number) {
    if (this.length === this.buf.length) {
      const bigger = new Uint8Array(this.buf.length * 2)
      bigger.set(this.buf)
      this.buf = bigger
    }
    this.buf[this.length++] = byte
  }

  bytes(from = 0) {
    return this.buf.subarray(from, this.length)
  }
}

const table = (poly: number, width: number) =>
  Array.from({ length: 256 }, (_, i) => {
    let c = i << (width - 8)
    for (let k = 0; k < 8; k++) c = c & (1 << (width - 1)) ? (c << 1) ^ poly : c << 1
    return c & ((1 << width) - 1)
  })
const CRC8 = table(0x07, 8)
const CRC16 = table(0x8005, 16)

function residual(x: Int32Array, order: number): Int32Array {
  let r = x.slice()
  for (let o = 0; o < order; o++) for (let i = r.length - 1; i > o; i--) r[i] -= r[i - 1]
  return r.subarray(order)
}

const magnitude = (x: Int32Array) => {
  let sum = 0
  for (let i = 0; i < x.length; i++) sum += Math.abs(x[i])
  return sum
}

function subframe(out: BitWriter, input: Int32Array, bps: number) {
  const n = input.length
  if (input.every((v) => v === input[0])) {
    out.write(0, 8)
    out.write(input[0], bps)
    return
  }
  // Bits que siempre son cero (una fuente de 16 bits deja 8) no se guardan.
  let or = 0
  for (let i = 0; i < n; i++) or |= input[i]
  const wasted = 31 - Math.clz32(or & -or)
  const x = wasted ? input.map((v) => v >> wasted) : input
  const width = bps - wasted

  let order = 0
  let best = residual(x, 0)
  let cost = magnitude(best)
  for (let o = 1; o <= 4 && o < n; o++) {
    const r = residual(x, o)
    const c = magnitude(r)
    if (c < cost) [order, best, cost] = [o, r, c]
  }

  out.write(0, 1)
  out.write(8 + order, 6)
  out.write(wasted ? 1 : 0, 1)
  if (wasted) out.unary(wasted - 1)
  for (let i = 0; i < order; i++) out.write(x[i], width)

  const partitionOrder = n === BLOCK ? 4 : 0
  const size = n >> partitionOrder
  out.write(1, 2) // Rice con parámetro de 5 bits
  out.write(partitionOrder, 4)
  let at = 0
  for (let p = 0; p < 1 << partitionOrder; p++) {
    const count = p === 0 ? size - order : size
    let sum = 0
    for (let i = at; i < at + count; i++) sum += Math.abs(best[i])
    const mean = count ? (2 * sum) / count : 0
    const k = mean >= 1 ? Math.min(30, Math.floor(Math.log2(mean))) : 0
    out.write(k, 5)
    for (let i = at; i < at + count; i++) {
      const v = best[i]
      const u = v >= 0 ? v * 2 : -v * 2 - 1
      out.unary(u >>> k)
      if (k) out.write(u, k)
    }
    at += count
  }
}

// Cada cuadro tiene que decir su frecuencia: con "la de STREAMINFO" (0) el decodificador
// de Apple no saca ni una muestra y en la Mac se oye pura estática.
const RATES: Record<number, number> = { 88200: 1, 176400: 2, 192000: 3, 8000: 4, 16000: 5, 22050: 6, 24000: 7, 32000: 8, 44100: 9, 48000: 10, 96000: 11 }

function frame(out: BitWriter, left: Int32Array, right: Int32Array, index: number, sampleRate: number) {
  const n = left.length
  const side = left.map((v, i) => v - right[i])
  const mid = left.map((v, i) => (v + right[i]) >> 1)
  const [l, r, m, s] = [left, right, mid, side].map((c) => magnitude(residual(c, Math.min(2, n - 1))))
  // Se elige la combinación de canales que comprime mejor.
  const options = [
    { code: 1, cost: l + r, a: left, ab: BPS, b: right, bb: BPS },
    { code: 8, cost: l + s, a: left, ab: BPS, b: side, bb: BPS + 1 },
    { code: 9, cost: s + r, a: side, ab: BPS + 1, b: right, bb: BPS },
    { code: 10, cost: m + s, a: mid, ab: BPS, b: side, bb: BPS + 1 },
  ]
  const pick = options.reduce((x, y) => (y.cost < x.cost ? y : x))

  const start = out.length
  out.write(0xfff8, 16)
  out.write(0b0111, 4) // tamaño de bloque al final del encabezado
  const rate = RATES[sampleRate] ?? (sampleRate < 65536 ? 13 : 14) // 13: en Hz; 14: en decenas
  out.write(rate, 4)
  out.write(pick.code, 4)
  out.write(0b110, 3) // 24 bits
  out.write(0, 1)
  // número de cuadro, codificado como UTF-8
  if (index < 0x80) out.write(index, 8)
  else {
    let extra = 1
    while (index >= 2 ** (6 + 5 * extra)) extra++
    out.write(((0xff << (7 - extra)) & 0xff) | Math.floor(index / 64 ** extra), 8)
    for (let i = extra - 1; i >= 0; i--) out.write(0x80 | (Math.floor(index / 64 ** i) & 63), 8)
  }
  out.write(n - 1, 16)
  if (rate === 13) out.write(sampleRate, 16)
  if (rate === 14) out.write(sampleRate / 10, 16)
  let crc = 0
  for (const byte of out.bytes(start)) crc = CRC8[crc ^ byte]
  out.write(crc, 8)

  subframe(out, pick.a, pick.ab)
  subframe(out, pick.b, pick.bb)
  out.align()
  let crc16 = 0
  for (const byte of out.bytes(start)) crc16 = ((crc16 << 8) ^ CRC16[(crc16 >> 8) ^ byte]) & 0xffff
  out.write(crc16, 16)
}

const utf8 = (s: string) => new TextEncoder().encode(s)

function packed(parts: (number | Uint8Array)[], little: boolean) {
  const out = new Uint8Array(parts.reduce<number>((n, p) => n + (typeof p === 'number' ? 4 : p.length), 0))
  const view = new DataView(out.buffer)
  let at = 0
  for (const p of parts) {
    if (typeof p === 'number') {
      view.setUint32(at, p, little)
      at += 4
    } else {
      out.set(p, at)
      at += p.length
    }
  }
  return out
}

/** Medidas de un JPEG o PNG, leídas de su encabezado. */
export function imageSize(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (data.length > 24 && view.getUint32(0) === 0x89504e47) return { width: view.getUint32(16), height: view.getUint32(20) }
  if (data[0] === 0xff && data[1] === 0xd8) {
    for (let at = 2; at + 9 < data.length && data[at] === 0xff; at += 2 + view.getUint16(at + 2)) {
      // SOF0–SOF15, menos las tablas que comparten el rango
      const marker = data[at + 1]
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) }
    }
  }
  return { width: 0, height: 0 }
}

/** @param pcm muestras de 24 bits intercaladas L, R */
export function encodeFlac(pcm: Int32Array, sampleRate: number, tags: FlacTags = { comments: [] }) {
  const total = pcm.length / 2
  const info = new BitWriter()
  info.write(BLOCK, 16)
  info.write(BLOCK, 16)
  info.write(0, 24) // tamaños de cuadro: se llenan al final
  info.write(0, 24)
  info.write(sampleRate, 20)
  info.write(1, 3) // 2 canales
  info.write(BPS - 1, 5)
  info.write(total, 36)
  for (let i = 0; i < 4; i++) info.write(0, 32) // MD5 opcional

  const comments = tags.comments.filter(([, v]) => v).map(([k, v]) => utf8(`${k}=${v}`))
  const vendor = utf8('Surco')
  const blocks: [number, Uint8Array][] = [
    [0, info.bytes()],
    [4, packed([vendor.length, vendor, comments.length, ...comments.flatMap((c) => [c.length, c])], true)],
  ]
  if (tags.picture) {
    const { mime, data } = tags.picture
    // 3 = portada. Con ancho y alto reales: hay reproductores que ignoran una de 0 × 0
    const { width, height } = imageSize(data)
    const picture = packed([3, mime.length, utf8(mime), 0, width, height, 24, 0, data.length, data], false)
    // un bloque de metadatos no puede pasar de 16 MB
    if (picture.length < 1 << 24) blocks.push([6, picture])
  }

  const out = new BitWriter()
  for (const ch of 'fLaC') out.write(ch.charCodeAt(0), 8)
  blocks.forEach(([type, body], i) => {
    out.write(i === blocks.length - 1 ? 1 : 0, 1)
    out.write(type, 7)
    out.write(body.length, 24)
    for (const byte of body) out.write(byte, 8)
  })

  let smallest = 0xffffff
  let largest = 0
  for (let at = 0, index = 0; at < total; at += BLOCK, index++) {
    const n = Math.min(BLOCK, total - at)
    const left = new Int32Array(n)
    const right = new Int32Array(n)
    for (let i = 0; i < n; i++) {
      left[i] = pcm[(at + i) * 2]
      right[i] = pcm[(at + i) * 2 + 1]
    }
    const start = out.length
    frame(out, left, right, index, sampleRate)
    smallest = Math.min(smallest, out.length - start)
    largest = Math.max(largest, out.length - start)
  }
  const file = out.bytes()
  // STREAMINFO empieza en el byte 8; los tamaños de cuadro van tras los de bloque
  if (total) {
    for (const [at, size] of [[12, smallest], [15, largest]]) file.set([size >> 16, (size >> 8) & 255, size & 255], at)
  }
  return file
}
