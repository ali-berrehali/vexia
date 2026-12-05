import { Component, type ErrorInfo, type ReactNode } from 'react'
import { clearCheckpoint } from '../agent/checkpoints'
import Button from './ui/Button'

interface ErrorBoundaryProps {
  children: ReactNode
  /** Runs after the saved conversation was cleared (default: reload the page). */
  onReset?: () => void
}

interface ErrorBoundaryState {
  error: Error | null
}

/**
 * Catches a render error anywhere in the pages, so one bad record (a
 * malformed remote reply, a corrupt saved conversation) shows a
 * recoverable message instead of a blank app. "Start over" clears the
 * saved conversation and reloads.
 */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Vexia: a page failed to render.', error, info.componentStack)
  }

  private resetWorkspace = () => {
    clearCheckpoint()
    if (this.props.onReset) {
      this.setState({ error: null })
      this.props.onReset()
    } else {
      window.location.reload()
    }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className="max-w-xl rounded-lg border border-line bg-surface p-5">
        <h1 className="text-xl font-bold">Something went wrong on this page</h1>
        <p className="mt-2 text-sm text-text-soft">
          The page hit data it could not display. Your other pages still work. Starting over clears the saved
          conversation in this browser and reloads the workspace.
        </p>
        <div className="mt-4">
          <Button onClick={this.resetWorkspace}>Start over</Button>
        </div>
      </div>
    )
  }
}
