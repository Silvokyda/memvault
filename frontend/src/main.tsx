import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Component, lazy, Suspense, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import '@fontsource-variable/inter/wght.css'
import './index.css'
import { Button } from './components/ui/button'
import { Empty, Loading } from './components/common'
import { Shell } from './components/shell'
import { ApiError } from './lib/api'
import { useAppearance } from './lib/appearance'
import { SessionGate } from './lib/session'

const Overview = lazy(() => import('./pages/overview'))
const Memories = lazy(() => import('./pages/memories'))
const Projects = lazy(() => import('./pages/projects'))
const Checkpoints = lazy(() => import('./pages/checkpoints'))
const Connections = lazy(() => import('./pages/connections'))
const Playground = lazy(() => import('./pages/playground'))
const Transfer = lazy(() => import('./pages/transfer'))
const Health = lazy(() => import('./pages/health'))
const Settings = lazy(() => import('./pages/settings'))
const Docs = lazy(() => import('./docs'))

const queryClient = new QueryClient({
  defaultOptions: { queries: {
    staleTime: 15_000,
    retry: (count, error) => count < 1 && (!(error instanceof ApiError) || error.status >= 500),
  } },
})

class RouteErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() { return { failed: true } }

  render() {
    if (!this.state.failed) return this.props.children
    return <Empty title="Unable to load this page" action={<Button onClick={() => window.location.reload()}>Reload MemVault</Button>}>
      Reloading fetches the latest application files and starts a new session.
    </Empty>
  }
}

function App() {
  const appearance = useAppearance()
  return <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <Routes>
        {/* Documentation is public: it describes the software, never instance data. */}
        <Route path="/docs/*" element={<RouteErrorBoundary><Suspense fallback={<Loading />}><Docs {...appearance} /></Suspense></RouteErrorBoundary>} />
        <Route path="*" element={
          <SessionGate>
            <Shell>
              <RouteErrorBoundary><Suspense fallback={<Loading />}>
                <Routes>
                  <Route path="/" element={<Overview />} />
                  <Route path="/memories" element={<Memories />} />
                  <Route path="/projects" element={<Projects />} />
                  <Route path="/checkpoints" element={<Checkpoints />} />
                  <Route path="/connections" element={<Connections />} />
                  <Route path="/playground" element={<Playground />} />
                  <Route path="/transfer" element={<Transfer />} />
                  <Route path="/health-status" element={<Health />} />
                  <Route path="/settings" element={<Settings {...appearance} />} />
                  <Route path="*" element={<Empty title="Page not found" action={<Button asChild><Link to="/">Back to overview</Link></Button>} />} />
                </Routes>
              </Suspense></RouteErrorBoundary>
            </Shell>
          </SessionGate>
        } />
      </Routes>
    </BrowserRouter>
  </QueryClientProvider>
}

createRoot(document.getElementById('root')!).render(<App />)
