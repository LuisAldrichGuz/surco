/**
 * Limpieza de vinilo. El mismo código corre al escuchar en vivo (worklet) y al exportar (worker).
 * La grabación original nunca se modifica.
 */
export interface Restore {
  /** filtro subsónico: quita el retumbe del motor y los discos pandeados */
  rumble: boolean
  /** repara clics y pops cortos */
  declick: boolean
  /** zumbido de corriente (60 Hz y armónicos) */
  hum: boolean
  /** reducción de estática/siseo, 0 = apagada, 1 = fuerte */
  denoise: number
}

/** Lo habitual al archivar vinilo: intervenir lo mínimo y nada de reducción de ruido. */
export const RECOMMENDED: Restore = { rumble: true, declick: true, hum: false, denoise: 0 }

export const isActive = (r: Restore) => r.rumble || r.declick || r.hum || r.denoise > 0

class Biquad {
  private x1 = 0
  private x2 = 0
  private y1 = 0
  private y2 = 0
  private b0: number
  private b1: number
  private b2: number
  private a1: number
  private a2: number

  constructor(type: 'highpass' | 'notch', freq: number, q: number, rate: number) {
    const w = (2 * Math.PI * freq) / rate
    const alpha = Math.sin(w) / (2 * q)
    const cos = Math.cos(w)
    const a0 = 1 + alpha
    const b = type === 'highpass' ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2] : [1, -2 * cos, 1]
    ;[this.b0, this.b1, this.b2] = b.map((v) => v / a0)
    this.a1 = (-2 * cos) / a0
    this.a2 = (1 - alpha) / a0
  }

  run(data: Float32Array) {
    for (let i = 0; i < data.length; i++) {
      const x = data[i]
      const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2
      this.x2 = this.x1
      this.x1 = x
      this.y2 = this.y1
      this.y1 = y
      data[i] = y
    }
  }
}

const LOOK = 128 // retraso del reparador de clics, en muestras
const MAX_CLICK = 96 // más largo que esto (2 ms) es música, no un clic
const GAP = 24
const MASK = 1023

class Declicker {
  private ring = new Float32Array(MASK + 1)
  private n = 0
  private average = 0.01
  private start = -1
  private end = -1

  run(data: Float32Array) {
    const x = this.ring
    for (let i = 0; i < data.length; i++) {
      const n = this.n++
      x[n & MASK] = data[i]
      // un clic es un salto brusco comparado con lo que venía sonando
      const jump = Math.abs(data[i] - 2 * x[(n - 1) & MASK] + x[(n - 2) & MASK])
      if (n > 480 && jump > 0.02 && jump > 12 * this.average) {
        if (this.start < 0) this.start = n - 2
        this.end = n + 1
      }
      this.average += (Math.min(jump, 4 * this.average + 1e-5) - this.average) / 480
      // un clic de tope plano solo salta en sus orillas: espera un hueco antes de cerrarlo
      if (this.start >= 0 && n > this.end + GAP) {
        const length = this.end - this.start + 1
        if (length <= MAX_CLICK) {
          const from = x[(this.start - 1) & MASK]
          const to = x[(this.end + 1) & MASK]
          for (let k = 0; k < length; k++) x[(this.start + k) & MASK] = from + ((to - from) * (k + 1)) / (length + 1)
        }
        this.start = -1
      }
      data[i] = n >= LOOK ? x[(n - LOOK) & MASK] : 0
    }
  }
}

const SIZE = 2048
const HOP = 512
const BINS = SIZE / 2 + 1
const WINDOW = Float32Array.from({ length: SIZE }, (_, i) => Math.sin((Math.PI * i) / SIZE))

function fft(re: Float32Array, im: Float32Array, inverse: boolean) {
  for (let i = 1, j = 0; i < SIZE; i++) {
    let bit = SIZE >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j |= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= SIZE; len <<= 1) {
    const angle = ((inverse ? 2 : -2) * Math.PI) / len
    const stepR = Math.cos(angle)
    const stepI = Math.sin(angle)
    for (let i = 0; i < SIZE; i += len) {
      let wr = 1
      let wi = 0
      for (let k = i; k < i + len / 2; k++) {
        const m = k + len / 2
        const tr = re[m] * wr - im[m] * wi
        const ti = re[m] * wi + im[m] * wr
        re[m] = re[k] - tr
        im[m] = im[k] - ti
        re[k] += tr
        im[k] += ti
        ;[wr, wi] = [wr * stepR - wi * stepI, wr * stepI + wi * stepR]
      }
    }
  }
}

