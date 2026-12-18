import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { searchReleases, type SearchResult } from '../musicbrainz'
import type { Album } from '../types'
import { tilt, useBlobUrl } from './hooks'
import { IconButton } from './IconButton'
import { Jacket } from './Sleeve'

interface Props {
  library: Album[]
  busy: string
  onPick(releaseId: string): void
  onBlank(): void
  onOpen(album: Album): void
  onDelete(album: Album): void
}

export function Home({ library, busy, onPick, onBlank, onOpen, onDelete }: Props) {
  const [text, setText] = useState('')
  const [results, setResults] = useState<SearchResult[]>()
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')

  async function search(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim() || searching) return
    setSearching(true)
    setError('')
    try {
      setResults(await searchReleases(text))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSearching(false)
    }
  }

  return (
    <main className="home">
      <h1>
        Tus vinilos,
        <br />
        <em>en alta definición.</em>
      </h1>
      <p className="lead">Busca el disco, baja la aguja y graba. La portada, el año y las rolas se llenan solos.</p>

      <form className="search" onSubmit={search}>
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Artista y álbum, o el código de barras de la funda"
          aria-label="Buscar álbum"
        />
        <button className="primary" disabled={searching}>
          {searching ? 'Buscando…' : 'Buscar'}
        </button>
      </form>
      <button className="link" onClick={onBlank}>
        o captura los datos a mano
      </button>

      {error && <p className="error">{error}</p>}
      {busy && <p className="busy">{busy}</p>}

      {results && (
        <section>
          <h2>{results.length ? 'Elige tu edición' : 'No encontré nada. Prueba con menos palabras.'}</h2>
          <div className="results">
            {results.map((r) => (
              <button key={r.id} className="result" disabled={!!busy} onClick={() => onPick(r.id)}>
                <span className="thumb">
                  <img
                    src={`https://coverartarchive.org/release/${r.id}/front-250`}
                    alt=""
                    loading="lazy"
                    onError={(e) => e.currentTarget.remove()}
                  />
                </span>
                <span className="info">
                  <strong>{r.title}</strong>
                  <span>{r.artist}</span>
                  <small>
                    {[r.format, r.year, r.country, `${r.trackCount} rolas`, r.catalog].filter(Boolean).join(' · ')}
                  </small>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {library.length > 0 && (
        <section>
          <h2>Tu colección</h2>
          <div className="shelf">
            {library.map((album) => (
              <Crate key={album.id} album={album} onOpen={onOpen} onDelete={onDelete} />
            ))}
          </div>
        </section>
      )}
    </main>
  )
}

function Crate({ album, onOpen, onDelete }: { album: Album; onOpen(a: Album): void; onDelete(a: Album): void }) {
  const url = useBlobUrl(album.cover)
  const done = album.tracks.filter((t) => t.take).length
  return (
    <div className="crate">
      <button className="stage mini" onClick={() => onOpen(album)} {...tilt}>
        <div className="object">
          <Jacket url={url} title={album.title} artist={album.artist} />
        </div>
      </button>
      <strong>{album.title || 'Sin título'}</strong>
      <small>
        {done}/{album.tracks.length} grabadas
      </small>
      <IconButton icon={Trash2} tip="Borrar disco" onClick={() => onDelete(album)} />
    </div>
  )
}
