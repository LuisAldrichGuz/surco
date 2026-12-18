import { useEffect, useRef } from 'react'

/** Onda en vivo de lo que está entrando. */
export function Wave({ peak, tick, recording }: { peak: number; tick: object; recording: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const history = useRef<{ peak: number; recording: boolean }[]>([])

  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const width = (el.width = el.clientWidth * devicePixelRatio)
    const height = (el.height = el.clientHeight * devicePixelRatio)
    const step = 4 * devicePixelRatio
    const list = history.current
    list.push({ peak, recording })
    list.splice(0, list.length - Math.ceil(width / step))
    const accent = getComputedStyle(el).getPropertyValue('--accent')
    list.forEach((bar, i) => {
      const h = Math.max(2, Math.sqrt(bar.peak) * height)
      ctx.fillStyle = bar.recording ? accent : '#6d6873'
      ctx.fillRect(width - (list.length - i) * step, (height - h) / 2, step * 0.6, h)
    })
  }, [tick]) // un cuadro por cada bloque de audio

  return <canvas ref={canvas} className="wave" aria-hidden="true" />
}
