import { useContext } from 'react'
import { ToastContext } from './toast-context'
import type { ToastContextValue } from './toast-context'

/**
 * useToast — read the toast context. Kept in its own file so
 * Toast.tsx only exports the provider component (the linter's
 * only-export-components rule wants hooks and contexts in separate
 * files).
 */
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used inside a ToastProvider')
  return context
}
