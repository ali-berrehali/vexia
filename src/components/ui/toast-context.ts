import { createContext } from 'react'

export interface ToastContextValue {
  pushToast: (message: string, tone?: ToastTone) => void
}

export type ToastTone = 'success' | 'info' | 'error'

/**
 * Toast context, kept in its own file so Toast.tsx only exports the
 * provider component (the linter's only-export-components rule wants
 * contexts in a separate file).
 */
export const ToastContext = createContext<ToastContextValue | null>(null)
