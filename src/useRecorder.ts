import { useCallback, useEffect, useRef, useState } from 'react'
import { canPickOutput, isTurntable, openInput, pickTurntable, type Input, type Level } from './audio/input'
import type { Restore } from './audio/restore'
import { Segmenter, type Block, type SegmenterOptions } from './audio/segmenter'
import { encodeWav } from './audio/wav'

export interface Recording {
  wav: Blob
  seconds: number
  peak: number
}

export interface Status {
  phase: 'idle' | 'waiting' | 'recording'
  seconds: number
  trackId?: string
}

export interface Target {
  trackId: string
  options: SegmenterOptions
}

export function useRecorder(onTake: (trackId: string, rec: Recording) => void, listen: Restore) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [input, setInput] = useState<Input | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<Status>({ phase: 'idle', seconds: 0 })
  const [monitor, setMonitor] = useState(false)
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([])
  const [output, setOutput] = useState('')
  const [levels, setLevels] = useState({ l: 0, r: 0, clipped: false })

  const inputRef = useRef<Input | null>(null)
  const session = useRef<{ target: Target; segmenter: Segmenter } | null>(null)
  const request = useRef(0)
  const onTakeRef = useRef(onTake)
  onTakeRef.current = onTake

  const emit = useCallback((trackId: string, blocks: Block[]) => {
    const rate = inputRef.current!.sampleRate
    let peak = 0
    for (const b of blocks) for (const v of b.pcm) peak = Math.max(peak, Math.abs(v) / 8388608)
    return onTakeRef.current(trackId, {
      wav: encodeWav(blocks.map((b) => b.pcm), rate),
      seconds: blocks.reduce((n, b) => n + b.seconds, 0),
      peak,
    })
  }, [])

  const stop = useCallback(() => {
    const current = session.current
    session.current = null
    setStatus({ phase: 'idle', seconds: 0 })
    const blocks = current?.segmenter.finish()
    if (current && blocks) emit(current.target.trackId, blocks)
  }, [emit])

  const onBlock = useCallback(
    (block: Level) => {
      const peak = Math.max(block.peakL, block.peakR)
      setLevels((prev) => ({ l: block.peakL, r: block.peakR, clipped: prev.clipped || peak >= 0.999 }))
      const current = session.current
      if (!current) return
      // el segmentador solo devuelve algo cuando el lado terminó solo
      const done = current.segmenter.push(block)
      if (done) {
        session.current = null
        emit(current.target.trackId, done)
      }
      const now = session.current
      setStatus(
        now
          ? { phase: now.segmenter.state, seconds: now.segmenter.seconds, trackId: now.target.trackId }
          : { phase: 'idle', seconds: 0 },
      )
    },
    [emit],
  )

  const connect = useCallback(
    async (deviceId?: string) => {
      const mine = ++request.current
      stop()
      inputRef.current?.close()
      inputRef.current = null
      setInput(null)
      setError('')
      const lost = () => {
        stop()
        inputRef.current?.close()
        inputRef.current = null
        setInput(null)
        setError('Se desconectó la entrada de audio. Lo que iba grabado se guardó.')
      }
      try {
        let next = await openInput(deviceId, onBlock, lost)
        const all = await navigator.mediaDevices.enumerateDevices()
        const inputs = all.filter((d) => d.kind === 'audioinput')
        // Ya con permiso hay nombres: cambia sola a la tornamesa.
        const turntable = !deviceId && pickTurntable(inputs)
        if (turntable && turntable.deviceId !== next.deviceId) {
          next.close()
          next = await openInput(turntable.deviceId, onBlock, lost)
        }
        if (mine !== request.current) return next.close()
        inputRef.current = next
        setDevices(inputs)
        if (canPickOutput()) {
          const outs = all.filter((d) => d.kind === 'audiooutput' && d.label)
          setOutputs(outs)
          // Si la salida del sistema es la propia tornamesa, no se oiría nada: busca otra.
          const current = outs.find((d) => d.deviceId === 'default')
          const other = outs.find((d) => d.deviceId !== 'default' && !isTurntable(d.label))
          setOutput(current && isTurntable(current.label) && other ? other.deviceId : 'default')
        }
        setInput(next)
        setMonitor(false)
        setLevels({ l: 0, r: 0, clipped: false })
      } catch (e) {
        if (mine !== request.current) return
        const name = (e as Error).name
        setError(
          name === 'NotAllowedError'
            ? 'No diste permiso al micrófono. Actívalo en el candado de la barra de direcciones.'
            : `No pude abrir la entrada de audio: ${(e as Error).message}`,
        )
      }
    },
    [onBlock, stop],
  )

  const start = useCallback((target: Target) => {
    if (!inputRef.current || session.current) return
    const segmenter = new Segmenter(target.options)
    session.current = { target, segmenter }
    setStatus({ phase: segmenter.state, seconds: 0, trackId: target.trackId })
    setLevels((l) => ({ ...l, clipped: false }))
  }, [])

  useEffect(() => inputRef.current?.setMonitor(monitor), [monitor, input])
  useEffect(() => inputRef.current?.setRestore(listen), [listen, input])
  useEffect(() => {
    if (output) inputRef.current?.setOutput(output === 'default' ? '' : output).catch(() => setError('No pude usar esa salida.'))
  }, [output, input])
  useEffect(() => () => inputRef.current?.close(), [])

  const recording = status.phase !== 'idle'
  useEffect(() => {
    if (!recording) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    const lock = navigator.wakeLock?.request('screen').catch(() => undefined)
    return () => {
      window.removeEventListener('beforeunload', warn)
      void lock?.then((l) => l?.release())
    }
  }, [recording])

  return { devices, input, error, status, levels, monitor, setMonitor, outputs, output, setOutput, connect, start, stop }
}
