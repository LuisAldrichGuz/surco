import { useEffect, useState } from 'react'

export function useBlobUrl(blob?: Blob) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) return setUrl(undefined)
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return url
}

/** Color dominante de la portada, para teñir la interfaz. */
export function useAccent(cover?: Blob) {
  useEffect(() => {
    const root = document.documentElement
    let stale = false
    if (cover) {
      void createImageBitmap(cover, { resizeWidth: 24, resizeHeight: 24 }).then((bitmap) => {
        const ctx = new OffscreenCanvas(24, 24).getContext('2d')!
        ctx.drawImage(bitmap, 0, 0)
        const { data } = ctx.getImageData(0, 0, 24, 24)
        let [r, g, b, total] = [0, 0, 0, 0]
        for (let i = 0; i < data.length; i += 4) {
          // pesan más los colores vivos
          const spread = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2])
          const w = 1 + spread ** 2
          r += data[i] * w
          g += data[i + 1] * w
          b += data[i + 2] * w
          total += w
        }
        if (stale) return
        // aclarar si es muy oscuro, para que se lea sobre fondo negro
        const boost = Math.max(1, 190 / Math.max(r / total, g / total, b / total, 1))
        const c = [r, g, b].map((v) => Math.min(255, Math.round((v / total) * boost)))
        root.style.setProperty('--accent', `rgb(${c.join(' ')})`)
      }).catch(() => {})
    }
    return () => {
      stale = true
      root.style.removeProperty('--accent')
    }
  }, [cover])
}

/** Inclina un elemento 3D siguiendo el cursor. */
export const tilt = {
  onPointerMove(e: React.PointerEvent<HTMLElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--rx', `${((e.clientY - box.top) / box.height - 0.5) * -16}deg`)
    e.currentTarget.style.setProperty('--ry', `${((e.clientX - box.left) / box.width - 0.5) * 22}deg`)
  },
  onPointerLeave(e: React.PointerEvent<HTMLElement>) {
    e.currentTarget.style.removeProperty('--rx')
    e.currentTarget.style.removeProperty('--ry')
  },
}
