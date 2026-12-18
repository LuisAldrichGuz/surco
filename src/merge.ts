import type { Track } from './types'

const plain = (s: string) => s.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()

/**
 * Junta la lista oficial con la del usuario: recupera lo que falta sin perder
 * grabaciones ni nombres editados. Lo que solo tiene el usuario queda al final.
 */
export function mergeTracks(mine: Track[], official: Track[], removed: Track[] = []) {
  const left = [...mine]
  const old = [...removed]
  const take = (list: Track[], t: Track) => {
    const sameTitle = (x: Track) => !!plain(x.title) && plain(x.title) === plain(t.title)
    let i = list.findIndex((x) => x.position === t.position && sameTitle(x))
    if (i < 0) i = list.findIndex(sameTitle)
    if (i < 0) i = list.findIndex((x) => x.position === t.position)
    return i < 0 ? undefined : list.splice(i, 1)[0]
  }
  let added = 0
  const tracks = official.map((t) => {
    const found = take(left, t)
    if (found) return { ...found, durationMs: found.durationMs ?? t.durationMs }
    added++
    // si el usuario la había quitado, vuelve con su mismo id (sus cortes de lado la reconocen)
    return take(old, t) ?? t
  })
  // lo que se metió en medio se queda en medio; lo demás, al final
  const rest: Track[] = []
  for (const t of left) {
    const before = mine[mine.indexOf(t) - 1]
    const at = t.extra ? tracks.findIndex((x) => x.id === before?.id) : -1
    if (at >= 0) tracks.splice(at + 1, 0, t)
    else if (t.extra && !before) tracks.unshift(t)
    else rest.push(t)
  }
  return { tracks: [...tracks, ...rest], added }
}

/** Cuántas rolas con nombre del usuario aparecen en la lista oficial: para acertar la edición. */
export const matches = (mine: Track[], official: Track[]) => {
  const titles = new Set(official.map((t) => plain(t.title)))
  return mine.filter((t) => titles.has(plain(t.title))).length
}

/** Parte la grabación en `at`: ahí empieza la rola que faltaba. `index`: su lugar entre los tramos. */
export function insertCut(bounds: number[], at: number, seconds: number) {
  const last = bounds.length - 1
  // después del final guardado: el final viejo se recorre hasta donde empieza la nueva
  if (at >= bounds[last]) return { index: last, bounds: [...bounds.slice(0, -1), at, seconds] }
  const index = bounds.filter((b) => b <= at).length
  return { index, bounds: [...bounds.slice(0, index), at, ...bounds.slice(index)] }
}

const numbered = (position: string) => /^([A-Za-z]*)(\d+)$/.exec(position)

/** Mete una rola antes o después de otra y recorre los números que siguen en ese lado. */
export function insertTrack(tracks: Track[], neighbor: string, after: boolean, track: Track) {
  const at = tracks.findIndex((t) => t.id === neighbor) + (after ? 1 : 0)
  const near = numbered(tracks.find((t) => t.id === neighbor)?.position ?? '')
  if (!near) return [...tracks.slice(0, at), track, ...tracks.slice(at)]
  const [, side, n] = near
  const number = Number(n) + (after ? 1 : 0)
  const moved = tracks.map((t) => {
    const p = numbered(t.position)
    return p && p[1] === side && Number(p[2]) >= number ? { ...t, position: `${side}${Number(p[2]) + 1}` } : t
  })
  return [...moved.slice(0, at), { ...track, position: `${side}${number}` }, ...moved.slice(at)]
}
