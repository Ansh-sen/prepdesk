import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { UiPreferencesContext } from './context.ts'
import type { AnimationPreference, ThemePreference } from './context.ts'

const THEME_STORAGE_KEY = 'prepdesk_theme'
const ANIMATION_STORAGE_KEY = 'prepdesk_animations'

function readStoredTheme(): ThemePreference {
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY)
    return val === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function readStoredAnimation(): AnimationPreference | null {
  try {
    const val = window.localStorage.getItem(ANIMATION_STORAGE_KEY)
    if (val === 'on' || val === 'reduced' || val === 'off') {
      return val
    }
    return null
  } catch {
    return null
  }
}

function detectOsReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function UiPreferencesProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(readStoredTheme)
  const [storedAnimationPreference, setStoredAnimationState] = useState<AnimationPreference | null>(
    readStoredAnimation,
  )
  const [osPrefersReducedMotion, setOsPrefersReducedMotion] = useState<boolean>(detectOsReducedMotion)

  const effectiveAnimation: AnimationPreference =
    storedAnimationPreference ?? (osPrefersReducedMotion ? 'reduced' : 'on')
  const isFollowingOsReducedMotion = storedAnimationPreference === null && osPrefersReducedMotion

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (event: MediaQueryListEvent) => {
      setOsPrefersReducedMotion(event.matches)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-theme', theme)
    root.style.colorScheme = theme
    const metaTheme = document.querySelector('meta[name="theme-color"]')
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0B1220' : '#635BFF')
    }
  }, [theme])

  useEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-animations', effectiveAnimation)
    root.setAttribute('data-animations-source', storedAnimationPreference ? 'user' : 'system')
  }, [effectiveAnimation, storedAnimationPreference])

  const setTheme = useCallback((nextTheme: ThemePreference) => {
    setThemeState(nextTheme)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme)
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'light' ? 'dark' : 'light')
  }, [theme, setTheme])

  const setAnimationPreference = useCallback((mode: AnimationPreference) => {
    setStoredAnimationState(mode)
    try {
      window.localStorage.setItem(ANIMATION_STORAGE_KEY, mode)
    } catch {
      // Ignore storage failures
    }
  }, [])

  const resetAnimationPreferenceToDefault = useCallback(() => {
    setStoredAnimationState(null)
    try {
      window.localStorage.removeItem(ANIMATION_STORAGE_KEY)
    } catch {
      // Ignore storage failures
    }
  }, [])

  return (
    <UiPreferencesContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme,
        storedAnimationPreference,
        animationPreference: effectiveAnimation,
        osPrefersReducedMotion,
        isFollowingOsReducedMotion,
        setAnimationPreference,
        resetAnimationPreferenceToDefault,
      }}
    >
      {children}
    </UiPreferencesContext.Provider>
  )
}
