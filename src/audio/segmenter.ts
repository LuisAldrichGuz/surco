/** Decide dónde empieza y termina cada rola a partir del volumen. Sin APIs del navegador: se puede probar. */
export interface SegmenterOptions {
  /** por debajo de esto se considera silencio (dBFS) */
  thresholdDb: number
  /** esperar a que suene algo antes de grabar */
  waitForSound: boolean
  /** cortar solo al encontrar silencio entre rolas */
  autoSplit: boolean
  silenceSeconds: number
  /** duración esperada de la rola, si se conoce */
  expectedSeconds?: number
}

export interface Block {
  /** PCM 24 bits (en Int32) estéreo intercalado */
  pcm: Int32Array
  db: number
  seconds: number
}

const PRE_ROLL = 0.5 // se conserva antes del primer sonido
const ATTACK = 0.25 // sonido sostenido para arrancar (ignora clics y el golpe de la aguja)
const TAIL = 1 // silencio que se deja al final

export class Segmenter {
  state: 'waiting' | 'recording'
  private blocks: Block[] = []
  private loud = 0
  private quiet = 0
  seconds = 0

  constructor(private opts: SegmenterOptions) {
    this.state = opts.waitForSound ? 'waiting' : 'recording'
  }

  /** Devuelve la rola terminada cuando el corte automático la cierra. */
  push(block: Block): Block[] | null {
    const isLoud = block.db > this.opts.thresholdDb
    this.blocks.push(block)
    this.seconds += block.seconds

    if (this.state === 'waiting') {
      this.loud = isLoud ? this.loud + block.seconds : 0
      if (this.loud >= ATTACK) {
        this.state = 'recording'
      } else {
        while (this.seconds - this.blocks[0].seconds >= PRE_ROLL + this.loud) {
          this.seconds -= this.blocks.shift()!.seconds
        }
      }
      return null
    }

    this.quiet = isLoud ? 0 : this.quiet + block.seconds
    if (!this.opts.autoSplit || this.quiet < this.opts.silenceSeconds) return null
    // Un pasaje callado a media canción no es el final: exige buena parte de la duración esperada.
    const min = this.opts.expectedSeconds ? this.opts.expectedSeconds * 0.75 : 30
    if (this.seconds - this.quiet < min) return null
    return this.finish()
  }

  /** Cierra lo que haya. null si nunca sonó nada. */
  finish(): Block[] | null {
    if (this.state === 'waiting' || this.blocks.length === 0) return null
    const blocks = this.blocks
    let tail = this.quiet
    while (blocks.length > 1 && tail - blocks[blocks.length - 1].seconds >= TAIL) {
      tail -= blocks.pop()!.seconds
    }
    this.blocks = []
    this.seconds = this.loud = this.quiet = 0
    this.state = 'waiting'
    return blocks
  }
}
