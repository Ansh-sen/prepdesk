import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { UiPreferencesContext } from './context.ts'
import type { AnimationPreference, ResolvedTheme, ThemePreference } from './context.ts'

const THEME_STORAGE_KEY = 'prepdesk_theme'
const ANIMATION_STORAGE_KEY = 'prepdesk_animations'

function readStoredTheme(): ThemePreference {
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (val === 'dark' || val === 'light' || val === 'system') {
      return val
    }
    return 'light'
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

function detectOsDarkTheme(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function detectOsReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function UiPreferencesProvider({ children }: { children: ReactNode }) {
  const [themePreference, setThemeState] = useState<ThemePreference>(readStoredTheme)
  const [osPrefersDark, setOsPrefersDark] = useState<boolean>(detectOsDarkTheme)
  const [storedAnimationPreference, setStoredAnimationState] = useState<AnimationPreference | null>(
    readStoredAnimation,
  )
  const [osPrefersReducedMotion, setOsPrefersReducedMotion] = useState<boolean>(detectOsReducedMotion)

  const resolvedTheme: ResolvedTheme =
    themePreference === 'system' ? (osPrefersDark ? 'dark' : 'light') : themePreference

  const effectiveAnimation: AnimationPreference =
    storedAnimationPreference ?? (osPrefersReducedMotion ? 'reduced' : 'on')
  const isFollowingOsReducedMotion = storedAnimationPreference === null && osPrefersReducedMotion

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const darkMq = window.matchMedia('(prefers-color-scheme: dark)')
    const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onDarkChange = (event: MediaQueryListEvent) => setOsPrefersDark(event.matches)
    const onMotionChange = (event: MediaQueryListEvent) => setOsPrefersReducedMotion(event.matches)
    darkMq.addEventListener('change', onDarkChange)
    motionMq.addEventListener('change', onMotionChange)
    return () => {
      darkMq.removeEventListener('change', onDarkChange)
      motionMq.removeEventListener('change', onMotionChange)
    }
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-theme', resolvedTheme)
    root.setAttribute('data-theme-mode', themePreference)
    root.style.colorScheme = resolvedTheme
    const metaTheme = document.querySelector('meta[name="theme-color"]')
    if (metaTheme) {
      metaTheme.setAttribute('content', resolvedTheme === 'dark' ? '#0B1220' : '#635BFF')
    }
  }, [resolvedTheme, themePreference])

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
    setTheme(resolvedTheme === 'light' ? 'dark' : 'light')
  }, [resolvedTheme, setTheme])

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
        theme: resolvedTheme,
        themePreference,
        osPrefersDark,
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
