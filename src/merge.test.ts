import { expect, it } from 'vitest'
import { matches, mergeTracks } from './merge'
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