// La estática vive en los agudos: abajo de LOW no se toca nada, y entra poco a poco hasta HIGH.
const LOW = 1000
const HIGH = 2500
/** más fuerte que esto (media cuadrática, -45 dBFS) es música: nunca se aprende como ruido */
const QUIET = 10 ** (-45 / 10)
const SILENT = 1e-10 // silencio digital: no dice nada del surco

/**
 * Reductor de estática con huella de ruido del surco, como se hace al restaurar vinilo:
 * reducción moderada (6 a 12 dB), solo en agudos, con ganancia de Wiener suavizada (Ephraim-Malah).
 * Sin huella no hace nada. Misma ganancia en ambos canales para no mover la imagen estéreo.
 */
class Denoiser {
  private input = [new Float32Array(SIZE), new Float32Array(SIZE)]
  private output = [new Float32Array(SIZE), new Float32Array(SIZE)]
  private ready = [new Float32Array(HOP), new Float32Array(HOP)]
  private re = [new Float32Array(SIZE), new Float32Array(SIZE)]
  private im = [new Float32Array(SIZE), new Float32Array(SIZE)]
  private gain = new Float32Array(BINS).fill(1)
  private clean = new Float32Array(BINS)
  private noise?: Float32Array
  private fill = 0

  /** @param profile huella del ruido; sin ella se aprende de los momentos callados */
  constructor(
    private strength: number,
    private rate: number,
    private profile?: Float32Array,
  ) {
    this.noise = profile
  }

  run(left: Float32Array, right: Float32Array) {
    const channels = [left, right]
    for (let i = 0; i < left.length; i++) {
      for (let c = 0; c < 2; c++) {
        this.input[c][SIZE - HOP + this.fill] = channels[c][i]
        channels[c][i] = this.ready[c][this.fill]
      }
      if (++this.fill === HOP) {
        this.frame()
        this.fill = 0
      }
    }
  }

  private learn(power: Float32Array) {
    const sum = (x: Float32Array) => x.reduce((a, b) => a + b, 0)
    const ratio = this.noise ? sum(power) / sum(this.noise) : 0
    // primera huella, o apareció un silencio mucho más limpio
    if (!this.noise || ratio < 0.25) this.noise = power.slice()
    else if (ratio < 4) for (let k = 0; k < BINS; k++) this.noise[k] += 0.1 * (power[k] - this.noise[k])
  }

  private weigh(power: Float32Array, noise: Float32Array) {
    const reduction = this.strength <= 0.3 ? 6 : this.strength <= 0.5 ? 9 : 12
    const floor = 10 ** (-reduction / 20)
    const raw = new Float32Array(BINS)
    for (let k = 0; k < BINS; k++) {
      const n = 1.5 * noise[k] + 1e-12
      // relación señal/ruido estimada con memoria: evita el sonido "acuoso"
      const snr = 0.95 * (this.clean[k] / n) + 0.05 * Math.max(power[k] / n - 1, 0)
      raw[k] = Math.max(floor, snr / (1 + snr))
      this.clean[k] = raw[k] ** 2 * power[k]
    }
    for (let k = 0; k < BINS; k++) {
      // suaviza entre 3 bandas vecinas
      const smooth = (raw[Math.max(0, k - 1)] + raw[k] + raw[Math.min(BINS - 1, k + 1)]) / 3
      const freq = (k * this.rate) / SIZE
      const amount = Math.max(0, Math.min(1, (freq - LOW) / (HIGH - LOW)))
      this.gain[k] = 1 - amount * (1 - smooth)
    }
  }

  private frame() {
    let level = 0
    for (let c = 0; c < 2; c++) {
      for (let i = 0; i < SIZE; i++) {
        level += this.input[c][i] ** 2 / (2 * SIZE)
        this.re[c][i] = this.input[c][i] * WINDOW[i]
      }
      this.im[c].fill(0)
      fft(this.re[c], this.im[c], false)
      this.input[c].copyWithin(0, HOP)
    }
    const power = new Float32Array(BINS)
    for (let k = 0; k < BINS; k++) {
      for (let c = 0; c < 2; c++) power[k] += (this.re[c][k] ** 2 + this.im[c][k] ** 2) / 2
    }
    if (!this.profile && level > SILENT && level < QUIET) this.learn(power)
    if (this.noise) this.weigh(power, this.noise)

    for (let c = 0; c < 2; c++) {
      const re = this.re[c]
      const im = this.im[c]
      for (let k = 0; k < BINS; k++) {
        re[k] *= this.gain[k]
        im[k] *= this.gain[k]
        if (k > 0 && k < SIZE / 2) {
          re[SIZE - k] *= this.gain[k]
          im[SIZE - k] *= this.gain[k]
        }
      }
      fft(re, im, true)
      const out = this.output[c]
      // ventana² con 75 % de traslape suma 2
      for (let i = 0; i < SIZE; i++) out[i] += (re[i] / SIZE) * WINDOW[i] * 0.5
      this.ready[c].set(out.subarray(0, HOP))
      out.copyWithin(0, HOP)
      out.fill(0, SIZE - HOP)
    }
  }
}

