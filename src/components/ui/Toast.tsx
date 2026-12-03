import { useCallback, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ToastContext } from './toast-context'
import type { ToastTone } from './toast-context'

export interface ToastItem {
  id: number
  message: string
  tone: ToastTone
}

const TONE_CLASSES: Record<ToastTone, string> = {
  success: 'bg-emerald/20 text-ink border-emerald',
  info: 'bg-violet/15 text-ink border-violet',
  error: 'bg-rose/20 text-ink border-rose',
}

/**
 * Toast provider — one live region (role="status", aria-live="polite")
 * announces feedback toasts to assistive technology. Toasts dismiss
 * automatically after 4 seconds and can be dismissed with a button.
 * Call `useToast().pushToast(message, tone)` from any child component.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const nextId = useRef(1)

  const pushToast = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = nextId.current
    nextId.current += 1
    setToasts((previous) => [...previous, { id, message, tone }])
    window.setTimeout(() => {
      setToasts((previous) => previous.filter((toast) => toast.id !== id))
    }, 4000)
  }, [])

  const dismiss = useCallback((id: number) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id))
  }, [])

  const value = useMemo(() => ({ pushToast }), [pushToast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" role="status" className="fixed right-4 bottom-4 z-50 flex w-80 flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`flex items-start justify-between gap-2 rounded-md border bg-surface px-3 py-2 text-sm font-medium shadow-md ${TONE_CLASSES[toast.tone]}`}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss notification"
              className="shrink-0 rounded px-1 font-semibold"
            >
              Dismiss
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
