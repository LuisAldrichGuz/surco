import { ID3Writer } from 'browser-id3-writer'
import { zip, type AsyncZippable } from 'fflate'
import type { M4aTags } from './audio/alac'
import type { EncodeJob } from './audio/encode.worker'
import type { FlacTags } from './audio/flac'
import { isActive, type Restore } from './audio/restore'
import type { Trim } from './audio/trim'
import { loadTake } from './store'
import type { Album, Track } from './types'

export type Format = 'alac' | 'flac' | 'wav' | 'mp3'

export const extension = (format: Format) => (format === 'alac' ? 'm4a' : format)

export const safeName = (s: string) =>
  s.replace(/[\/\\:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+/, '').trim().slice(0, 120) || 'sin título'

export const fileName = (album: Album, track: Track, format: Format) => {
  const n = String(album.tracks.indexOf(track) + 1).padStart(2, '0')
  return `${n} - ${safeName(track.title || 'Rola ' + track.position)}.${extension(format)}`
}

function encode(job: EncodeJob): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./audio/encode.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      resolve(e.data)
      worker.terminate()
    }
    worker.onerror = (e) => {
      reject(new Error(e.message || 'No se pudo convertir el audio'))
      worker.terminate()
    }
    worker.postMessage(job)
  })
}

async function flacTags(album: Album, track: Track): Promise<FlacTags> {
  return {
    comments: [
      ['TITLE', track.title],
      ['ARTIST', track.artist || album.artist],
      ['ALBUMARTIST', album.artist],
      ['ALBUM', album.title],
      ['DATE', album.year],
      ['ORGANIZATION', album.label],
      ['TRACKNUMBER', String(album.tracks.indexOf(track) + 1)],
      ['TRACKTOTAL', String(album.tracks.length)],
      ['MUSICBRAINZ_ALBUMID', album.releaseId ?? ''],
    ],
    picture: album.cover && {
      mime: album.cover.type || 'image/jpeg',
      data: new Uint8Array(await album.cover.arrayBuffer()),
    },
  }
}

async function m4aTags(album: Album, track: Track): Promise<M4aTags> {
  return {
    title: track.title,
    artist: track.artist || album.artist,
    albumArtist: album.artist,
    album: album.title,
    year: album.year,
    track: album.tracks.indexOf(track) + 1,
    total: album.tracks.length,
    cover: album.cover && new Uint8Array(await album.cover.arrayBuffer()),
  }
}

async function tag(mp3: Blob, album: Album, track: Track): Promise<Blob> {
  const writer = new ID3Writer(await mp3.arrayBuffer())
  writer
    .setFrame('TIT2', track.title)
    .setFrame('TPE1', [track.artist || album.artist])
    .setFrame('TPE2', album.artist)
    .setFrame('TALB', album.title)
    .setFrame('TRCK', `${album.tracks.indexOf(track) + 1}/${album.tracks.length}`)
  if (Number(album.year)) writer.setFrame('TYER', Number(album.year))
  if (album.label) writer.setFrame('TPUB', album.label)
  if (album.cover) {
    writer.setFrame('APIC', { type: 3, data: await album.cover.arrayBuffer(), description: '' })
  }
  writer.addTag()
  return writer.getBlob()
}

/** La toma con la limpieza aplicada, lista para escuchar. La guardada no cambia. */
export const cleaned = (wav: Blob, restore: Restore, trim?: Trim) =>
  isActive(restore) || trim ? encode({ format: 'wav', wav, restore, trim }) : Promise.resolve(wav)

export async function renderTrack(album: Album, track: Track, format: Format, restore: Restore): Promise<Blob> {
  const wav = track.take && (await loadTake(track.take.id))
  if (!wav) throw new Error('Esa rola no tiene grabación.')
  const trim = track.take!.trim
  if (format === 'wav') return cleaned(wav, restore, trim)
  if (format === 'alac') return encode({ format, wav, restore, trim, m4a: await m4aTags(album, track) })
  if (format === 'flac') return encode({ format, wav, restore, trim, tags: await flacTags(album, track) })
  return tag(await encode({ format, wav, restore, trim }), album, track)
}

export async function renderAlbum(
  album: Album,
  format: Format,
  restore: Restore,
  onProgress: (done: number) => void,
) {
  const files: AsyncZippable = {}
  let done = 0
  for (const track of album.tracks.filter((t) => t.take)) {
    const blob = await renderTrack(album, track, format, restore)
    files[fileName(album, track, format)] = new Uint8Array(await blob.arrayBuffer())
    onProgress(++done)
  }
  if (album.cover) {
    const ext = album.cover.type === 'image/png' ? 'png' : 'jpg'
    files[`cover.${ext}`] = new Uint8Array(await album.cover.arrayBuffer())
  }
  const folder = safeName(`${album.artist} - ${album.title}${album.year ? ` (${album.year})` : ''}`)
  const data = await new Promise<Uint8Array>((resolve, reject) =>
    zip({ [folder]: files }, { level: 0 }, (err, out) => (err ? reject(err) : resolve(out))),
  )
  return { name: `${folder}.zip`, blob: new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/zip' }) }
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
