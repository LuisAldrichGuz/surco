/**
 * Apple Lossless en .m4a: el formato sin pérdida que Finder, Música y el iPhone leen con
 * portada y datos (con FLAC no muestran ni una ni otros). Los cuadros van sin comprimir
 * (el "escape" del formato): pesa como un WAV y no hay forma de perder una muestra.
 */

export interface M4aTags {
  title?: string
  artist?: string
  albumArtist?: string
  album?: string
  year?: string
  track?: number
  total?: number
  cover?: Uint8Array
}

const FRAME = 4096

type Part = Uint8Array | number[]

function join(parts: Part[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const u16 = (v: number) => [(v >>> 8) & 255, v & 255]
const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
// latin1 a propósito: los nombres como "©nam" usan el byte 0xA9
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0))

const box = (name: string, ...body: Part[]) => join([u32(8 + body.reduce((n, p) => n + p.length, 0)), ascii(name), ...body])

/** Un cuadro estéreo de 24 bits sin comprimir. */
function packet(pcm: Int32Array, at: number, count: number) {
  const partial = count !== FRAME
  const out = new Uint8Array(Math.ceil((23 + (partial ? 32 : 0) + count * 48 + 3) / 8))
  let pos = 0
  let acc = 0
  let bits = 0
  const write = (value: number, width: number) => {
    acc = (acc << width) | (value & ((1 << width) - 1))
    bits += width
    while (bits >= 8) {
      bits -= 8
      out[pos++] = (acc >>> bits) & 255
    }
    acc &= (1 << bits) - 1
  }
  write(1, 3) // par de canales
  write(0, 16) // instancia y reservados
  write(partial ? 1 : 0, 1)
  write(0, 2)
  write(1, 1) // sin comprimir
  if (partial) {
    write(count >>> 16, 16)
    write(count, 16)
  }
  for (let i = at * 2; i < (at + count) * 2; i++) write(pcm[i], 24)
  write(7, 3) // fin
  if (bits) write(0, 8 - bits)
  return out
}

function metadata(tags: M4aTags) {
  const item = (name: string, type: number, value: Part) => box(name, box('data', u32(type), u32(0), value))
  const text = (name: string, value?: string) => (value ? [item(name, 1, new TextEncoder().encode(value))] : [])
  const png = tags.cover?.[0] === 0x89
  const list = box(
    'ilst',
    ...text('©nam', tags.title),
    ...text('©ART', tags.artist),
    ...text('aART', tags.albumArtist),
    ...text('©alb', tags.album),
    ...text('©day', tags.year),
    ...(tags.track ? [item('trkn', 0, [0, 0, ...u16(tags.track), ...u16(tags.total ?? 0), 0, 0])] : []),
    ...(tags.cover ? [item('covr', png ? 14 : 13, tags.cover)] : []),
  )
  const handler = box('hdlr', u32(0), u32(0), ascii('mdirappl'), u32(0), u32(0), [0])
  return box('udta', box('meta', u32(0), handler, list))
}

/** @param pcm muestras de 24 bits intercaladas L, R */
export function encodeAlac(pcm: Int32Array, sampleRate: number, tags: M4aTags = {}) {
  const total = pcm.length / 2
  const packets: Uint8Array[] = []
  for (let at = 0; at < total; at += FRAME) packets.push(packet(pcm, at, Math.min(FRAME, total - at)))

  const ftyp = box('ftyp', ascii('M4A '), u32(0), ascii('M4A mp42isom'))
  const data = packets.reduce((n, p) => n + p.length, 0)
  const largest = packets.reduce((n, p) => Math.max(n, p.length), 0)
  const last = total % FRAME
  const full = Math.floor(total / FRAME)
  const times = [...(full ? [[full, FRAME]] : []), ...(last ? [[1, last]] : [])]
  const matrix = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32)

  // la "receta" que el decodificador necesita: bloque, bits, canales, frecuencia
  const cookie = box('alac', u32(0), u32(FRAME), [0, 24, 40, 10, 14, 2], u16(255), u32(largest), u32(sampleRate * 48), u32(sampleRate))
  const entry = box('alac', [0, 0, 0, 0, 0, 0], u16(1), u32(0), u32(0), u16(2), u16(24), u32(0), u32(sampleRate < 65536 ? sampleRate * 65536 : 0), cookie)
  const stbl = box(
    'stbl',
    box('stsd', u32(0), u32(1), entry),
    box('stts', u32(0), u32(times.length), times.flat().flatMap(u32)),
    box('stsc', u32(0), u32(1), u32(1), u32(packets.length), u32(1)),
    box('stsz', u32(0), u32(0), u32(packets.length), packets.flatMap((p) => u32(p.length))),
    // un solo bloque de audio, justo después de ftyp y del encabezado de mdat
    box('stco', u32(0), u32(1), u32(ftyp.length + 8)),
  )
  const moov = box(
    'moov',
    box('mvhd', u32(0), u32(0), u32(0), u32(sampleRate), u32(total), u32(0x10000), u16(0x100), new Array(10).fill(0), matrix, new Array(24).fill(0), u32(2)),
    box(
      'trak',
      box('tkhd', u32(7), u32(0), u32(0), u32(1), u32(0), u32(total), new Array(8).fill(0), u16(0), u16(0), u16(0x100), u16(0), matrix, u32(0), u32(0)),
      box(
        'mdia',
        box('mdhd', u32(0), u32(0), u32(0), u32(sampleRate), u32(total), u16(0x55c4), u16(0)),
        box('hdlr', u32(0), u32(0), ascii('soun'), u32(0), u32(0), u32(0), [0]),
        box('minf', box('smhd', u32(0), u32(0)), box('dinf', box('dref', u32(0), u32(1), box('url ', u32(1)))), stbl),
      ),
    ),
    metadata(tags),
  )
  return join([ftyp, u32(8 + data), ascii('mdat'), ...packets, moov])
}
