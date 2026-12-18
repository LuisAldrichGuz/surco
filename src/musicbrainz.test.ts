import { expect, it, vi } from 'vitest'
import { buildQuery, get, toAlbum } from './musicbrainz'

it('reconoce códigos de barras y limpia operadores', () => {
  expect(buildQuery('7509 9912 3456')).toBe('barcode:750999123456')
  expect(buildQuery('AC/DC (Re)')).toBe(
    '(release:"AC" OR artist:"AC") AND (release:"DC" OR artist:"DC") AND (release:"Re" OR artist:"Re")',
  )
})

it('usa el año original y las posiciones del vinilo', () => {
  const album = toAlbum({
    title: 'X',
    date: '2015',
    'artist-credit': [{ name: 'A', joinphrase: ' & ' }, { name: 'B' }],
    'release-group': { 'first-release-date': '1976-02-01' },
    media: [{ tracks: [{ number: 'A1', title: 'Uno', length: 1000 }] }],
  })
  expect(album).toMatchObject({ artist: 'A & B', year: '1976' })
  expect(album.tracks[0]).toMatchObject({ position: 'A1', durationMs: 1000, artist: 'A & B' })
})

it('reintenta cuando MusicBrainz está saturado y se rinde al final', async () => {
  const busy = new Response('', { status: 503 })
  const fetch = vi.fn().mockResolvedValueOnce(busy).mockResolvedValueOnce(busy).mockResolvedValue(Response.json({ ok: 1 }))
  vi.stubGlobal('fetch', fetch)
  expect(await get('x', 0)).toEqual({ ok: 1 })
  expect(fetch).toHaveBeenCalledTimes(3)
  fetch.mockReset().mockResolvedValue(busy)
  await expect(get('x', 0)).rejects.toThrow('saturado')
  expect(fetch).toHaveBeenCalledTimes(8)
  vi.unstubAllGlobals()
})
