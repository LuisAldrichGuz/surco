import { Mp3Encoder } from '@breezystack/lamejs'
import { encodeAlac, type M4aTags } from './alac'
import { encodeFlac, type FlacTags } from './flac'
import { restore, type Restore } from './restore'
import { trimPcm, type Trim } from './trim'
import { decodeWav, encodeWav } from './wav'

export interface EncodeJob {
  format: 'alac' | 'flac' | 'wav' | 'mp3'
  restore: Restore
  trim?: Trim
  wav: Blob
  tags?: FlacTags
  m4a?: M4aTags
}

self.onmessage = async (e: MessageEvent<EncodeJob>) => {
  const decoded = decodeWav(await e.data.wav.arrayBuffer())
  const { sampleRate } = decoded
  // primero se limpia la toma entera (ahí está el surco vacío) y luego se recorta
  const pcm = trimPcm(restore(decoded.pcm, sampleRate, e.data.restore), sampleRate, e.data.trim)
  if (e.data.format === 'wav') {
    self.postMessage(encodeWav([pcm], sampleRate))
    return
  }
  if (e.data.format === 'alac') {
    const m4a = encodeAlac(pcm, sampleRate, e.data.m4a)
    self.postMessage(new Blob([m4a as Uint8Array<ArrayBuffer>], { type: 'audio/mp4' }))
    return
  }
  if (e.data.format === 'flac') {
    const flac = encodeFlac(pcm, sampleRate, e.data.tags)
    self.postMessage(new Blob([flac as Uint8Array<ArrayBuffer>], { type: 'audio/flac' }))
    return
  }
  const encoder = new Mp3Encoder(2, sampleRate, 320)
  const out: Uint8Array[] = []
  const STEP = 1152
  const frames = pcm.length / 2
  for (let at = 0; at < frames; at += STEP) {
    const n = Math.min(STEP, frames - at)
    const left = new Int16Array(n)
    const right = new Int16Array(n)
    for (let i = 0; i < n; i++) {
      left[i] = pcm[(at + i) * 2] >> 8
      right[i] = pcm[(at + i) * 2 + 1] >> 8
    }
    const chunk = encoder.encodeBuffer(left, right)
    if (chunk.length) out.push(new Uint8Array(chunk))
  }
  out.push(new Uint8Array(encoder.flush()))
  self.postMessage(new Blob(out as Uint8Array<ArrayBuffer>[], { type: 'audio/mpeg' }))
}
