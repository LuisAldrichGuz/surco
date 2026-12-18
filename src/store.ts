import { createStore, del, get, set, values } from 'idb-keyval'
import type { Album } from './types'

// Todo vive en el navegador (IndexedDB). No hay servidor.
const albums = createStore('surco-albums', 'albums')
const audio = createStore('surco-audio', 'takes')

export const listAlbums = async () =>
  (await values<Album>(albums)).sort((a, b) => b.updatedAt - a.updatedAt)
export const saveAlbum = (album: Album) => set(album.id, album, albums)
export const saveTake = (id: string, wav: Blob) => set(id, wav, audio)
export const loadTake = (id: string) => get<Blob>(id, audio)
export const deleteTake = (id: string) => del(id, audio)

export async function deleteAlbum(album: Album) {
  await Promise.all([
    ...album.tracks.map((t) => t.take && deleteTake(t.take.id)),
    ...(album.sides ?? []).map((s) => deleteTake(s.audioId)),
  ])
  await del(album.id, albums)
}