export class Restorer {
  private filters: Biquad[][]
  private declickers?: Declicker[]
  private denoiser?: Denoiser
  /** muestras de retraso entre entrada y salida */
  readonly latency: number

  constructor(rate: number, settings: Restore, noiseProfile?: Float32Array) {
    this.filters = [0, 1].map(() => [
      // dos etapas = Butterworth de 4º orden a 20 Hz
      ...(settings.rumble ? [0.541, 1.307].map((q) => new Biquad('highpass', 20, q, rate)) : []),
      ...(settings.hum ? [60, 120, 180].map((f) => new Biquad('notch', f, 25, rate)) : []),
    ])
    if (settings.declick) this.declickers = [new Declicker(), new Declicker()]
    if (settings.denoise > 0) this.denoiser = new Denoiser(settings.denoise, rate, noiseProfile)
    this.latency = (settings.declick ? LOOK : 0) + (settings.denoise > 0 ? SIZE : 0)
  }

  /** Procesa en el mismo arreglo. */
  run(left: Float32Array, right: Float32Array) {
    const channels = [left, right]
    channels.forEach((data, c) => {
      this.declickers?.[c].run(data)
      for (const filter of this.filters[c]) filter.run(data)
    })
    this.denoiser?.run(left, right)
  }
}

/** La huella del surco vacío (antes de la música y entre rolas). undefined si la toma no tiene. */
function noiseProfile(pcm: Int32Array): Float32Array | undefined {
  const frames: { at: number; level: number }[] = []
  for (let at = 0; (at + SIZE) * 2 <= pcm.length; at += HOP) {
    let level = 0
    for (let i = at * 2; i < (at + SIZE) * 2; i++) level += (pcm[i] / 8388608) ** 2 / (2 * SIZE)
    if (level > SILENT && level < QUIET) frames.push({ at, level })
  }
  if (!frames.length) return undefined
  frames.sort((a, b) => a.level - b.level)
  const quiet = frames.slice(0, Math.max(4, Math.floor(frames.length * 0.3)))
  const profile = new Float32Array(BINS)
  const re = new Float32Array(SIZE)
  const im = new Float32Array(SIZE)
  for (const { at } of quiet) {
    for (let c = 0; c < 2; c++) {
      for (let i = 0; i < SIZE; i++) re[i] = (pcm[(at + i) * 2 + c] / 8388608) * WINDOW[i]
      im.fill(0)
      fft(re, im, false)
      for (let k = 0; k < BINS; k++) profile[k] += (re[k] ** 2 + im[k] ** 2) / 2 / quiet.length
    }
  }
  return profile
}

/** Limpia una toma completa (24 bits intercalados), ya compensado el retraso. */
export function restore(pcm: Int32Array, rate: number, settings: Restore): Int32Array {
  if (!isActive(settings)) return pcm
  const restorer = new Restorer(rate, settings, settings.denoise > 0 ? noiseProfile(pcm) : undefined)
  const frames = pcm.length / 2
  const out = new Int32Array(pcm.length)
  const STEP = 4096
  const left = new Float32Array(STEP)
  const right = new Float32Array(STEP)
  for (let at = 0; at < frames + restorer.latency; at += STEP) {
    for (let i = 0; i < STEP; i++) {
      left[i] = at + i < frames ? pcm[(at + i) * 2] / 8388608 : 0
      right[i] = at + i < frames ? pcm[(at + i) * 2 + 1] / 8388608 : 0
    }
    restorer.run(left, right)
    for (let i = 0; i < STEP; i++) {
      const to = at + i - restorer.latency
      if (to < 0 || to >= frames) continue
      out[to * 2] = Math.max(-8388608, Math.min(8388607, Math.round(left[i] * 8388608)))
      out[to * 2 + 1] = Math.max(-8388608, Math.min(8388607, Math.round(right[i] * 8388608)))
    }
  }
  return out
}
