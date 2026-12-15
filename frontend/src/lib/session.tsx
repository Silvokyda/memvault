import { ArrowRight, Eye, EyeOff, KeyRound } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { useQueryClient } from '@tanstack/react-query'
import { Brand, Failure, Field, Loading } from '@/components/common'
import { Button } from '@/components/ui/button'
import { ApiError, request, type Api, type Instance, type RequestOptions } from './api'

interface Session {
  api: Api
  instance: Instance
  token: string
  logout: () => void
}

const SessionContext = createContext<Session | null>(null)

export function useSession() {
  const session = useContext(SessionContext)
  if (!session) throw new Error('Session provider unavailable')
  return session
}

export function SessionGate({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const [session, setSession] = useState<{ token: string; instance: Instance } | null>(null)
  const [checking, setChecking] = useState(true)
  const [bootError, setBootError] = useState<unknown>(null)
  const [expired, setExpired] = useState(false)
  const version = useRef(0)
  const logout = useCallback((wasExpired = false) => {
    version.current++
    client.clear()
    setExpired(wasExpired)
    setSession(null)
  }, [client])

  const probe = useCallback(async (signal?: AbortSignal) => {
    setChecking(true)
    setBootError(null)
    const activeVersion = version.current
    try {
      const instance = await request<Instance>('/api/system', '', { signal })
      if (version.current === activeVersion) setSession({ token: '', instance })
    } catch (error) {
      if (!signal?.aborted && !(error instanceof ApiError && error.status === 401)) setBootError(error)
    } finally {
      if (!signal?.aborted) setChecking(false)
    }
  }, [])

  useEffect(() => {
    const abort = new AbortController()
    void probe(abort.signal)
    return () => abort.abort()
  }, [probe])

  const api: Api = useCallback(async <T,>(path: string, init?: RequestOptions): Promise<T> => {
    const activeVersion = version.current
    try {
      return await request<T>(path, session?.token ?? '', init)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && version.current === activeVersion) logout(true)
      throw error
    }
  }, [session?.token, logout])

  if (checking) return <div className="center-screen"><Loading label="Checking instance…" /></div>
  if (!session) return <Login expired={expired} bootError={bootError} retry={() => void probe()}
    onLogin={async (token) => {
      const instance = await request<Instance>('/api/system', token)
      version.current++
      client.clear()
      setSession({ token: instance.authentication_required ? token : '', instance })
      setExpired(false)
    }} />

  return <SessionContext.Provider value={{ ...session, api, logout }}>{children}</SessionContext.Provider>
}

function Login({ onLogin, retry, expired, bootError }: {
  onLogin: (token: string) => Promise<void>; retry: () => void; expired: boolean; bootError: unknown
}) {
  const [show, setShow] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ defaultValues: { token: '' } })
  return <main className="login">
    <div className="login-top"><Brand /><a href="/docs">API documentation</a></div>
    <div className="login-body">
      <div className="login-form">
        <div className="login-mark"><KeyRound size={23} /></div>
        <h1>Sign in to MemVault</h1>
        <p>Use the API token configured for this instance.</p>
        {expired && <p role="status" className="notice">Your session ended. Enter the current instance token to continue.</p>}
        {bootError != null && <Failure error={bootError} retry={retry} />}
        <form className="form-stack" onSubmit={handleSubmit(async ({ token }) => {
          setError(null)
          try { await onLogin(token.trim()) }
          catch (cause) {
            setError(cause instanceof ApiError && cause.status === 401
              ? new Error('The instance rejected this API token.') : cause)
          }
        })}>
          <Field label="Instance API token" error={errors.token?.message}>
            {(id, hint) => <div className="input-action">
              <input {...register('token', { validate: (value) => {
                const token = value.trim()
                if (!token) return 'Enter the instance API token'
                if (token.length > 4096) return 'The token is too long'
                return /^[\x21-\xff]+$/.test(token) || 'The token contains unsupported characters'
              } })} id={id} type={show ? 'text' : 'password'}
                autoComplete="off" autoCapitalize="none" spellCheck={false}
                aria-describedby={hint} aria-invalid={Boolean(errors.token)} placeholder="Enter your API token" />
              <Button size="icon" variant="ghost" aria-label={show ? 'Hide token' : 'Show token'} onClick={() => setShow(!show)}>
                {show ? <EyeOff /> : <Eye />}
              </Button>
            </div>}
          </Field>
          {error != null && <Failure error={error} />}
          <Button type="submit" variant="primary" disabled={isSubmitting}>{isSubmitting ? 'Signing in…' : 'Sign in'}<ArrowRight /></Button>
        </form>
        <p className="login-note">Your session lasts until you reload or close this tab.</p>
      </div>
    </div>
    <footer className="login-footer"><span>Self-hosted memory infrastructure</span><a href="https://github.com/Silvokyda/memvault">GitHub</a></footer>
  </main>
}
