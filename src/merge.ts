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
  return { tracks: [...tracks, ...left], added }
}

/** Cuántas rolas con nombre del usuario aparecen en la lista oficial: para acertar la edición. */
export const matches = (mine: Track[], official: Track[]) => {
  const titles = new Set(official.map((t) => plain(t.title)))
  return mine.filter((t) => titles.has(plain(t.title))).length
}
