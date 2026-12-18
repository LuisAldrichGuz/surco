import { Disc3, Gauge, Headphones, Usb, Volume2 } from 'lucide-react'
import type { Restore } from '../audio/restore'
import { clock } from '../types'
import type { useRecorder } from '../useRecorder'
import { Cleanup } from './Cleanup'
import { IconButton } from './IconButton'
import { Wave } from './Wave'

export interface Options {
  waitForSound: boolean
  thresholdDb: number
}

interface Props {
  recorder: ReturnType<typeof useRecorder>
  /** lo que se está grabando cuando es un lado */
  recordingLabel: string
  /** qué falta o qué está marcado, antes de grabar */
  hint: string
  /** reproductor o selector: reemplaza a los controles de grabación */
  panel?: React.ReactNode
  options: Options
  onOptions(o: Options): void
  onToggle(): void
  restore: Restore
  onRestore(r: Restore): void
}

const SEGMENTS = 36

function Meter({ name, peak }: { name: string; peak: number }) {
  const db = 20 * Math.log10(peak || 1e-6)
  const lit = Math.round(Math.max(0, Math.min(1, (db + 54) / 54)) * SEGMENTS)
  return (
    <div className="meter">
      <b>{name}</b>
      {Array.from({ length: SEGMENTS }, (_, i) => (
        <i key={i} className={`${i < lit ? 'on' : ''} ${i >= SEGMENTS - 3 ? 'hot' : ''}`} />
      ))}
    </div>
  )
}

export function Deck({ recorder, hint, recordingLabel, panel, options, onOptions, onToggle, restore, onRestore }: Props) {
  const { devices, input, status, levels, monitor, setMonitor, outputs, output, setOutput, connect, error } = recorder
  const recording = status.phase !== 'idle'
  const set = (patch: Partial<Options>) => onOptions({ ...options, ...patch })

  if (panel) {
    return (
      <footer className="deck glass open">
        {error && <p className="error">{error}</p>}
        {panel}
      </footer>
    )
  }

  return (
    <footer className={`deck glass ${status.phase}`}>
      {error && <p className="error">{error}</p>}
      {!input ? (
        <div className="idle-row">
          <button className="primary connect" onClick={() => connect()}>
            <Usb size={18} /> Conectar tornamesa
          </button>
          <Cleanup value={restore} onChange={onRestore} />
        </div>
      ) : (
        <>
          <button className="rec" onClick={onToggle} aria-label={recording ? 'Detener' : 'Grabar'}>
            <span />
          </button>

          <div className="readout">
            <div className="time">
              {clock(status.seconds)}
            </div>
            <div className="now">
              {status.phase === 'waiting' && 'Baja la aguja, espero el sonido…'}
              {status.phase === 'recording' && `● Grabando ${recordingLabel}`}
              {status.phase === 'idle' && hint}
            </div>
          </div>

          <div className="meters">
            <Wave peak={Math.max(levels.l, levels.r)} tick={levels} recording={status.phase === 'recording'} />
            <Meter name="L" peak={levels.l} />
            <Meter name="R" peak={levels.r} />
            <div className="signal">
              {(input.sampleRate / 1000).toLocaleString('es')} kHz · {input.channels === 1 ? 'MONO' : 'estéreo'}
              {levels.clipped && <span className="error"> · ¡SATURÓ!</span>}
              {input.channels === 1 && <span className="error"> · revisa la entrada</span>}
            </div>
          </div>

          <div className="settings">
            <div className="group">
              <IconButton icon={Disc3} on={options.waitForSound} disabled={recording} tip="Esperar a la aguja" onClick={() => set({ waitForSound: !options.waitForSound })} />
              <IconButton icon={Headphones} on={monitor} tip="Escuchar en vivo (mejor con audífonos)" onClick={() => setMonitor(!monitor)} />
            </div>
            <Cleanup value={restore} onChange={onRestore} />
            <label className="group threshold tip" data-tip={`Silencio: ${options.thresholdDb} dB. Súbelo si tu disco hace ruido`}>
              <Gauge size={16} />
              <input type="range" aria-label="Umbral de silencio" min={-65} max={-25} value={options.thresholdDb} disabled={recording} onChange={(e) => set({ thresholdDb: Number(e.target.value) })} />
            </label>
            <label className="group pick tip" data-tip="Entrada de audio">
              <Usb size={16} />
              <select value={input.deviceId} onChange={(e) => connect(e.target.value)} disabled={recording} aria-label="Entrada de audio">
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || 'Entrada de audio'}
                  </option>
                ))}
              </select>
            </label>
            {monitor && outputs.length > 0 && (
              <label className="group pick tip" data-tip="Salida para escuchar">
                <Volume2 size={16} />
                <select value={output} onChange={(e) => setOutput(e.target.value)} aria-label="Salida de audio">
                  {outputs.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </>
      )}
    </footer>
  )
}
