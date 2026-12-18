import { AudioLines, RotateCcw, Sparkles, Waves, Zap } from 'lucide-react'
import { RECOMMENDED, type Restore } from '../audio/restore'
import { IconButton } from './IconButton'

const LEVELS = [0, 0.3, 0.5, 0.75]
const NAMES = ['apagada', 'suave (6 dB)', 'media (9 dB)', 'fuerte (12 dB)']

export function Cleanup({ value, onChange }: { value: Restore; onChange(r: Restore): void }) {
  const set = (patch: Partial<Restore>) => onChange({ ...value, ...patch })
  const recommended = (Object.keys(RECOMMENDED) as (keyof Restore)[]).every((k) => value[k] === RECOMMENDED[k])
  const level = LEVELS.filter((l) => l < value.denoise).length
  const state = (on: boolean) => (on ? 'activado' : 'apagado')

  return (
    <div className="group" role="group" aria-label="Limpieza de audio (no modifica tu grabación original)">
      <IconButton icon={Waves} on={value.rumble} tip={`Anti-retumbe del motor: ${state(value.rumble)}`} onClick={() => set({ rumble: !value.rumble })} />
      <IconButton icon={Sparkles} on={value.declick} tip={`Quitar clics y pops: ${state(value.declick)}`} onClick={() => set({ declick: !value.declick })} />
      <IconButton icon={Zap} on={value.hum} tip={`Anti-zumbido 60 Hz: ${state(value.hum)}`} onClick={() => set({ hum: !value.hum })} />
      <IconButton
        icon={AudioLines}
        on={value.denoise > 0}
        badge={level ? String(level) : undefined}
        tip={level ? `Anti-estática ${NAMES[level]}: aprende del surco vacío y solo toca agudos` : 'Anti-estática apagada (clic para cambiar)'}
        onClick={() => set({ denoise: LEVELS[(level + 1) % LEVELS.length] })}
      />
      <IconButton icon={RotateCcw} disabled={recommended} tip={recommended ? 'Limpieza recomendada' : 'Volver a lo recomendado'} onClick={() => onChange(RECOMMENDED)} />
    </div>
  )
}
