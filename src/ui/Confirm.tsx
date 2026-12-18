import { useEffect, useRef } from 'react'

export interface Question {
  title: string
  text: string
  /** etiqueta del botón que sí lo hace */
  action: string
  run(): void
}

/** Modal de confirmación: nada que borre audio pasa sin esto. */
export function Confirm({ question, onClose }: { question?: Question; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (question) dialog.current?.showModal()
  }, [question])
  if (!question) return null
  return (
    <dialog ref={dialog} className="confirm glass" onClose={onClose}>
      <h2>{question.title}</h2>
      <p>{question.text}</p>
      <div>
        <button autoFocus className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button
          className="destroy"
          onClick={() => {
            question.run()
            onClose()
          }}
        >
          {question.action}
        </button>
      </div>
    </dialog>
  )
}
