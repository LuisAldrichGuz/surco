import { isActive, Restorer, type Restore } from './restore'

declare const sampleRate: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, ctor: unknown): void

class RestoreProcessor extends AudioWorkletProcessor {
  private restorer?: Restorer

  constructor() {
    super()
    this.port.onmessage = (e: MessageEvent<Restore>) => {
      this.restorer = isActive(e.data) ? new Restorer(sampleRate, e.data) : undefined
    }
  }

  process([input]: Float32Array[][], [output]: Float32Array[][]) {
    if (!input.length) return true
    output[0].set(input[0])
    output[1].set(input[1] ?? input[0])
    this.restorer?.run(output[0], output[1])
    return true
  }
}

registerProcessor('restore', RestoreProcessor)
