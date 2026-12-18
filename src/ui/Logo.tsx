/** Vinilo con la aguja entrando. El favicon (public/logo.svg) es el mismo dibujo. */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
  <circle cx="14" cy="18" r="13" fill="#121116" stroke="#f6f1e9" strokeOpacity="0.35" strokeWidth="1" />
  <circle cx="14" cy="18" r="8.8" fill="none" stroke="#f6f1e9" strokeOpacity="0.18" strokeWidth="0.8" />
  <circle cx="14" cy="18" r="4.6" fill="var(--accent)" />
  <circle cx="14" cy="18" r="1.1" fill="#121116" />
  <path d="M28 4.5V13L21.5 19.5" fill="none" stroke="#f6f1e9" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  <path d="M22.3 18.7L20.3 20.7" stroke="#f6f1e9" strokeWidth="3.2" strokeLinecap="round" />
  <circle cx="28" cy="4.5" r="2.4" fill="#f6f1e9" />
    </svg>
  )
}
