import { Check, Ear, GalleryHorizontal, Layers, Mic, LoaderCircle, Pause, Play, Wand2, Scissors, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Restore } from '../audio/restore'
import { peaks, suggestCuts } from '../audio/trim'
import { decodeWav } from '../audio/wav'
import { cleaned } from '../export'
import { loadTake } from '../store'
import { clock } from '../types'
import { useBlobUrl } from './hooks'
import { IconButton } from './IconButton'

export interface EditorProps {
  title: string
  audioId: string
  /** una etiqueta por tramo: una rola, o todas las del lado */
  labels: string[]
  /** tiempos guardados; sin ellos se proponen */
  bounds?: number[]
  durations?: number[]
  thresholdDb: number
  /** con limpieza al escuchar (no se usa en lados completos: tardaría mucho) */
  restore?: Restore
  autoPlay?: boolean
  onSave(bounds: number[], seconds: number): void | Promise<void>
  onClose(): void
  /** volver a los cortes del lado del que salió esta rola */
  onSide?(): void
  /** qué barra queda elegida al abrir */
  focus?: number
  /** dónde empiezan las demás rolas de la grabación, solo como referencia */
  marks?: number[]
  /** la onda es la grabación entera y se elige el tramo de una rola */
  whole?: boolean
  /** pasar de la toma suelta a la grabación entera */
  onWhole?(): void
  /** y de regreso */
  onOwn?(): void
  onRerecord?(): void
  /** pegar esta rola con la que sigue para mover dónde se separan */
  join?: { title: string; run(): void }
  /** falta una rola en la lista: empieza en `at` */
  onAdd?(at: number, bounds: number[], seconds: number): void
}

const CLOSEST = 2 // segundos visibles con el zoom al máximo
const MIN = 0.5
const exact = (s: number) => `${clock(Math.floor(s))}.${Math.floor((s % 1) * 10)}`

