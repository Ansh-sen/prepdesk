import { createContext, useContext } from 'react'

export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'
export type AnimationPreference = 'on' | 'reduced' | 'off'

export type UiPreferencesContextValue = {
  /** Active resolved theme applied to the DOM (`light` | `dark`) */
  theme: ResolvedTheme
  /** User's selected theme mode (`light` | `dark` | `system`) */
  themePreference: ThemePreference
  osPrefersDark: boolean
  setTheme: (theme: ThemePreference) => void
  toggleTheme: () => void
  /** Explicit user choice (`null` means following system default / On) */
  storedAnimationPreference: AnimationPreference | null
  /** Effective setting used for UI controls & runtime motion (`on` | `reduced` | `off`) */
  animationPreference: AnimationPreference
  osPrefersReducedMotion: boolean
  isFollowingOsReducedMotion: boolean
  setAnimationPreference: (mode: AnimationPreference) => void
  resetAnimationPreferenceToDefault: () => void
}

export const UiPreferencesContext = createContext<UiPreferencesContextValue | null>(null)

export function useUiPreferences(): UiPreferencesContextValue {
  const ctx = useContext(UiPreferencesContext)
  if (!ctx) {
    throw new Error('useUiPreferences must be used inside UiPreferencesProvider.')
  }
  return ctx
}
