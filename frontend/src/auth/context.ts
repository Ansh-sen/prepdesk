import { createContext, useContext } from 'react'
import type { Language, User } from '../api/client.ts'

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated'

export type AuthContextValue = {
  status: AuthStatus
  user: User | null
  language: Language
  setLanguage: (language: Language) => void
  login: (email: string, password: string) => Promise<User>
  register: (fullName: string, email: string, password: string) => Promise<User>
  logout: () => Promise<void>
  logoutAll: () => Promise<void>
  setUser: (user: User | null) => void
  clearSessionLocally: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.')
  }
  return ctx
}
