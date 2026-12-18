import { ArrowLeft, Check, CircleAlert, CircleCheck, Clock, Disc3, Download, ImagePlus, ListChecks, ListMusic, ListX, LoaderCircle, Play, Plus, RefreshCw, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { RECOMMENDED, type Restore } from './audio/restore'
import { sliceWav } from './audio/wav'
import { download, extension, fileName, safeName, renderAlbum, renderTrack, type Format } from './export'
import { insertCut, insertTrack, mergeTracks } from './merge'
import { loadAlbum, officialTracks } from './musicbrainz'
import { deleteAlbum, deleteTake, listAlbums, loadTake, saveAlbum, saveTake } from './store'
import { clock, estimate, sideOf, takeSeconds, type Album, type Side, type Track } from './types'
import { Deck, type Options } from './ui/Deck'
import { Home } from './ui/Home'
import { useAccent, useBlobUrl } from './ui/hooks'
import { Logo } from './ui/Logo'
import { Takes } from './ui/Takes'
import { Sleeve } from './ui/Sleeve'
import { Confirm, type Question } from './ui/Confirm'
import { suggestCuts } from './audio/trim'
import { decodeWav, joinWavs } from './audio/wav'
import { Editor, type EditorProps } from './ui/Editor'
import { Player } from './ui/Player'
import { IconButton } from './ui/IconButton'
import { useRecorder, type Recording, type Target } from './useRecorder'

const blankTrack = (n: number, artist = ''): Track => ({ id: crypto.randomUUID(), position: String(n), title: '', artist })

const savedOptions = (): Options => ({
  waitForSound: true,
  thresholdDb: -45,
  ...JSON.parse(localStorage.getItem('surco-options') ?? '{}'),
})

type Panel = { type: 'track'; id: string; whole?: boolean } | { type: 'side'; id: string; focus?: number } | { type: 'album' }

const sideName = (position: string) => (sideOf(position) ? `Lado ${sideOf(position)}` : 'Disco')

const savedRestore = (): Restore => ({
  ...RECOMMENDED,
  ...JSON.parse(localStorage.getItem('surco-restore') ?? '{}'),
})

export default function App() {
  const [album, setAlbum] = useState<Album>()
  const [library, setLibrary] = useState<Album[]>([])
  const [options, setOptions] = useState(savedOptions)
  const [restore, setRestore] = useState(savedRestore)
  const [format, setFormat] = useState<Format>(() => (/Mac|iPhone|iPad/.test(navigator.userAgent) ? 'alac' : 'flac'))
  const [busy, setBusy] = useState('')
  const [panel, setPanel] = useState<Panel>()
  const [sounding, setSounding] = useState<{ id: string; playing: boolean }>()
  const [question, setQuestion] = useState<Question>()
  const [syncing, setSyncing] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [sideRecording, setSideRecording] = useState<string[]>()
  const sideRef = useRef<string[]>(undefined)
  /** el lado que toca después de voltear el disco */
  const flipRef = useRef('')
  /** aviso breve de que algo sí pasó */
  const [toast, setToast] = useState<{ text: string; key: number; bad?: boolean }>()
  const notify = useCallback((text: string, bad?: boolean) => setToast({ text, bad, key: Date.now() }), [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(undefined), toast.bad ? 5000 : 3000)
    return () => clearTimeout(timer)
  }, [toast])
  const [error, setError] = useState('')
  const albumRef = useRef(album)
  const background = useBlobUrl(album?.cover)
  useAccent(album?.cover)

  const fail = (e: unknown) => setError((e as Error).message || 'Algo salió mal')

  const commit = useCallback((next: Album) => {
    albumRef.current = next
    setAlbum(next)
    saveAlbum(next).catch(fail)
  }, [])

  const edit = (patch: Partial<Album>) => commit({ ...albumRef.current!, ...patch, updatedAt: Date.now() })
  const editTrack = (id: string, patch: Partial<Track>) =>
    edit({ tracks: albumRef.current!.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) })

  /** Borra el audio que ya nadie usa. */
  const release = (ids: string[]) => {
    const current = albumRef.current!
    const used = new Set([...current.tracks.map((t) => t.take?.id), ...(current.sides ?? []).map((x) => x.audioId)])
    for (const id of ids) if (!used.has(id)) deleteTake(id).catch(fail)
  }

  const noSpace = (wav: Blob, name: string) => () => {
    download(wav, name)
    setError('El navegador se quedó sin espacio. Descargué la grabación como WAV para que no se pierda.')
  }

  const onTake = (trackId: string, rec: Recording) => {
    const current = albumRef.current
    const ids = sideRef.current
    sideRef.current = undefined
    setSideRecording(undefined)
    if (!current) return

    if (ids) {
      const side: Side = { id: crypto.randomUUID(), audioId: crypto.randomUUID(), trackIds: ids, seconds: rec.seconds }
      saveTake(side.audioId, rec.wav)
        .then(async () => {
          // si ya cerraste el disco, la grabación se guarda igual
          if (albumRef.current?.id !== current.id) {
            return saveAlbum({ ...current, sides: [...(current.sides ?? []), side], updatedAt: Date.now() })
          }
          // las grabaciones de corrido anteriores se quedan: solo tú las borras
          edit({ sides: [...(albumRef.current.sides ?? []), side] })
          await cutAlone(side, rec)
        })
        .catch(noSpace(rec.wav, 'lado - respaldo.wav'))
      return
    }

    const track = current.tracks.find((t) => t.id === trackId)
    if (!track) return
    const take = { id: crypto.randomUUID(), seconds: rec.seconds, peak: rec.peak }
    const old = track.take
    // La toma anterior se borra solo cuando la nueva ya está guardada.
    saveTake(take.id, rec.wav)
      .then(() => {
        editTrack(trackId, { take })
        notify(`${track.position} grabada`)
        if (old) release([old.id])
      })
      .catch(noSpace(rec.wav, `${track.position} - respaldo.wav`))
  }

  /** Separa las rolas solita al terminar; el editor queda abierto para corregir. */
  async function cutAlone(side: Side, rec: Recording) {
    const tracks = side.trackIds.map((id) => albumRef.current!.tracks.find((t) => t.id === id))
    const durations = tracks.map((t) => (t?.durationMs ?? 0) / 1000)
    const expected = durations.reduce((a, b) => a + b, 0)
    // si paraste mucho antes de tiempo no se adivina: se cortaría mal
    const complete = !durations.every(Boolean) || rec.seconds >= expected * 0.85
    if (complete) {
      const { pcm, sampleRate } = decodeWav(await rec.wav.arrayBuffer())
      await saveSide(side, suggestCuts(pcm, sampleRate, side.trackIds.length, options.thresholdDb, durations))
    }
    setPanel({ type: 'side', id: side.id })
    const flip = flipRef.current
    flipRef.current = ''
    notify(!complete ? 'Quedó más corta de lo esperado: revisa los cortes y guarda' : flip ? `Listo. Voltea el disco: el lado ${flip} ya está marcado` : 'Rolas separadas. Ajusta los cortes si hace falta')
  }

  const recorder = useRecorder(onTake, restore)
  const { status, input } = recorder
  const recording = status.phase !== 'idle'
  const active = album?.tracks.find((t) => t.id === status.trackId)

  /** Una rola marcada se graba sola; varias, de corrido y se cortan al final. */
  function start(only?: string) {
    let tracks = albumRef.current!.tracks.filter((t) => (only ? t.id === only : picked.includes(t.id)))
    if (!tracks.length) return notify('Primero selecciona la rola o las rolas que vas a grabar', true)
    if (!input) return notify('Primero conecta la tornamesa', true)
    // un lado a la vez: lo de los otros lados se queda marcado para después de voltear
    const later = tracks.filter((t) => sideOf(t.position) !== sideOf(tracks[0].position))
    tracks = tracks.filter((t) => !later.includes(t))
    flipRef.current = later.length ? sideOf(later[0].position) : ''
    const ids = tracks.map((t) => t.id)
    const several = ids.length > 1
    const known = several && tracks.every((t) => t.durationMs)
    sideRef.current = several ? ids : undefined
    setSideRecording(several ? ids : undefined)
    if (!only) setPicked(later.map((t) => t.id))
    setPanel(undefined)
    setError('')
    notify(options.waitForSound ? 'Listo: baja la aguja' : 'Grabando')
    recorder.start({
      trackId: ids[0],
      options: {
        thresholdDb: options.thresholdDb,
        waitForSound: options.waitForSound,
        // con varias y duraciones conocidas, para sola tras 15 s de silencio al final
        autoSplit: known,
        silenceSeconds: 15,
        expectedSeconds: tracks.reduce((n, t) => n + (t.durationMs ?? 0), 0) / 1000,
      },
    })
  }

  function toggle() {
    if (recording) return recorder.stop()
    const done = albumRef.current!.tracks.filter((t) => picked.includes(t.id) && t.take)
    if (!done.length || !input) return start()
    setQuestion({
      title: done.length === 1 ? `¿Grabar encima de "${done[0].title || done[0].position}"?` : `¿Grabar encima de ${done.length} rolas?`,
      text: 'La grabación actual se reemplaza cuando guardes la nueva. No se puede recuperar.',
      action: 'Grabar encima',
      run: () => start(),
    })
  }

  /** Corta el lado en sus rolas. */
  function askSaveSide(side: Side, bounds: number[]) {
    // solo pregunta si va a pisar grabaciones que no salieron de este mismo lado
    const others = albumRef.current!.tracks.filter((t) => side.trackIds.includes(t.id) && t.take && (t.take.from !== side.id || t.take.custom))
    if (!others.length) return saveSide(side, bounds)
    setQuestion({
      title: `¿Reemplazar ${others.length === 1 ? '1 rola' : `${others.length} rolas`}?`,
      text: 'Estos cortes pisan rolas que regrabaste o ajustaste aparte.',
      action: 'Reemplazar',
      run: () => void saveSide(side, bounds),
    })
  }

  async function saveSide(side: Side, bounds: number[]) {
    const wav = await loadTake(side.audioId)
    if (!wav) return
    try {
      const takes = new Map<string, Track['take']>()
      for (const [i, id] of side.trackIds.entries()) {
        const take = { id: crypto.randomUUID(), seconds: bounds[i + 1] - bounds[i], peak: 0, from: side.id, cut: [bounds[i], bounds[i + 1]] as [number, number] }
        await saveTake(take.id, await sliceWav(wav, bounds[i], bounds[i + 1]))
        takes.set(id, take)
      }
      const current = albumRef.current!
      const old = current.tracks.flatMap((t) => (takes.has(t.id) && t.take ? [t.take.id] : []))
      edit({
        tracks: current.tracks.map((t) => (takes.has(t.id) ? { ...t, take: takes.get(t.id) } : t)),
        sides: current.sides!.map((x) => (x.id === side.id ? { ...x, bounds } : x)),
      })
      release(old)
      setPanel(undefined)
      notify(`${side.trackIds.length} ${side.trackIds.length === 1 ? 'rola guardada' : 'rolas guardadas'}`)
    } catch {
      setError('No hubo espacio para guardar las rolas. El lado completo sigue guardado.')
    }
  }

  /** Vuelve a pegar rolas en una sola grabación para mover sus uniones a mano. */
  async function rebuild(ids: string[], focusId?: string) {
    const albumId = albumRef.current!.id
    const tracks = albumRef.current!.tracks.filter((t) => ids.includes(t.id) && t.take)
    setBusy('Armando la grabación completa…')
    try {
      const wavs = await Promise.all(tracks.map((t) => loadTake(t.take!.id)))
      if (wavs.some((w) => !w)) throw new Error('Falta el audio de una de esas rolas')
      const { wav, marks } = await joinWavs(wavs as Blob[])
      const side: Side = { id: crypto.randomUUID(), audioId: crypto.randomUUID(), trackIds: tracks.map((t) => t.id), bounds: marks, seconds: marks.at(-1) }
      await saveTake(side.audioId, wav)
      if (albumRef.current?.id !== albumId) return
      // las tomas no cambian: solo se anota qué tramo de la grabación es cada una
      edit({
        sides: [...(albumRef.current.sides ?? []), side],
        tracks: albumRef.current.tracks.map((t) => {
          const i = side.trackIds.indexOf(t.id)
          return i < 0 ? t : { ...t, take: { ...t.take!, from: side.id, cut: [marks[i], marks[i + 1]] as [number, number], custom: false } }
        }),
      })
      setPicked([])
      const at = side.trackIds.indexOf(focusId ?? '')
      setPanel({ type: 'side', id: side.id, focus: at < 0 ? 0 : Math.min(at + 1, tracks.length - 1) })
      notify('Grabación armada. Mueve la barra entre dos rolas y guarda')
    } catch (e) {
      notify((e as Error).message || 'No hubo espacio para armar la grabación', true)
    } finally {
      setBusy('')
    }
  }

  /** Si la grabación de la que salió esta rola ya no está, se rearma con sus compañeras. */
  function openTrack(t: Track) {
    const current = albumRef.current!
    const from = t.take?.from
    const lost = from && !current.sides?.some((x) => x.trackIds.includes(t.id))
    const mates = lost ? current.tracks.filter((x) => x.take?.from === from) : []
    if (mates.length > 1) return void rebuild(mates.map((x) => x.id), t.id)
    setPanel({ type: 'track', id: t.id })
  }

  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.code !== 'Space' || e.repeat || !albumRef.current || el.closest('input,select,button,textarea') || document.querySelector('.editor,dialog[open]')) return
      e.preventDefault()
      toggleRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => localStorage.setItem('surco-options', JSON.stringify(options)), [options])
  useEffect(() => localStorage.setItem('surco-restore', JSON.stringify(restore)), [restore])
  useEffect(() => {
    if (!album) listAlbums().then(setLibrary).catch(fail)
  }, [album])
  useEffect(() => void navigator.storage?.persist?.(), [])

  function open(next: Album) {
    setPanel(undefined)
    setPicked([])
    albumRef.current = next
    setAlbum(next)
    setError('')
    window.scrollTo(0, 0)
  }

  function close() {
    recorder.stop()
    setPanel(undefined)
    albumRef.current = undefined
    setAlbum(undefined)
    setError('')
  }

  async function pick(releaseId: string) {
    setBusy('Trayendo portada y rolas…')
    setError('')
    try {
      const next = await loadAlbum(releaseId)
      await saveAlbum(next)
      open(next)
    } catch (e) {
      fail(e)
    } finally {
      setBusy('')
    }
  }

  function blank() {
    const next: Album = {
      id: crypto.randomUUID(),
      title: '',
      artist: '',
      year: '',
      label: '',
      tracks: [blankTrack(1)],
      updatedAt: Date.now(),
    }
    open(next)
    commit(next)
  }

  function remove(target: Album) {
    setQuestion({
      title: `¿Borrar "${target.title || 'Sin título'}"?`,
      text: 'Se borran el disco y todas sus grabaciones. No se puede recuperar.',
      action: 'Borrar disco',
      run: () =>
        void deleteAlbum(target)
          .then(() => listAlbums())
          .then(setLibrary)
          .catch(fail),
    })
  }

  /** Con grabación: borra solo la grabación. Sin ella: quita la rola. Siempre pregunta. */
  function removeTrack(t: Track) {
    const name = t.title || t.position
    const take = t.take
    setQuestion(
      take
        ? {
            title: `¿Borrar la grabación de "${name}"?`,
            text: 'La rola se queda en la lista para que la vuelvas a grabar.',
            action: 'Borrar grabación',
            run: () => {
              editTrack(t.id, { take: undefined })
              release([take.id])
              setPanel(undefined)
              notify('Grabación borrada')
            },
          }
        : {
            title: `¿Quitar "${name}" del álbum?`,
            text: 'La puedes recuperar con el botón de sincronizar.',
            action: 'Quitar rola',
            run: () => {
              const current = albumRef.current!
              edit({ tracks: current.tracks.filter((x) => x.id !== t.id), removed: [...(current.removed ?? []), t] })
              setPicked((now) => now.filter((id) => id !== t.id))
              setPanel(undefined)
              notify('Rola quitada')
            },
          },
    )
  }

  async function sync() {
    const id = albumRef.current!.id
    setSyncing(true)
    try {
      const { releaseId, tracks } = await officialTracks(albumRef.current!)
      const current = albumRef.current
      if (current?.id !== id) return
      const merged = mergeTracks(current.tracks, tracks, current.removed)
      const back = new Set(merged.tracks.map((t) => t.id))
      edit({ releaseId, tracks: merged.tracks, removed: current.removed?.filter((t) => !back.has(t.id)) })
      notify(merged.added ? `Recuperé ${merged.added} ${merged.added === 1 ? 'rola' : 'rolas'}` : 'No faltaba ninguna rola')
    } catch (e) {
      notify((e as Error).message, true)
    } finally {
      setSyncing(false)
    }
  }

  /** La lista de internet traía una rola menos: se agrega y se corta de la grabación que ya existe. */
  function addMissing(side: Side, at: number, bounds: number[], seconds: number) {
    const current = albumRef.current!
    const cut = insertCut(bounds, at, seconds)
    const after = cut.index > 0
    const neighbor = side.trackIds[after ? cut.index - 1 : 0]
    const track = { ...blankTrack(current.tracks.length + 1, current.artist), extra: true }
    const next: Side = { ...side, trackIds: [...side.trackIds.slice(0, cut.index), track.id, ...side.trackIds.slice(cut.index)], bounds: cut.bounds, seconds }
    edit({
      // una toma suelta que pasa a ser grabación: así guardar no pregunta si pisarla
      tracks: insertTrack(
        current.tracks.map((t) => (t.take?.id === side.audioId ? { ...t, take: { ...t.take, from: side.id } } : t)),
        neighbor,
        after,
        track,
      ),
      sides: [...(current.sides ?? []).filter((x) => x.id !== side.id), next],
    })
    setPanel({ type: 'side', id: side.id, focus: cut.index })
    notify('Rola agregada. Ponle nombre en la lista, ajusta las barras y guarda')
  }

  function addTrack() {
    const track = blankTrack(album!.tracks.length + 1, album!.artist)
    edit({ tracks: [...album!.tracks, track] })
  }

  async function exportOne(t: Track) {
    setBusy(`Preparando ${extension(format).toUpperCase()}…`)
    try {
      download(await renderTrack(albumRef.current!, t, format, restore), fileName(albumRef.current!, t, format))
      notify('Descarga lista')
    } catch (e) {
      fail(e)
    } finally {
      setBusy('')
    }
  }

  async function exportAll() {
    const current = albumRef.current!
    const total = current.tracks.filter((t) => t.take).length
    setBusy(`Preparando 0/${total}…`)
    try {
      const { name, blob } = await renderAlbum(current, format, restore, (n) => setBusy(`Preparando ${n}/${total}…`))
      download(blob, name)
      notify('Álbum descargado')
    } catch (e) {
      fail(e)
    } finally {
      setBusy('')
    }
  }

  function renderPanel() {
    if (!album || !panel || recording) return undefined
    const close = () => setPanel(undefined)
    if (panel.type === 'album') {
      const done = album.tracks.filter((t) => t.take)
      if (!done.length) return undefined
      return <Player key={album.id} tracks={done} restore={restore} onClose={close} onState={(id, playing) => setSounding(id ? { id, playing } : undefined)} />
    }
    if (panel.type === 'track') {
      const t = album.tracks.find((x) => x.id === panel.id)
      if (!t?.take) return undefined
      const take = t.take
      const title = `${t.position} · ${t.title || 'sin título'}`
      const rerecord = () =>
        setQuestion({
          title: `¿Grabar de nuevo solo "${t.title || t.position}"?`,
          text: 'Las demás rolas no se tocan. Baja la aguja donde empieza y detén al terminar.',
          action: 'Grabar solo esta',
          run: () => start(t.id),
        })
      // si la que sigue se comió el final, se pegan las dos y se mueve la barra
      const next = album.tracks[album.tracks.indexOf(t) + 1]
      const join = next?.take ? { title: next.title || next.position, run: () => void rebuild([t.id, next.id], t.id) } : undefined
      // la grabación de corrido de donde salió (o la última que la incluye)
      const holds = album.sides?.filter((x) => x.trackIds.includes(t.id)) ?? []
      const source = holds.find((x) => x.id === take.from) ?? holds.at(-1)
      // recortar siempre abre la grabación completa, aunque luego la hayas regrabado suelta
      const whole = panel.whole ?? true
      const alone = !!source && take.from !== source.id
      // si a la grabación le faltan los cortes, se ponen ahí mismo
      if (source && whole && !source.bounds) {
        return <Editor key={source.audioId} {...sideEditor(source)} />
      }
      if (source && whole) {
        const i = source.trackIds.indexOf(t.id)
        const [a, b] = !alone && take.cut ? take.cut : [source.bounds![i], source.bounds![i + 1]]
        const trim = alone ? undefined : take.trim
        return (
          <Editor
            key={`${take.id}-whole`}
            title={`${title} · ${alone ? 'guardar cambia tu regrabación por este tramo' : 'mueve sus dos barras'}`}
            audioId={source.audioId}
            labels={[t.title]}
            bounds={trim ? [a + trim.start, a + trim.end] : [a, b]}
            marks={source.bounds!.filter((m) => Math.abs(m - a) > 0.5 && Math.abs(m - b) > 0.5)}
            whole
            thresholdDb={options.thresholdDb}
            onClose={close}
            onSide={() => setPanel({ type: 'side', id: source.id })}
            onRerecord={rerecord}
            join={join}
            onAdd={(at) => addMissing(source, at, source.bounds!, source.seconds ?? source.bounds!.at(-1)!)}
            onOwn={alone ? () => setPanel({ type: 'track', id: t.id, whole: false }) : undefined}
            onSave={async ([start, end]) => {
              const wav = await loadTake(source.audioId)
              if (!wav) return
              try {
                const next = { id: crypto.randomUUID(), seconds: end - start, peak: 0, from: source.id, cut: [start, end] as [number, number], custom: true }
                await saveTake(next.id, await sliceWav(wav, start, end))
                editTrack(t.id, { take: next })
                release([take.id])
                notify('Rola guardada. Las demás quedan igual')
                close()
              } catch {
                setError('No hubo espacio para guardar la rola.')
              }
            }}
          />
        )
      }
      return (
        <Editor
          key={take.id}
          title={!source && take.from ? `${title} · su grabación completa ya no existe` : title}
          audioId={take.id}
          labels={[t.title]}
          bounds={take.trim ? [take.trim.start, take.trim.end] : [0, take.seconds]}
          thresholdDb={options.thresholdDb}
          restore={restore}
          autoPlay
          onClose={close}
          onWhole={source ? () => setPanel({ type: 'track', id: t.id, whole: true }) : undefined}
          onRerecord={rerecord}
          join={join}
          onAdd={(at, bounds, seconds) => {
            // una sola toma con dos rolas adentro: la toma pasa a ser la grabación completa
            const side: Side = { id: crypto.randomUUID(), audioId: take.id, trackIds: [t.id] }
            addMissing(side, at, bounds, seconds)
          }}
          onSave={([start, end], seconds) => {
            editTrack(t.id, { take: { ...take, trim: start < 0.05 && end > seconds - 0.05 ? undefined : { start, end } } })
            notify('Recorte guardado')
            close()
          }}
        />
      )
    }
    const side = album.sides?.find((x) => x.id === panel.id)
    return side ? <Editor key={`${side.audioId}-${side.trackIds.join()}-${panel.focus}`} focus={panel.focus} {...sideEditor(side)} /> : undefined
  }

  function sideEditor(side: Side): EditorProps {
    const tracks = side.trackIds.map(
      (id) => album!.tracks.find((t) => t.id === id) ?? album!.removed?.find((t) => t.id === id) ?? blankTrack(0),
    )
    return {
      title: `${sideName(tracks[0].position)} · arrastra las barras a donde empieza cada rola`,
      audioId: side.audioId,
      labels: tracks.map((t) => `${t.position} ${t.title}`),
      bounds: side.bounds,
      durations: tracks.map((t) => (t.durationMs ?? 0) / 1000),
      thresholdDb: options.thresholdDb,
      onClose: () => setPanel(undefined),
      onSave: (bounds) => askSaveSide(side, bounds),
      onAdd: (at, bounds, seconds) => addMissing(side, at, bounds, seconds),
    }
  }

  const pickable = !recording
  const mark = (ids: string[], on: boolean) =>
    setPicked((now) => (on ? [...new Set([...now, ...ids])] : now.filter((id) => !ids.includes(id))))
  const chosen = album?.tracks.filter((t) => picked.includes(t.id)) ?? []
  const replaced = chosen.filter((t) => t.take).length
  // avance estimado por duración: solo para acompañar, los cortes reales se ajustan al final
  const sideTracks = album?.tracks.filter((t) => sideRecording?.includes(t.id)) ?? []
  const progress = status.phase === 'recording' ? estimate(sideTracks.map((t) => t.durationMs), status.seconds) : null

  function live(id: string) {
    const i = sideTracks.findIndex((t) => t.id === id)
    if (!recording || (sideRecording ? i < 0 : id !== status.trackId)) return undefined
    if (status.phase === 'waiting') return { text: 'esperando…', fraction: 0, state: 'next' }
    if (!progress) return { text: '● grabando', fraction: 0, state: 'rolling' }
    if (i < progress.index) return { text: '✓ listo', fraction: 1, state: 'past' }
    if (i > progress.index) return { text: 'sigue', fraction: 0, state: 'next' }
    return { text: '● grabando', fraction: progress.fraction, state: 'rolling' }
  }

  const recorded = album?.tracks.filter((t) => t.take).length ?? 0

  return (
    <>
      <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
        <filter id="liquid" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.008 0.012" numOctaves="2" seed="7" result="noise" />
          <feGaussianBlur in="noise" stdDeviation="2" result="soft" />
          <feDisplacementMap in="SourceGraphic" in2="soft" scale="60" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <div className="backdrop" style={background ? { backgroundImage: `url(${background})` } : undefined} />
      <header>
        <button className="brand" onClick={close}>
          <Logo /> surco
        </button>
        {album && <IconButton icon={ArrowLeft} end tip="Mi colección" onClick={close} />}
      </header>

      {error && <p className="error banner">{error}</p>}
      <Confirm question={question} onClose={() => setQuestion(undefined)} />
      {toast && (
        <div key={toast.key} className={`toast glass ${toast.bad ? 'bad' : ''}`} role={toast.bad ? 'alert' : 'status'}>
          {toast.bad ? <CircleAlert size={17} /> : <CircleCheck size={17} />} {toast.text}
        </div>
      )}

      {!album ? (
        <Home library={library} busy={busy} onPick={pick} onBlank={blank} onOpen={open} onDelete={remove} />
      ) : (
        <>
          <main className="album">
            <aside>
              <Sleeve cover={album.cover} title={album.title} artist={album.artist} out={!!input || !!sounding} spinning={status.phase === 'recording' || !!sounding?.playing} />
              <input className="title" value={album.title} placeholder="Nombre del álbum" onChange={(e) => edit({ title: e.target.value })} />
              <input className="artist" value={album.artist} placeholder="Artista" onChange={(e) => edit({ artist: e.target.value })} />
              <div className="meta">
                <input value={album.year} placeholder="Año" inputMode="numeric" maxLength={4} onChange={(e) => edit({ year: e.target.value })} />
                <input value={album.label} placeholder="Disquera" onChange={(e) => edit({ label: e.target.value })} />
              </div>
              <label className="upload tip" data-tip={album.cover ? 'Cambiar portada' : 'Subir portada'}>
                <span className="icon">
                  <ImagePlus size={17} />
                </span>
                <input type="file" accept="image/jpeg,image/png" hidden onChange={(e) => e.target.files?.[0] && edit({ cover: e.target.files[0] })} />
              </label>
            </aside>

            <section className="tracks">
              <div className="toolbar">
                <h2>
                  {recorded} de {album.tracks.length} grabadas
                </h2>
                <select value={format} onChange={(e) => setFormat(e.target.value as Format)} aria-label="Formato">
                  <option value="alac">Apple Lossless · .m4a</option>
                  <option value="flac">FLAC · sin pérdida</option>
                  <option value="wav">WAV · 24 bits</option>
                  <option value="mp3">MP3 · 320 kbps</option>
                </select>
                {busy && <small className="live">{busy}</small>}
                <IconButton icon={ListMusic} disabled={!recorded || recording} tip="Reproducir disco" onClick={() => setPanel({ type: 'album' })} />
                <IconButton icon={RefreshCw} spin={syncing} disabled={syncing || recording} tip="Sincronizar rolas del álbum" onClick={sync} />
                <IconButton icon={busy ? LoaderCircle : Download} spin={!!busy} on={recorded > 0} end disabled={!recorded || !!busy || recording} tip="Descargar álbum (ZIP)" onClick={exportAll} />
              </div>

              <ol>
                {album.tracks.map((t, i) => {
                  const side = sideOf(t.position)
                  const header = side && side !== sideOf(album.tracks[i - 1]?.position ?? '')
                  return (
                    <li key={t.id}>
                      {header && (
                        <h3>
                          Lado {side}
                          {pickable && <SelectAll ids={album.tracks.filter((x) => sideOf(x.position) === side).map((x) => x.id)} picked={picked} onPick={mark} />}
                        </h3>
                      )}
                      {i === 0 && !side && pickable && (
                        <h3>
                          Rolas <SelectAll ids={album.tracks.map((x) => x.id)} picked={picked} onPick={mark} />
                        </h3>
                      )}
                      <div
                        className={`track ${picked.includes(t.id) ? 'active' : ''} ${t.take ? 'done' : ''} ${live(t.id)?.state ?? (sounding?.id === t.id ? 'rolling' : '')}`}
                        style={{ '--progress': `${(live(t.id)?.fraction ?? 0) * 100}%` } as React.CSSProperties}
                        onClick={(e) => {
                          if (recording || (e.target as HTMLElement).closest('input,label,button')) return
                          mark([t.id], !picked.includes(t.id))
                        }}
                      >
                        <label className="check tip" data-tip={picked.includes(t.id) ? 'Quitar de la grabación' : 'Marcar para grabar'}>
                          <input type="checkbox" disabled={recording} checked={picked.includes(t.id) || !!live(t.id)} onChange={(e) => mark([t.id], e.target.checked)} aria-label={`Grabar ${t.position}`} />
                          <span className="icon">
                            <Check size={17} />
                          </span>
                        </label>
                        <button className="pos" disabled={recording} aria-label={`Rola ${t.position}`} onClick={() => mark([t.id], !picked.includes(t.id))}>
                          {t.position}
                        </button>
                        <input value={t.title} placeholder="Nombre de la rola" onChange={(e) => editTrack(t.id, { title: e.target.value })} />
                        <span className="len">{t.take ? clock(takeSeconds(t.take)) : t.durationMs ? clock(t.durationMs / 1000) : '–:––'}</span>
                        <span className="actions" onClick={(e) => e.stopPropagation()}>
                          {live(t.id) && <Live text={live(t.id)!.text} state={live(t.id)!.state} />}
                          {!recording && t.take && (
                            <>
                              <IconButton icon={Play} tip="Escuchar y recortar" disabled={!!busy} onClick={() => openTrack(t)} />
                              <IconButton icon={Download} tip={`Descargar ${extension(format).toUpperCase()}`} disabled={!!busy} onClick={() => exportOne(t)} />
                            </>
                          )}
                          {!recording && (
                            <IconButton icon={X} end tip={t.take ? 'Borrar grabación' : 'Quitar rola'} onClick={() => removeTrack(t)} />
                          )}
                        </span>
                      </div>
                    </li>
                  )
                })}
              </ol>
              <IconButton icon={Plus} tip="Agregar rola" disabled={recording} onClick={addTrack} />
              <Takes
                sides={album.sides ?? []}
                tracks={[...album.tracks, ...(album.removed ?? [])]}
                picked={picked.length}
                joinable={album.tracks.filter((t) => picked.includes(t.id) && t.take).length}
                onJoin={() => void rebuild(picked)}
                disabled={recording}
                onCut={(side) => setPanel({ type: 'side', id: side.id })}
                onUsePicked={(side) => {
                  const ids = album.tracks.filter((t) => picked.includes(t.id)).map((t) => t.id)
                  edit({ sides: album.sides!.map((x) => (x.id === side.id ? { ...x, trackIds: ids, bounds: undefined, seconds: x.seconds ?? x.bounds?.at(-1) } : x)) })
                  setPicked([])
                  setPanel({ type: 'side', id: side.id })
                }}
                onDownload={async (side, name) => {
                  const wav = await loadTake(side.audioId)
                  if (wav) download(wav, `${safeName(`${album.title} - ${name}`)}.wav`)
                  else notify('No encontré este audio', true)
                }}
                onDelete={(side, name) =>
                  setQuestion({
                    title: `¿Borrar "${name}"?`,
                    text: 'Las rolas ya cortadas se quedan, pero no podrás volver a cortarlas desde aquí. No se puede recuperar.',
                    action: 'Borrar grabación',
                    run: () => {
                      edit({ sides: albumRef.current!.sides!.filter((x) => x.id !== side.id) })
                      release([side.audioId])
                      setPanel(undefined)
                    },
                  })
                }
              />
              <p className="hint">Barra espaciadora: grabar / detener.</p>
            </section>
          </main>
          <Deck
            recorder={recorder}
            options={options}
            onOptions={setOptions}
            onToggle={toggle}
            restore={restore}
            onRestore={setRestore}
            hint={
              chosen.length === 0
                ? 'Selecciona qué vas a grabar'
                : `${chosen.length === 1 ? '1 rola' : `${chosen.length} rolas de corrido`}${replaced ? ` · reemplaza ${replaced}` : ''}`
            }
            recordingLabel={
              sideRecording ? `${sideRecording.length} rolas de corrido` : active ? `${active.position} · ${active.title || 'sin título'}` : ''
            }
            panel={renderPanel()}
          />
        </>
      )}
    </>
  )
}

function SelectAll({ ids, picked, onPick }: { ids: string[]; picked: string[]; onPick(ids: string[], on: boolean): void }) {
  const all = ids.every((id) => picked.includes(id))
  return <IconButton icon={all ? ListX : ListChecks} on={all} tip={all ? 'Quitar marcas' : 'Marcar todas'} onClick={() => onPick(ids, !all)} />
}

function Live({ text, state }: { text: string; state: string }) {
  const Icon = state === 'rolling' ? Disc3 : state === 'past' ? Check : Clock
  const label = text.replace(/^[●✓] /, '')
  return (
    <span className="tip" data-tip={state === 'rolling' ? `${label} (estimado)` : label}>
      <span className="live" role="img" aria-label={label}>
        <Icon size={18} className={state === 'rolling' ? 'spin' : undefined} />
      </span>
    </span>
  )
}
