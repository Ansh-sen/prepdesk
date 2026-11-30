import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
  apiFetch,
  apiJson,
  getAccessToken,
  getCsrfToken,
  refreshAccessToken,
  setAccessToken,
  setUnauthorizedHandler,
} from '../api/client.ts'
import type { AuthPayload, Language, User } from '../api/client.ts'
import { AuthContext } from './context.ts'
import type { AuthStatus } from './context.ts'

let bootstrapPromise: Promise<User | null> | null = null

async function bootstrapSession(): Promise<User | null> {
  if (bootstrapPromise) {
    return bootstrapPromise
  }

  bootstrapPromise = (async () => {
    let token = getAccessToken()
    if (!token && getCsrfToken()) {
      token = await refreshAccessToken()
    }
    if (!token) {
      return null
    }
    try {
      const response = await apiFetch('/api/v1/auth/me')
      if (!response.ok) {
        setAccessToken(null)
        return null
      }
      return (await response.json()) as User
    } catch {
      return null
    }
  })()

  try {
    return await bootstrapPromise
  } finally {
    bootstrapPromise = null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() =>
    getAccessToken() || getCsrfToken() ? 'loading' : 'unauthenticated',
  )
  const [user, setUserState] = useState<User | null>(null)
  const [language, setLanguage] = useState<Language>('hi')

  const clearSessionLocally = useCallback(() => {
    setAccessToken(null)
    setUserState(null)
    setStatus('unauthenticated')
  }, [])

  const setUser = useCallback((nextUser: User | null) => {
    setUserState(nextUser)
    if (nextUser) {
      setStatus('authenticated')
      setLanguage(nextUser.preferred_language)
    } else {
      setStatus('unauthenticated')
    }
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(clearSessionLocally)
    return () => setUnauthorizedHandler(null)
  }, [clearSessionLocally])

  useEffect(() => {
    if (!getAccessToken() && !getCsrfToken()) {
      return
    }
    let active = true
    bootstrapSession().then((loadedUser) => {
      if (!active) return
      if (loadedUser) {
        setUserState(loadedUser)
        setLanguage(loadedUser.preferred_language)
        setStatus('authenticated')
      } else {
        setUserState(null)
        setStatus('unauthenticated')
      }
    })
    return () => {
      active = false
    }
  }, [])

  const login = useCallback(async (email: string, password: string): Promise<User> => {
    const data = await apiJson<AuthPayload>(
      '/api/v1/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      },
      'Invalid email or password.',
    )
    setAccessToken(data.access_token)
    setUser(data.user)
    return data.user
  }, [setUser])

  const register = useCallback(
    async (fullName: string, email: string, password: string): Promise<User> => {
      const data = await apiJson<AuthPayload>(
        '/api/v1/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({ full_name: fullName, email, password }),
        },
        'Unable to create account.',
      )
      setAccessToken(data.access_token)
      setUser(data.user)
      return data.user
    },
    [setUser],
  )

  const logout = useCallback(async (): Promise<void> => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' })
    } finally {
      clearSessionLocally()
    }
  }, [clearSessionLocally])

  const logoutAll = useCallback(async (): Promise<void> => {
    try {
      await apiFetch('/api/v1/auth/logout-all', { method: 'POST' })
    } finally {
      clearSessionLocally()
    }
  }, [clearSessionLocally])

  return (
    <AuthContext.Provider
      value={{
        status,
        user,
        language,
        setLanguage,
        login,
        register,
        logout,
        logoutAll,
        setUser,
        clearSessionLocally,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
