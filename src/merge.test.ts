import { expect, it } from 'vitest'
import { insertCut, insertTrack, matches, mergeTracks } from './merge'
import type { Track } from './types'

const track = (position: string, title: string, extra: Partial<Track> = {}): Track => ({ id: position + title, position, title, artist: '', ...extra })
const official = [track('A1', 'Uno'), track('A2', 'Dos'), track('A3', 'Tres')]

it('recupera la rola borrada sin tocar las grabaciones ni los nombres editados', () => {
  const take = { id: 't', seconds: 1, peak: 0 }
  const mine = [track('A1', 'Uno (mi nombre)', { id: 'x', take }), track('A3', 'Tres', { id: 'z' })]
  const { tracks, added } = mergeTracks(mine, official)
  expect(added).toBe(1)
  expect(tracks.map((t) => t.title)).toEqual(['Uno (mi nombre)', 'Dos', 'Tres'])
  expect(tracks[0]).toMatchObject({ id: 'x', take })
})

it('conserva lo agregado a mano y reusa el id de la quitada', () => {
  const { tracks } = mergeTracks([track('A1', 'Uno'), track('9', 'Extra')], official, [track('A2', 'Dos', { id: 'viejo' })])
  expect(tracks.map((t) => t.title)).toEqual(['Uno', 'Dos', 'Tres', 'Extra'])
  expect(tracks[1].id).toBe('viejo')
})

it('cuenta coincidencias sin importar acentos', () => {
  expect(matches([track('1', 'Dós!')], official)).toBe(1)
})

it('mete la rola que faltaba y recorre los números de su lado', () => {
  const mine = [track('A1', 'Uno'), track('A2', 'Tres'), track('B1', 'Otra')]
  const next = insertTrack(mine, 'A1Uno', true, track('', 'Dos', { extra: true }))
  expect(next.map((t) => t.position + t.title)).toEqual(['A1Uno', 'A2Dos', 'A3Tres', 'B1Otra'])
  expect(insertTrack(mine, 'A1Uno', false, track('', 'Cero')).map((t) => t.position)).toEqual(['A1', 'A2', 'A3', 'B1'])
  // sincronizar no la manda al final
  expect(mergeTracks(next, [track('A1', 'Uno'), track('A2', 'Tres'), track('B1', 'Otra')]).tracks.map((t) => t.title)).toEqual(['Uno', 'Dos', 'Tres', 'Otra'])
})

it('parte la grabación donde empieza la que faltaba', () => {
  expect(insertCut([1, 5, 9], 3, 12)).toEqual({ index: 1, bounds: [1, 3, 5, 9] })
  expect(insertCut([1, 5, 9], 0.2, 12)).toEqual({ index: 0, bounds: [0.2, 1, 5, 9] })
  expect(insertCut([1, 5, 9], 10, 12)).toEqual({ index: 2, bounds: [1, 5, 10, 12] })
})
