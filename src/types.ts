export interface Take {
  id: string
  seconds: number
  /** pico máximo, 0..1 */
  peak: number
  /** lado del que salió, si salió de cortar uno */
  from?: string
  /** qué tramo de esa grabación es: [inicio, final] en segundos */
  cut?: [number, number]
  /** se ajustó aparte: recortar el lado entero la pisaría */
  custom?: boolean
  /** recorte elegido; el audio guardado queda entero */
  trim?: { start: number; end: number }
}

export const takeSeconds = (take: Take) => (take.trim ? take.trim.end - take.trim.start : take.seconds)

export interface Track {
  id: string
  /** posición en el disco: A1, B2… o 1, 2… */
  position: string
  title: string
  artist: string
  durationMs?: number
  take?: Take
  /** agregada a mano porque faltaba en la lista */
  extra?: boolean
}

/** Un lado grabado de corrido; se guarda para poder volver a ajustar los cortes. */
export interface Side {
  id: string
  audioId: string
  trackIds: string[]
  /** inicio, cortes y final, en segundos; vacío mientras no se confirmen */
  bounds?: number[]
  /** cuánto dura la grabación entera */
  seconds?: number
}

export interface Album {
  id: string
  title: string
  artist: string
  year: string
  label: string
  cover?: Blob
  tracks: Track[]
  /** edición de MusicBrainz, para volver a sincronizar */
  releaseId?: string
  /** rolas quitadas, por si regresan */
  removed?: Track[]
  sides?: Side[]
  updatedAt: number
}

/** 'A1' -> 'A'; '3' -> '' */
export const sideOf = (position: string) => /^[A-Za-z]+/.exec(position)?.[0].toUpperCase() ?? ''

/**
 * Por cuál rola va un lado, calculado solo con las duraciones: es una estimación.
 * null si falta alguna duración.
 */
export function estimate(durationsMs: (number | undefined)[], seconds: number) {
  if (!durationsMs.length || durationsMs.some((d) => !d)) return null
  let start = 0
  for (const [index, ms] of durationsMs.entries()) {
    const length = ms! / 1000
    if (seconds < start + length || index === durationsMs.length - 1) {
      return { index, fraction: Math.min(1, (seconds - start) / length) }
    }
    start += length
  }
  return null
}

export const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
