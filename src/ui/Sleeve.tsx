import { tilt, useBlobUrl } from './hooks'

interface Props {
  cover?: Blob
  title: string
  artist: string
  spinning?: boolean
  out?: boolean
}

/** Funda en 3D con el vinilo asomando. */
export function Sleeve({ cover, title, artist, spinning, out }: Props) {
  const url = useBlobUrl(cover)
  return (
    <div className={`stage ${out ? 'out' : ''} ${spinning ? 'spinning' : ''}`} {...tilt}>
      <div className="object">
        <div className="vinyl">
          <div className="label" style={url ? { backgroundImage: `url(${url})` } : undefined} />
        </div>
        <Jacket url={url} title={title} artist={artist} />
      </div>
    </div>
  )
}

export function Jacket({ url, title, artist }: { url?: string; title: string; artist: string }) {
  return (
    <div className="jacket">
      <div className="face">
        {url ? (
          <img src={url} alt={`Portada de ${title}`} />
        ) : (
          <div className="blank">
            <strong>{title || 'Sin título'}</strong>
            <span>{artist}</span>
          </div>
        )}
      </div>
      <div className="spine">
        <span>
          {artist} · {title}
        </span>
      </div>
    </div>
  )
}
