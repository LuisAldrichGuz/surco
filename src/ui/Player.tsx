import { Pause, Play, SkipBack, SkipForward, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Restore } from '../audio/restore'
import { cleaned } from '../export'
import { loadTake } from '../store'
import { clock, takeSeconds, type Track } from '../types'
import { useBlobUrl } from './hooks'
import { IconButton } from './IconButton'

interface Props {
  /** solo rolas grabadas en Surco, en el orden del disco */
  tracks: Track[]
  restore: Restore
  onState(trackId: string | undefined, playing: boolean): void
  onClose(): void
}

/** El disco de corrido: de una rola grabada a la siguiente, como al dejar caer la aguja. */
export function Player({ tracks, restore, onState, onClose }: Props) {
  const [currentId, setCurrentId] = useState(tracks[0]?.id)
  const index = Math.max(0, tracks.findIndex((t) => t.id === currentId))
  const track = tracks[index]
  const [sound, setSound] = useState<{ key: string; blob: Blob }>()
  const [playing, setPlaying] = useState(false)
  const [head, setHead] = useState(0)
  const [failed, setFailed] = useState(false)
  const audio = useRef<HTMLAudioElement>(null)
  /** si al cargar la siguiente rola debe seguir sonando */
  const wanted = useRef(true)
  const cache = useRef(new Map<string, Promise<Blob>>())
  const url = useBlobUrl(sound?.blob)

  const keyOf = (t: Track) => JSON.stringify([t.take!.id, t.take!.trim, restore])
  function render(t: Track) {
    const key = keyOf(t)
    let blob = cache.current.get(key)
    if (!blob) {
      blob = loadTake(t.take!.id).then((wav) => {
        if (!wav) throw new Error('sin audio')
        return cleaned(wav, restore, t.take!.trim)
      })
      cache.current.set(key, blob)
    }
    return blob
  }

  const key = track && keyOf(track)
  useEffect(() => {
    if (!track) return
    let stale = false
    setFailed(false)
    setHead(0)
    audio.current?.pause()
    // solo se guardan la que suena y la siguiente, para no llenar la memoria
    const next = tracks[index + 1]
    const keep = new Set([key, next && keyOf(next)])
    for (const k of cache.current.keys()) if (!keep.has(k)) cache.current.delete(k)
    render(track).then(
      (blob) => {
        if (stale) return
        setSound({ key, blob })
        if (next) render(next).catch(() => {})
      },
      () => !stale && setFailed(true),
    )
    return () => {
      stale = true
    }
  }, [key])

  useEffect(() => onState(track?.id, playing), [track?.id, playing])
  useEffect(() => () => onState(undefined, false), [])

  const ready = sound?.key === key

  function go(i: number) {
    if (!tracks[i]) return
    wanted.current = true
    setCurrentId(tracks[i].id)
  }

  function toggle() {
    const el = audio.current
    if (!el || !ready) return
    wanted.current = el.paused
    if (el.paused) void el.play().catch(() => {})
    else el.pause()
  }

  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || (e.target as HTMLElement).closest('input,select,button,textarea')) return
      e.preventDefault()
      toggleRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!track) return null
  const length = takeSeconds(track.take!)

  return (
    <div className="editor player">
      <div className="editor-head">
        <strong>
          {track.position} · {track.title || 'sin título'}
        </strong>
        <span className="times">
          {failed ? 'No encontré este audio' : ready ? `${index + 1} de ${tracks.length}` : 'Cargando…'}
        </span>
        <IconButton icon={X} end tip="Cerrar y volver a grabar" onClick={onClose} />
      </div>
      <div className="player-foot">
        <IconButton icon={SkipBack} tip="Anterior" disabled={index === 0} onClick={() => go(index - 1)} />
        <IconButton icon={playing ? Pause : Play} on tip={playing ? 'Pausa (barra espaciadora)' : 'Reproducir (barra espaciadora)'} disabled={!ready} onClick={toggle} />
        <IconButton icon={SkipForward} tip="Siguiente" disabled={index === tracks.length - 1} onClick={() => go(index + 1)} />
        <span className="times">{clock(head)}</span>
        <input
          type="range"
          aria-label="Posición en la rola"
          min={0}
          max={length}
          step={0.1}
          value={Math.min(head, length)}
          disabled={!ready}
          onChange={(e) => {
            audio.current!.currentTime = Number(e.target.value)
            setHead(Number(e.target.value))
          }}
        />
        <span className="times">{clock(length)}</span>
      </div>
      <audio
        ref={audio}
        src={ready ? url : undefined}
        onCanPlay={(e) => wanted.current && e.currentTarget.paused && void e.currentTarget.play().catch(() => {})}
        onTimeUpdate={(e) => setHead(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          // al terminar el disco se queda en la última rola, en pausa
          if (index < tracks.length - 1) go(index + 1)
          else wanted.current = false
        }}
      />
    </div>
  )
}
