import { matches } from './merge'
import type { Album, Track } from './types'

const API = 'https://musicbrainz.org/ws/2'

export interface SearchResult {
  id: string
  title: string
  artist: string
  year: string
  country: string
  format: string
  trackCount: number
  catalog: string
}

const credit = (c: any[] | undefined) => (c ?? []).map((a) => a.name + (a.joinphrase ?? '')).join('')

// MusicBrainz rechaza peticiones con 503 cuando anda saturado; casi siempre pasa al reintentar.
export async function get(path: string, pause = 1100) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}/${path}`).catch(() => undefined)
    if (res?.ok) return res.json()
    if (res && res.status !== 503 && res.status !== 429) throw new Error(`MusicBrainz respondió ${res.status}`)
    if (attempt === 8) throw new Error('MusicBrainz sigue saturado. Intenta en un minuto o captura los datos a mano.')
    await new Promise((done) => setTimeout(done, pause + attempt * (pause / 5)))
  }
}

export function buildQuery(text: string) {
  const t = text.trim()
  // Solo dígitos: es el código de barras de la funda.
  if (/^[\d\s-]{8,}$/.test(t)) return `barcode:${t.replace(/\D/g, '')}`
  // Sin operadores de Lucene. Cada palabra debe aparecer en el álbum o en el artista.
  const words = t.replace(/[+\-!(){}\[\]^"~*?:\\\/&|]/g, ' ').split(/\s+/).filter(Boolean)
  return words.map((w) => `(release:"${w}" OR artist:"${w}")`).join(' AND ')
}

export async function searchReleases(text: string): Promise<SearchResult[]> {
  const data = await get(`release?fmt=json&limit=50&query=${encodeURIComponent(buildQuery(text))}`)
  const results: SearchResult[] = data.releases.map((r: any) => ({
    id: r.id,
    title: r.title,
    artist: credit(r['artist-credit']),
    year: (r.date ?? '').slice(0, 4),
    country: r.country ?? '',
    format: [...new Set((r.media ?? []).map((m: any) => m.format).filter(Boolean))].join(', '),
    trackCount: r['track-count'] ?? 0,
    catalog: r['label-info']?.[0]?.['catalog-number'] ?? '',
  }))
  // Manda la relevancia; entre parecidos gana el vinilo, que trae lados A/B.
  const score = new Map<string, number>(data.releases.map((r: any) => [r.id, r.score ?? 0]))
  const rank = (r: SearchResult) => score.get(r.id)! + (/vinyl/i.test(r.format) ? 15 : 0)
  return results.sort((a, b) => rank(b) - rank(a)).slice(0, 24)
}

export function toAlbum(r: any): Omit<Album, 'id' | 'updatedAt'> {
  const artist = credit(r['artist-credit'])
  const tracks: Track[] = (r.media ?? []).flatMap((medium: any, m: number) =>
    (medium.tracks ?? []).map((t: any) => ({
      id: crypto.randomUUID(),
      // Vinilo: "A1". CD/digital en varios discos: "2-3".
      position: r.media.length > 1 && /^\d+$/.test(t.number) ? `${m + 1}-${t.number}` : String(t.number),
      title: t.title,
      artist: credit(t['artist-credit']) || artist,
      durationMs: t.length ?? t.recording?.length ?? undefined,
    })),
  )
  return {
    title: r.title,
    artist,
    // El año original del álbum, no el de la reedición.
    year: (r['release-group']?.['first-release-date'] || r.date || '').slice(0, 4),
    label: r['label-info']?.[0]?.label?.name ?? '',
    tracks,
  }
}

async function fetchCover(releaseId: string, groupId?: string): Promise<Blob | undefined> {
  const urls = [`release/${releaseId}`, ...(groupId ? [`release-group/${groupId}`] : [])]
  for (const path of urls) {
    try {
      const res = await fetch(`https://coverartarchive.org/${path}/front-1200`)
      if (res.ok) return await res.blob()
    } catch {
      // sin portada en esta fuente
    }
  }
  return undefined
}

const release = (id: string) => get(`release/${id}?fmt=json&inc=recordings+artist-credits+labels+release-groups`)

/** La lista oficial de rolas de un álbum ya guardado. */
export async function officialTracks(album: Album): Promise<{ releaseId: string; tracks: Track[] }> {
  if (album.releaseId) return { releaseId: album.releaseId, tracks: toAlbum(await release(album.releaseId)).tracks }
  // discos guardados sin id: se busca de nuevo y gana la edición que más se parezca
  if (!album.title.trim()) throw new Error('Ponle nombre y artista al álbum para poder buscarlo.')
  const found = await searchReleases(`${album.artist} ${album.title}`)
  let best: { releaseId: string; tracks: Track[]; score: number } | undefined
  for (const candidate of found.slice(0, 4)) {
    const { tracks } = toAlbum(await release(candidate.id))
    const score = matches(album.tracks, tracks) * 100 - Math.abs(tracks.length - album.tracks.length - 1)
    if (!best || score > best.score) best = { releaseId: candidate.id, tracks, score }
    if (matches(album.tracks, tracks) === album.tracks.length && tracks.length > album.tracks.length) break
  }
  if (!best || !matches(album.tracks, best.tracks)) throw new Error('No encontré este álbum en MusicBrainz.')
  return best
}

export async function loadAlbum(releaseId: string): Promise<Album> {
  const r = await release(releaseId)
  return {
    releaseId,
    ...toAlbum(r),
    id: crypto.randomUUID(),
    cover: await fetchCover(releaseId, r['release-group']?.id),
    updatedAt: Date.now(),
  }
}
