import type { Restore } from './restore'
import restoreUrl from './restore.worklet.ts?worker&url'
import type { Block } from './segmenter'

// Junta el audio en bloques de ~43 ms y lo manda al hilo principal.
const WORKLET = `
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(4096); this.n = 0 }
  process([input]) {
    if (!input.length) return true
    const l = input[0], r = input[1] || input[0]
    for (let i = 0; i < l.length; i++) {
      this.buf[this.n++] = l[i]; this.buf[this.n++] = r[i]
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice()); this.n = 0 }
    }
    return true
  }
}
registerProcessor('tap', Tap)
`

export interface Level extends Block {
  peakL: number
  peakR: number
}

export interface Input {
  sampleRate: number
  channels: number
  deviceId: string
  setMonitor(on: boolean): void
  /** limpieza de lo que se escucha; la grabación va cruda */
  setRestore(settings: Restore): void
  setOutput(deviceId: string): Promise<void>
  close(): void
}

export async function openInput(
  deviceId: string | undefined,
  onBlock: (b: Level) => void,
  onLost: () => void,
): Promise<Input> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      // Sin "mejoras" de llamada: arruinan la música.
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 2 },
      sampleSize: { ideal: 24 },
    },
  })
  const track = stream.getAudioTracks()[0]
  const settings = track.getSettings()
  let context: AudioContext | undefined
  try {
    context = new AudioContext(settings.sampleRate ? { sampleRate: settings.sampleRate } : undefined)
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
    await context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url))
    await context.audioWorklet.addModule(restoreUrl)
    const source = context.createMediaStreamSource(stream)
    const cleaner = new AudioWorkletNode(context, 'restore', {
      channelCount: 2,
      channelCountMode: 'explicit',
      outputChannelCount: [2],
    })
    const tap = new AudioWorkletNode(context, 'tap', { channelCount: 2, channelCountMode: 'explicit' })
    const monitor = new GainNode(context, { gain: 0 })
    const sink = new GainNode(context, { gain: 0 }) // mantiene vivo el worklet sin sonar
    source.connect(tap).connect(sink).connect(context.destination)
    source.connect(cleaner).connect(monitor).connect(context.destination)

    const rate = context.sampleRate
    tap.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      const pcm = new Int32Array(data.length)
      let sum = 0
      let peakL = 0
      let peakR = 0
      for (let i = 0; i < data.length; i++) {
        const v = Math.max(-1, Math.min(1, data[i]))
        pcm[i] = Math.min(8388607, Math.round(v * 8388608))
        sum += v * v
        if (i % 2) peakR = Math.max(peakR, Math.abs(v))
        else peakL = Math.max(peakL, Math.abs(v))
      }
      const db = 10 * Math.log10(sum / data.length + 1e-12)
      onBlock({ pcm, db, seconds: data.length / 2 / rate, peakL, peakR })
    }
    track.onended = onLost
    await context.resume()

    const ctx = context
    return {
      sampleRate: rate,
      channels: settings.channelCount ?? 2,
      deviceId: settings.deviceId ?? deviceId ?? '',
      setMonitor: (on) => {
        monitor.gain.value = on ? 1 : 0
      },
      setRestore: (settings) => cleaner.port.postMessage(settings),
      setOutput: async (id) => {
        await (ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId?.(id)
      },
      close: () => {
        tap.port.onmessage = null
        track.onended = null
        stream.getTracks().forEach((t) => t.stop())
        void ctx.close()
      },
    }
  } catch (error) {
    stream.getTracks().forEach((t) => t.stop())
    void context?.close()
    throw error
  }
}

/** La tornamesa USB suele aparecer como "USB Audio CODEC". */
export const pickTurntable = (devices: MediaDeviceInfo[]) =>
  devices.find((d) => isTurntable(d.label)) ??
  devices.find((d) => /usb/i.test(d.label))

export const canPickOutput = () => 'setSinkId' in AudioContext.prototype

export const isTurntable = (label: string) => /technica|lp\d{2,3}|turntable|usb audio codec/i.test(label)