/** Reproductor y recorte: la onda con una barra por cada inicio, corte y final. */
export function Editor(props: EditorProps) {
  const { title, audioId, labels, thresholdDb, restore, onSave, onClose } = props
  const [wave, setWave] = useState<{ pcm: Int32Array; rate: number; seconds: number }>()
  /** qué tramo se ve: cuántas veces ampliado y desde dónde */
  const [view, setView] = useState({ zoom: 1, from: 0 })
  const [sound, setSound] = useState<Blob>()
  const [bounds, setBounds] = useState<number[]>([])
  const [active, setActive] = useState(props.focus ?? 0)
  const [playing, setPlaying] = useState(false)
  const [head, setHead] = useState(0)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const audio = useRef<HTMLAudioElement>(null)
  const stopAt = useRef(Infinity)
  const timeline = useRef<HTMLDivElement>(null)
  const autoPlay = useRef(props.autoPlay)
  /** una barrita cada ~4 px, según el ancho de la pantalla */
  const [count, setCount] = useState(300)
  const url = useBlobUrl(sound)

  const suggest = (pcm: Int32Array, rate: number) => suggestCuts(pcm, rate, labels.length, thresholdDb, props.durations)

  useEffect(() => {
    let stale = false
    loadTake(audioId).then(async (wav) => {
      if (stale) return
      if (!wav) return setFailed(true)
      const { pcm, sampleRate } = decodeWav(await wav.arrayBuffer())
      const seconds = pcm.length / 2 / sampleRate
      setWave({ pcm, rate: sampleRate, seconds })
      setBounds(props.bounds ?? suggest(pcm, sampleRate))
      const heard = restore ? await cleaned(wav, restore) : wav
      if (!stale) setSound(heard)
    }).catch(() => !stale && setFailed(true))
    return () => {
      stale = true
    }
  }, [audioId, restore])

  useEffect(() => {
    if (!playing) return
    let frame = requestAnimationFrame(function follow() {
      const el = audio.current!
      setHead(el.currentTime)
      if (el.currentTime >= stopAt.current || el.ended) el.pause()
      else frame = requestAnimationFrame(follow)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing])

  function play(from: number, to: number) {
    const el = audio.current
    if (!el || !url) return
    el.currentTime = from
    setHead(from)
    stopAt.current = to
    void el.play().catch(() => {})
  }

  const first = bounds[0] ?? 0
  const last = bounds.at(-1) ?? 0
  const toggle = () => (playing ? audio.current?.pause() : play(head > first && head < last - 0.1 ? head : first, last))

  // barra espaciadora: play / pausa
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

  const total = wave?.seconds ?? 1
  const span = total / view.zoom
  const from = Math.max(0, Math.min(view.from, total - span))

  /** Amplía o aleja dejando quieto el punto `at` en la misma parte de la pantalla. */
  function zoomTo(zoom: number, at: number) {
    const next = Math.max(1, Math.min(zoom, Math.max(1, total / CLOSEST)))
    const where = Math.max(0, Math.min(1, (at - from) / span))
    setView({ zoom: next, from: Math.max(0, Math.min(at - where * (total / next), total - total / next)) })
  }

  const timeAt = (x: number) => {
    const box = timeline.current!.getBoundingClientRect()
    return from + Math.max(0, Math.min(1, (x - box.left) / box.width)) * span
  }

  // rueda o pellizco: zoom; deslizar de lado: moverse
  const wheel = useRef<(e: WheelEvent) => void>(() => {})
  wheel.current = (e) => {
    e.preventDefault()
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return setView({ zoom: view.zoom, from: Math.max(0, Math.min(from + (e.deltaX / 800) * span, total - span)) })
    zoomTo(view.zoom * Math.exp(-e.deltaY / (e.ctrlKey ? 60 : 250)), timeAt(e.clientX))
  }
  const ready = !!wave && bounds.length > 0
  useEffect(() => {
    const el = timeline.current
    if (!el) return
    const onWheel = (e: WheelEvent) => wheel.current(e)
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [ready])

  // al reproducir con zoom, la vista sigue a la aguja
  useEffect(() => {
    if (playing && (head < from || head > from + span)) setView((v) => ({ ...v, from: Math.max(0, Math.min(head, total - span)) }))
  }, [head, playing])

  useEffect(() => {
    const el = timeline.current
    if (!el) return
    const watch = new ResizeObserver(([entry]) => setCount(Math.max(80, Math.min(500, Math.round(entry.contentRect.width / 4)))))
    watch.observe(el)
    return () => watch.disconnect()
  }, [ready])

  const bars = useMemo(() => {
    if (!wave) return new Float32Array()
    const at = (s: number) => Math.round(s * wave.rate) * 2
    return peaks(wave.pcm.subarray(at(from), at(from + span)), count)
  }, [wave, from, span, count])

  if (failed || !wave || !bounds.length) {
    return (
      <div className="editor">
        <div className="editor-head">
          <strong>{failed ? 'No encontré este audio. Vuelve a grabarlo.' : 'Cargando audio…'}</strong>
          <IconButton icon={X} end tip="Cerrar" onClick={onClose} />
        </div>
      </div>
    )
  }
  const { seconds } = wave
  const percent = (t: number) => `${((t - from) / span) * 100}%`
  const visible = (t: number) => t >= from - 0.001 && t <= from + span + 0.001
  /** los botones de zoom se centran en la barra elegida */
  const zoomButton = (factor: number) => {
    const center = factor > 1 ? bounds[active] : from + span / 2
    const zoom = Math.max(1, Math.min(view.zoom * factor, Math.max(1, total / CLOSEST)))
    setView({ zoom, from: Math.max(0, Math.min(center - total / zoom / 2, total - total / zoom)) })
  }

  const move = (i: number, to: number) =>
    setBounds((b) => b.map((v, k) => (k !== i ? v : Math.max(i ? b[i - 1] + MIN : 0, Math.min(to, i < b.length - 1 ? b[i + 1] - MIN : seconds)))))

  async function save() {
    audio.current?.pause()
    setSaving(true)
    try {
      await onSave(bounds, seconds)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="editor">
      <div className="editor-head">
        <strong>{title}</strong>
        <span className="times">
          {exact(playing ? head : bounds[active])} · queda {clock(last - first)}
        </span>
        <IconButton icon={X} end tip="Cerrar y volver a grabar" onClick={onClose} />
      </div>

      <div className="timeline" ref={timeline} onPointerDown={(e) => {
        const t = timeAt(e.clientX)
        play(t, t < last ? last : seconds)
      }}>
        {Array.from(bars, (p, i) => {
          const t = from + ((i + 0.5) / count) * span
          const segment = bounds.findIndex((b) => b > t) - 1
          return <i key={i} className={segment >= 0 ? (segment % 2 ? 'in odd' : 'in') : ''} style={{ height: `${Math.max(4, Math.sqrt(p) * 100)}%` }} />
        })}
        {props.marks?.filter(visible).map((t) => <div key={t} className="mark" style={{ left: percent(t) }} />)}
        {visible(head) && <div className="playhead" style={{ left: percent(head) }} />}
        {bounds.map((t, i) => (
          <div
            key={i}
            className={`handle ${i === active ? 'active' : ''}`}
            style={{ left: percent(t), visibility: visible(t) ? 'visible' : 'hidden' }}
            role="slider"
            tabIndex={0}
            aria-label={i === 0 ? 'Inicio' : i === bounds.length - 1 ? 'Final' : `Corte antes de ${labels[i]}`}
            aria-valuemin={0}
            aria-valuemax={seconds}
            aria-valuenow={t}
            aria-valuetext={exact(t)}
            onFocus={() => setActive(i)}
            onPointerDown={(e) => {
              e.stopPropagation()
              e.currentTarget.setPointerCapture(e.pointerId)
              setActive(i)
            }}
            onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && move(i, timeAt(e.clientX))}
            onKeyDown={(e) => {
              const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
              if (!step) return
              e.preventDefault()
              move(i, t + step * (e.shiftKey ? 1 : 0.1))
            }}
          />
        ))}
      </div>
      {view.zoom > 1 && (
        <input
          type="range"
          className="pan"
          aria-label="Moverse por la onda"
          min={0}
          max={total - span}
          step={span / 100}
          value={from}
          onChange={(e) => setView({ zoom: view.zoom, from: Number(e.target.value) })}
        />
      )}

      <div className="editor-foot">
        <div className="group">
          <IconButton icon={playing ? Pause : Play} on tip={playing ? 'Pausa (espacio)' : 'Escuchar (espacio)'} disabled={!url} onClick={toggle} />
          <IconButton icon={Ear} tip="Oír 3 s alrededor de la barra elegida" disabled={!url} onClick={() => play(Math.max(0, bounds[active] - (active ? 3 : 0)), Math.min(seconds, bounds[active] + (active === bounds.length - 1 ? 0 : 3)))} />
          {!props.whole && <IconButton icon={Wand2} tip={labels.length > 1 ? 'Volver a detectar los cortes' : 'Quitar silencios'} onClick={() => setBounds(suggest(wave.pcm, wave.rate))} />}
          <IconButton icon={ZoomOut} tip="Alejar" disabled={view.zoom <= 1} onClick={() => zoomButton(0.5)} />
          <IconButton icon={ZoomIn} tip="Acercar a la barra elegida (o con la rueda)" disabled={span <= CLOSEST} onClick={() => zoomButton(2)} />
          {props.onSide && <IconButton icon={Layers} tip="Volver a los cortes del lado completo" onClick={props.onSide} />}
          {props.onOwn && <IconButton icon={Scissors} tip="Recortar solo la toma que grabaste aparte" onClick={props.onOwn} />}
          {props.onWhole && <IconButton icon={GalleryHorizontal} tip="Ver la grabación completa" onClick={props.onWhole} />}
          {props.onRerecord && <IconButton icon={Mic} tip="Volver a grabar solo esta rola" onClick={props.onRerecord} />}
        </div>
        <div className="segments-list">
          {props.join && (
            <button type="button" onClick={props.join.run}>
              Unir con «{props.join.title}»
            </button>
          )}
          {props.onAdd && (
            <button
              type="button"
              // tiene que caer lejos de las barras para que quepa una rola
              disabled={head <= 0 || bounds.some((b) => Math.abs(b - head) < MIN)}
              onClick={() => {
                audio.current?.pause()
                props.onAdd!(head, bounds, seconds)
              }}
            >
              {head > 0 ? `+ Falta una rola: empieza en ${exact(head)}` : '+ ¿Falta una rola? Toca la onda donde empieza'}
            </button>
          )}
          {labels.length > 1 &&
            labels.map((label, i) => (
              <button key={i} type="button" className={head >= bounds[i] && head < bounds[i + 1] ? 'on' : ''} disabled={!url} onClick={() => play(bounds[i], bounds[i + 1])}>
                {label} <small>{clock(bounds[i + 1] - bounds[i])}</small>
              </button>
            ))}
        </div>
        <span className="save">
          <IconButton icon={saving ? LoaderCircle : Check} spin={saving} on end disabled={saving} tip={labels.length > 1 ? `Guardar ${labels.length} rolas` : 'Guardar recorte'} onClick={save} />
        </span>
      </div>
      <audio ref={audio} src={url} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onLoadedData={() => {
        if (autoPlay.current) play(first, last)
        autoPlay.current = false
      }} />
    </div>
  )
}
