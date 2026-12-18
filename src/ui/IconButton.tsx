import type { LucideIcon } from 'lucide-react'

interface Props {
  icon: LucideIcon
  /** texto del tooltip */
  tip: string
  on?: boolean
  badge?: string
  disabled?: boolean
  /** el tooltip se alinea a la derecha, para botones pegados a la orilla */
  end?: boolean
  spin?: boolean
  onClick(): void
}

export function IconButton({ icon: Icon, tip, on, badge, disabled, end, spin, onClick }: Props) {
  return (
    <span className={`tip ${end ? 'end' : ''}`} data-tip={tip}>
      <button type="button" className={`icon ${on ? 'on' : ''}`} aria-pressed={on} aria-label={tip} disabled={disabled} onClick={onClick}>
        <Icon size={17} className={spin ? 'spin' : undefined} />
        {badge && <b>{badge}</b>}
      </button>
    </span>
  )
}
