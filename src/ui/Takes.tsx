import { Combine, Download, ListRestart, Scissors, Trash2 } from 'lucide-react'
import { clock, sideOf, type Side, type Track } from '../types'
import { IconButton } from './IconButton'

interface Props {
  sides: Side[]
  /** todas, también las quitadas del álbum: una grabación puede incluirlas */
  tracks: Track[]
  picked: number
  /** cuántas de las marcadas ya tienen audio */
  joinable: number
  onJoin(): void
  disabled: boolean
  onCut(side: Side): void
  onUsePicked(side: Side): void
  onDownload(side: Side, name: string): void
  onDelete(side: Side, name: string): void
}

/** Las grabaciones de corrido, enteras: de aquí se vuelve a cortar cuantas veces haga falta. */
export function Takes({ sides, tracks, picked, joinable, onJoin, disabled, onCut, onUsePicked, onDownload, onDelete }: Props) {
  if (!sides.length && joinable < 2) return null
  return (
    <div className="takes">
      <h3>
        Grabaciones de corrido
        {joinable > 1 && <IconButton icon={Combine} tip={`Unir las ${joinable} marcadas en una grabación para mover sus cortes`} disabled={disabled} onClick={onJoin} />}
      </h3>
      {sides.map((side, i) => {
        const inside = side.trackIds.flatMap((id) => tracks.find((t) => t.id === id) ?? [])
        const letters = [...new Set(inside.map((t) => sideOf(t.position)).filter(Boolean))]
        const name = `Grabación ${i + 1}${letters.length ? ` · lado ${letters.join(' y ')}` : ''}`
        const seconds = side.seconds ?? side.bounds?.at(-1)
        return (
          <div className="take" key={side.id}>
            <div className="take-text">
              <strong>
                {name}
                {seconds ? <span className="len"> {clock(seconds)}</span> : null}
              </strong>
              <small>
                {side.bounds ? '' : 'Sin cortar · '}
                {inside.map((t) => t.title || t.position).join(', ')}
              </small>
            </div>
            <IconButton icon={Scissors} on={!side.bounds} tip="Escuchar entera y cortar de nuevo" disabled={disabled} onClick={() => onCut(side)} />
            <IconButton icon={ListRestart} tip="Cortarla en las rolas que tengas marcadas" disabled={disabled || !picked} onClick={() => onUsePicked(side)} />
            <IconButton icon={Download} tip="Descargar entera (WAV)" onClick={() => onDownload(side, name)} />
            <IconButton icon={Trash2} end tip="Borrar esta grabación" disabled={disabled} onClick={() => onDelete(side, name)} />
          </div>
        )
      })}
    </div>
  )
}
