import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import ErrorBoundary from './components/ErrorBoundary'
import Wordmark from './components/Wordmark'
import { ToastProvider } from './components/ui/Toast'
import AgentPage from './pages/AgentPage'
import AnalyticsPage from './pages/AnalyticsPage'
import ConversationsPage from './pages/ConversationsPage'
import PlaybooksPage from './pages/PlaybooksPage'
import SettingsPage from './pages/SettingsPage'

const NAV = [
  { to: '/', label: 'Agent workspace', end: true },
  { to: '/conversations', label: 'Conversations' },
  { to: '/playbooks', label: 'Playbooks' },
  { to: '/analytics', label: 'Analytics' },
  { to: '/settings', label: 'Settings' },
]

/**
 * App shell: skip link, sidebar with the text wordmark, routed main.
 * The wordmark is real text in Press Start 2P — gold pixel letters
 * on a dark field — never an image. ToastProvider wraps the app so any page can show
 * feedback toasts (playbook saved, dry-run finished, …).
 */
export default function App() {
  // Keyed by route: moving to another page clears an error the boundary caught.
  const location = useLocation()
  return (
    <ToastProvider>
      <div className="flex min-h-screen">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-violet focus:px-3 focus:py-2 focus:text-white"
        >
          Skip to main content
        </a>

        <aside className="w-60 shrink-0 border-r border-line bg-surface px-4 py-5">
          <div className="px-1 pb-5">
            <Wordmark name="VEXIA" size="md" />
            <p className="mt-2 text-xs text-text-faint">Vexia · scripted agent-workspace demo</p>
          </div>
          <nav aria-label="Primary">
            <ul className="space-y-1">
              {NAV.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `block rounded-md px-3 py-2 text-sm font-medium ${
                        isActive ? 'bg-violet/15 text-violet-700' : 'text-text-soft hover:bg-muted'
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </aside>

        <main id="main" className="min-w-0 flex-1 px-6 py-6">
          <ErrorBoundary key={location.pathname}>
          <Routes>
            <Route path="/" element={<AgentPage />} />
            <Route path="/conversations" element={<ConversationsPage />} />
            <Route path="/playbooks" element={<PlaybooksPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route
              path="*"
              element={
                <div>
                  <h1 className="text-2xl font-bold">Page not found</h1>
                  <p className="text-sm text-text-soft">This page does not exist in the demo workspace.</p>
                </div>
              }
            />
          </Routes>
          </ErrorBoundary>
        </main>
      </div>
    </ToastProvider>
  )
}
