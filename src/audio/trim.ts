/** Recorte no destructivo: se guarda dónde empieza y termina; la toma queda entera. */
export interface Trim {
  /** segundos */
  start: number
  end: number
}

export function trimPcm(pcm: Int32Array, rate: number, trim?: Trim) {
  if (!trim) return pcm
  const at = (s: number) => Math.max(0, Math.min(pcm.length / 2, Math.round(s * rate))) * 2
  return pcm.subarray(at(trim.start), at(trim.end))
}

/** Volumen máximo (0..1) por tramo, para dibujar la onda. */
export function peaks(pcm: Int32Array, buckets: number) {
  const out = new Float32Array(buckets)
  const size = pcm.length / buckets
  for (let b = 0; b < buckets; b++) {
    for (let i = Math.floor(b * size); i < Math.floor((b + 1) * size); i++) {
      out[b] = Math.max(out[b], Math.abs(pcm[i]) / 8388608)
    }
  }
  return out
}

/** Quita el silencio de las orillas dejando un respiro. undefined si no hay nada que quitar. */
export function autoTrim(pcm: Int32Array, rate: number, thresholdDb: number): Trim | undefined {
  const window = Math.round(rate / 20) // 50 ms
  const limit = 10 ** (thresholdDb / 10)
  const frames = pcm.length / 2
  let first = -1
  let last = -1
  for (let at = 0; at < frames; at += window) {
    const end = Math.min(frames, at + window)
    let sum = 0
    for (let i = at * 2; i < end * 2; i++) sum += (pcm[i] / 8388608) ** 2
    if (sum / ((end - at) * 2) > limit) {
      if (first < 0) first = at
      last = end
    }
  }
  if (first < 0) return undefined
  const start = Math.max(0, first / rate - 0.3)
  const end = Math.min(frames / rate, last / rate + 1)
  return start > 0 || end < frames / rate ? { start, end } : undefined
}

const MIN = 0.5
const STEP = 0.05

/**
 * Propone dónde cortar un lado completo en `count` rolas: los silencios que mejor cuadran con las
 * duraciones conocidas. Devuelve count + 1 tiempos: inicio, cortes y final.
 */
export function suggestCuts(pcm: Int32Array, rate: number, count: number, thresholdDb: number, durations?: number[]) {
  const total = pcm.length / 2 / rate
  const outer = autoTrim(pcm, rate, thresholdDb) ?? { start: 0, end: total }
  const limit = 10 ** (thresholdDb / 10)
  const window = Math.round(rate * STEP)
  const gaps: { mid: number; length: number }[] = []
  let from = -1
  for (let at = 0; at < pcm.length / 2; at += window) {
    const end = Math.min(pcm.length / 2, at + window)
    let sum = 0
    for (let i = at * 2; i < end * 2; i++) sum += (pcm[i] / 8388608) ** 2
    const quiet = sum / ((end - at) * 2) <= limit
    if (quiet && from < 0) from = at / rate
    if (!quiet && from >= 0) {
      const length = at / rate - from
      if (length >= 0.4 && from > outer.start + 0.5) gaps.push({ mid: from + length / 2, length })
      from = -1
    }
  }

  const span = outer.end - outer.start
  const known = durations?.length === count && durations.every((d) => d > 0)
  const sum = known ? durations!.reduce((a, b) => a + b, 0) : count
  let elapsed = 0
  const expected = Array.from({ length: count - 1 }, (_, i) => {
    elapsed += known ? durations![i] : 1
    return outer.start + (elapsed / sum) * span
  })

  let cuts: number[]
  if (!known && gaps.length >= count - 1) {
    // sin duraciones: los silencios más largos
    cuts = [...gaps].sort((a, b) => b.length - a.length).slice(0, count - 1).map((g) => g.mid).sort((a, b) => a - b)
  } else {
    const reach = Math.max(10, (span / count) * 0.25)
    let previous = outer.start
    cuts = expected.map((target) => {
      const score = (g: { mid: number; length: number }) => Math.min(g.length, 4) - (3 * Math.abs(g.mid - target)) / reach
      const near = gaps.filter((g) => g.mid > previous + MIN && Math.abs(g.mid - target) <= reach)
      previous = near.length ? near.reduce((a, b) => (score(b) > score(a) ? b : a)).mid : Math.max(target, previous + MIN)
      return previous
    })
  }
  return [outer.start, ...cuts, outer.end]
}
