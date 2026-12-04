import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent, ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ApiRequestError, apiJson } from '../api/client.ts'
import type { Language, User } from '../api/client.ts'
import { useAuth } from '../auth/context.ts'
import { useUiPreferences } from '../preferences/context.ts'
import type { AnimationPreference, ThemePreference } from '../preferences/context.ts'
import { usePwaInstall } from '../pwa/usePwaInstall.ts'
import { CloseIcon, MoonIcon, PrepdeskLogo, SparkleIcon, SunIcon } from '../components/ui/Icons.tsx'
import { AlertBanner, Badge, Button } from '../components/ui/Primitives.tsx'
import {
  ANIME_AVATAR_PRESETS,
  CUSTOM_LOCAL_MARKER,
  clearCustomLocalAvatar,
  getPresetById,
  parsePresetId,
  resizeImageFileToAvatarDataUrl,
  saveCustomLocalAvatar,
} from '../components/profile/avatarPresets.ts'
import { AnimePortraitSvg, UserAvatar } from '../components/profile/UserAvatar.tsx'

type ProfileCategoryFilter = 'all' | 'personal' | 'appearance' | 'security'

function UserCircleIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  )
}

function ShieldLockIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3 4.5 6.5V12c0 4.9 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.6 7.5-9.5V6.5L12 3z" />
      <path d="M9.5 12.2 11.3 14l3.5-3.8" />
    </svg>
  )
}

function SearchFilterIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </svg>
  )
}

function LayersIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </svg>
  )
}

function CameraIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h2l1.4-2h4.2l1.4 2h2A2.5 2.5 0 0 1 20 8.5v9A2.5 2.5 0 0 1 17.5 20h-11A2.5 2.5 0 0 1 4 17.5v-9z" />
      <circle cx="12" cy="13" r="3.2" />
    </svg>
  )
}

function CheckMarkIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m4.5 10.2 3.5 3.5 7.5-7.5" />
    </svg>
  )
}

function MotionGlyph({ mode, selected }: { mode: AnimationPreference; selected: boolean }) {
  const stroke = selected ? 'var(--pd-primary)' : 'var(--pd-text-muted)'
  if (mode === 'on') {
    return (
      <svg className="h-5 w-7 shrink-0" viewBox="0 0 28 20" fill="none" aria-hidden="true">
        <path d="M3 14c3.5-6 7.5-8 11-2s7.5 4 11-4" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
        <circle cx="24" cy="7" r="2.2" fill="var(--pd-accent)" />
      </svg>
    )
  }
  if (mode === 'reduced') {
    return (
      <svg className="h-5 w-7 shrink-0" viewBox="0 0 28 20" fill="none" aria-hidden="true">
        <path d="M4 10h12" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
        <path d="M19 10h5" stroke="var(--pd-accent)" strokeWidth="2.2" strokeLinecap="round" strokeOpacity="0.7" />
      </svg>
    )
  }
  return (
    <svg className="h-5 w-7 shrink-0" viewBox="0 0 28 20" fill="none" aria-hidden="true">
      <path d="M10 5v10M18 5v10" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}

function ThemePreviewWireframe({
  mode,
  previewBg,
  previewSurface,
  previewSurface2,
  previewPrimary,
  previewSecondary,
}: {
  mode: ThemePreference
  previewBg: string
  previewSurface: string
  previewSurface2: string
  previewPrimary: string
  previewSecondary: string
}) {
  if (mode === 'system') {
    return (
      <div
        className="relative grid h-16 w-24 shrink-0 grid-cols-2 overflow-hidden rounded-xl border sm:h-20 sm:w-full"
        style={{ borderColor: 'var(--pd-border)' }}
      >
        {/* Left: Light Indigo half */}
        <div className="flex flex-col justify-between p-1.5 sm:p-2" style={{ backgroundColor: '#F7F8FC' }}>
          <div className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: '#635BFF' }} />
            <span className="h-1.5 w-5 rounded-full sm:w-8" style={{ backgroundColor: '#E5E7F0' }} />
          </div>
          <div className="rounded-md border p-1 sm:p-1.5" style={{ backgroundColor: '#FFFFFF', borderColor: '#E5E7F0' }}>
            <div className="h-1.5 w-6 rounded-full sm:w-10" style={{ backgroundColor: '#635BFF' }} />
            <div className="mt-1 h-1.5 w-4 rounded-full sm:w-6" style={{ backgroundColor: '#8B5CF6', opacity: 0.75 }} />
          </div>
        </div>
        {/* Right: Dark Midnight half */}
        <div className="flex flex-col justify-between border-l p-1.5 sm:p-2" style={{ backgroundColor: '#0B1220', borderColor: '#2B3950' }}>
          <div className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: '#818CF8' }} />
            <span className="h-1.5 w-5 rounded-full sm:w-8" style={{ backgroundColor: '#2B3950' }} />
          </div>
          <div className="rounded-md border p-1 sm:p-1.5" style={{ backgroundColor: '#151F32', borderColor: '#2B3950' }}>
            <div className="h-1.5 w-6 rounded-full sm:w-10" style={{ backgroundColor: '#818CF8' }} />
            <div className="mt-1 h-1.5 w-4 rounded-full sm:w-6" style={{ backgroundColor: '#38BDF8', opacity: 0.85 }} />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      className="flex h-16 w-24 shrink-0 gap-1.5 overflow-hidden rounded-xl border p-1.5 sm:h-20 sm:w-full sm:p-2"
      style={{ backgroundColor: previewBg, borderColor: 'var(--pd-border)' }}
    >
      {/* Mini sidebar */}
      <div
        className="flex w-5 shrink-0 flex-col justify-between rounded-md p-1 sm:w-8 sm:rounded-lg sm:p-1.5"
        style={{ backgroundColor: previewSurface2 }}
      >
        <div className="h-2 w-2 rounded sm:h-2.5 sm:w-2.5" style={{ backgroundColor: previewPrimary }} />
        <div className="space-y-1">
          <div className="h-1 w-full rounded-full" style={{ backgroundColor: previewPrimary, opacity: 0.55 }} />
          <div className="h-1 w-4/5 rounded-full" style={{ backgroundColor: previewSecondary, opacity: 0.5 }} />
        </div>
      </div>
      {/* Mini workspace surface */}
      <div
        className="flex flex-1 flex-col justify-between rounded-md border p-1.5 sm:rounded-lg sm:p-2"
        style={{ backgroundColor: previewSurface, borderColor: previewSurface2 }}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="h-1.5 w-6 rounded-full sm:w-10" style={{ backgroundColor: previewPrimary }} />
          <span className="h-1.5 w-3 rounded-full sm:h-2 sm:w-4" style={{ backgroundColor: previewSecondary, opacity: 0.85 }} />
        </div>
        <div className="grid grid-cols-2 gap-1 sm:gap-1.5">
          <div className="h-3.5 rounded sm:h-4" style={{ backgroundColor: previewSurface2 }} />
          <div className="h-3.5 rounded sm:h-4" style={{ backgroundColor: previewSurface2 }} />
        </div>
      </div>
    </div>
  )
}

const COPY = {
  hi: {
    pageTitle: 'प्रोफ़ाइल और सेटिंग्स',
    pageSubtitle: 'पहचान, अध्ययन भाषा, दृश्य अनुभव और खाता सुरक्षा — सब एक शांत, एकीकृत स्थान पर।',
    close: 'बंद करें',
    loading: 'प्रोफ़ाइल लोड हो रही है...',
    tabAll: 'सभी सेटिंग्स',
    tabAllShort: 'सभी सेटिंग्स',
    tabPersonal: 'व्यक्तिगत विवरण',
    tabPersonalShort: 'व्यक्तिगत',
    tabAppearance: 'रूप व एनिमेशन',
    tabAppearanceShort: 'रूप व गति',
    tabSecurity: 'खाता और सुरक्षा',
    tabSecurityShort: 'सुरक्षा',
    searchPlaceholder: 'सेटिंग्स खोजें (अवतार, थीम, सुरक्षा)...',
    clearFilter: 'फ़िल्टर साफ़ करें',
    clearSearchAria: 'खोज साफ़ करें',
    noSearchMatches: 'इस खोज से मेल खाने वाली कोई सेटिंग नहीं मिली।',
    sectionsShown: 'सेक्शन दिख रहे हैं',
    memberSince: 'सदस्यता तिथि',
    targetExamLabel: 'लक्ष्य परीक्षा',
    noTargetExam: 'अभी लक्ष्य निर्धारित नहीं',
    roleStudent: 'छात्र',
    activeThemeLabel: 'थीम',
    activeMotionLabel: 'मोशन',
    activePortraitLabel: 'सक्रिय रूप',
    customPhotoLabel: 'कस्टम फोटो',
    changePortraitAction: 'चित्र बदलें',
    avatarHeading: 'Profile Avatar',
    avatarDisplayHeading: 'प्रोफ़ाइल अवतार',
    avatarSubheading: 'क्ले-आर्ट ऐनिमे स्कॉलर अवतार चुनें या अपनी स्वयं की तस्वीर अपलोड करें।',
    uploadPhoto: 'फोटो अपलोड करें',
    uploadingAvatar: 'सहेजा जा रहा है...',
    removeCustomAvatar: 'डिफ़ॉल्ट ऐनिमे अवतार पर लौटें',
    avatarUpdated: 'प्रोफ़ाइल अवतार अपडेट हो गया।',
    personalHeading: 'व्यक्तिगत जानकारी और भाषा',
    personalSubheading: 'अपना नाम, पसंदीदा अध्ययन भाषा और लक्ष्य परीक्षा सेट करें।',
    fullName: 'पूरा नाम',
    preferredLanguage: 'पसंदीदा भाषा',
    targetExamInput: 'लक्ष्य परीक्षा (जैसे UPSC, SSC CGL, UPPSC)',
    saveProfile: 'बदलाव सहेजें',
    saving: 'सहेजा जा रहा है...',
    profileSaved: 'प्रोफ़ाइल और भाषा सहेजी गई।',
    appearanceHeading: 'थीम मोड',
    appearanceSubheading: 'Prepdesk Indigo Light, Midnight Dark या सिस्टम थीम चुनें।',
    themeLight: 'Light — Indigo Intelligence',
    themeDark: 'Dark — Midnight Focus',
    themeSystem: 'System — डिवाइस के अनुसार',
    animationsHeading: 'Animations',
    animationsSubheading: 'ट्रांज़िशन और इंटरैक्शन गति को अपने आराम के अनुसार नियंत्रित करें।',
    animOn: 'On',
    animOnDesc: 'सहज ट्रांज़िशन, प्रोग्रेस बार एनिमेशन और रिस्पॉन्सिव फीडबैक',
    animReduced: 'Reduced',
    animReducedDesc: 'हल्की ओपेसिटी और आवश्यक स्टेट फीडबैक, बिना बड़े मूवमेंट के',
    animOff: 'Off',
    animOffDesc: 'सभी गैर-जरूरी एनिमेशन बंद; तुरंत बदलाव',
    resetAnim: 'डिफ़ॉल्ट पर रीसेट करें',
    osReducedNotice: 'आपके सिस्टम में Reduced Motion सक्रिय है — जब तक आप अन्य विकल्प न चुनें, Reduced मोड लागू रहेगा।',
    securityHeading: 'पासवर्ड और सत्र सुरक्षा',
    securitySubheading: 'न्यूनतम 12 अक्षरों के साथ मज़बूत पासवर्ड और डिवाइस सत्र प्रबंधित करें।',
    passwordHint: 'सुरक्षा के लिए कम से कम 12 अक्षरों का पासवर्ड चुनें।',
    currentPassword: 'वर्तमान पासवर्ड',
    newPassword: 'नया पासवर्ड (12+ अक्षर)',
    changePassword: 'पासवर्ड बदलें',
    passwordChanged: 'पासवर्ड बदल दिया गया है। कृपया नए पासवर्ड से दोबारा लॉगिन करें।',
    logout: 'लॉगआउट',
    logoutAll: 'सभी डिवाइस से लॉगआउट करें',
    deleteAccount: 'खाता स्थायी रूप से हटाएं',
    deleteConfirm: 'क्या आप वाकई अपना खाता स्थायी रूप से हटाना चाहते हैं?',
    dangerZone: 'खाता सत्र और नियंत्रण',
  },
  en: {
    pageTitle: 'Profile & Settings',
    pageSubtitle: 'Identity, study preferences, theme appearance, and account security in one calm workspace.',
    close: 'Close',
    loading: 'Loading profile...',
    tabAll: 'All Settings',
    tabAllShort: 'All Settings',
    tabPersonal: 'Personal Info',
    tabPersonalShort: 'Personal Info',
    tabAppearance: 'Appearance & Motion',
    tabAppearanceShort: 'Appearance',
    tabSecurity: 'Account & Security',
    tabSecurityShort: 'Security',
    searchPlaceholder: 'Search settings (avatar, theme)...',
    clearFilter: 'Reset filters',
    clearSearchAria: 'Clear search',
    noSearchMatches: 'No settings match that filter query.',
    sectionsShown: 'sections',
    memberSince: 'Member since',
    targetExamLabel: 'Target Exam',
    noTargetExam: 'Not set yet',
    roleStudent: 'Student',
    activeThemeLabel: 'Theme',
    activeMotionLabel: 'Motion',
    activePortraitLabel: 'Active Portrait',
    customPhotoLabel: 'Custom Photo',
    changePortraitAction: 'Change portrait',
    avatarHeading: 'Profile Avatar',
    avatarDisplayHeading: 'Profile Avatar',
    avatarSubheading: 'Select a clay-art anime scholar portrait or upload a custom photo.',
    uploadPhoto: 'Upload Photo',
    uploadingAvatar: 'Saving...',
    removeCustomAvatar: 'Use Anime Preset',
    avatarUpdated: 'Profile avatar updated.',
    personalHeading: 'Personal Information & Language',
    personalSubheading: 'Update your display name, study interface language, and exam goal.',
    fullName: 'Full name',
    preferredLanguage: 'Preferred language',
    targetExamInput: 'Target examination (e.g. UPSC, SSC CGL, UPPSC)',
    saveProfile: 'Save changes',
    saving: 'Saving...',
    profileSaved: 'Personal info and language updated.',
    appearanceHeading: 'Appearance Theme',
    appearanceSubheading: 'Switch cleanly between Indigo Intelligence Light, Midnight Focus Dark, or OS sync.',
    themeLight: 'Light — Indigo Intelligence',
    themeDark: 'Dark — Midnight Focus',
    themeSystem: 'System — Match Device',
    animationsHeading: 'Animations',
    animationsSubheading: 'Tune interface motion while honoring system reduced-motion preferences.',
    animOn: 'On',
    animOnDesc: 'Smooth transitions, animated progress bars, and responsive hover polish',
    animReduced: 'Reduced',
    animReducedDesc: 'Short opacity transitions with essential feedback and zero large movement',
    animOff: 'Off',
    animOffDesc: 'Disable nonessential motion while preserving instant state feedback',
    resetAnim: 'Reset to default',
    osReducedNotice: 'System prefers-reduced-motion is enabled — using Reduced behavior automatically unless you choose otherwise.',
    securityHeading: 'Password & Session Security',
    securitySubheading: 'Manage your password and active signed-in devices safely.',
    passwordHint: 'Use at least 12 characters for stronger account protection.',
    currentPassword: 'Current password',
    newPassword: 'New password (12+ chars)',
    changePassword: 'Change Password',
    passwordChanged: 'Password changed. Please log in again.',
    logout: 'Logout',
    logoutAll: 'Log out from all devices',
    deleteAccount: 'Delete account permanently',
    deleteConfirm: 'Delete your account permanently?',
    dangerZone: 'Session & Account Controls',
  },
} as const

const SUGGESTED_EXAMS = ['UPSC CSE', 'SSC CGL', 'UPPSC', 'MPPSC', 'BPSC']

function isStaffUser(user: User | null): boolean {
  if (!user) return false
  const roles = new Set((user.roles ?? []).map((r) => r.toUpperCase()))
  return (
    roles.has('TEACHER') ||
    roles.has('INSTITUTE_ADMIN') ||
    roles.has('INSTITUTION_ADMIN') ||
    roles.has('SUPER_ADMIN') ||
    (user.institutions?.length ?? 0) > 0
  )
}

function SettingGroupCard({
  icon,
  title,
  subtitle,
  action,
  children,
}: {
  icon: ReactNode
  title: string
  subtitle: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="pd-glass-card pd-setting-card p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3 sm:gap-3.5">
          <span
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: 'var(--pd-primary-soft)',
              borderColor: 'var(--pd-primary-soft-border)',
              color: 'var(--pd-primary)',
            }}
          >
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-bold tracking-tight sm:text-base" style={{ color: 'var(--pd-text)' }}>
              {title}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
              {subtitle}
            </p>
          </div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  )
}

export function UnifiedProfilePage() {
  const { status, user, language, setUser, logout } = useAuth()
  const { animationPreference, theme, themePreference } = useUiPreferences()
  const navigate = useNavigate()
  const location = useLocation()
  const t = COPY[language]

  const [loadError, setLoadError] = useState('')
  const [closing, setClosing] = useState(false)

  const returnPath = (location.state as { returnTo?: string } | null)?.returnTo
  const fallbackRoute = isStaffUser(user) ? '/institute/documents' : '/student/progress'

  const handleClose = useCallback(() => {
    if (closing) return
    const target =
      returnPath && !returnPath.startsWith('/profile') && !returnPath.startsWith('/settings')
        ? returnPath
        : fallbackRoute
    if (animationPreference === 'off') {
      navigate(target)
      return
    }
    setClosing(true)
    window.setTimeout(() => {
      navigate(target)
    }, animationPreference === 'reduced' ? 110 : 170)
  }, [closing, returnPath, fallbackRoute, animationPreference, navigate])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handleClose])

  useEffect(() => {
    if (user || status === 'loading') return
    let active = true
    apiJson<User>('/api/v1/users/me', {}, 'Unable to load profile.')
      .then((loaded) => {
        if (active) {
          setUser(loaded)
          setLoadError('')
        }
      })
      .catch((issue: unknown) => {
        if (active) {
          setLoadError(issue instanceof Error ? issue.message : 'Unable to load profile.')
        }
      })
    return () => {
      active = false
    }
  }, [user, status, setUser])

  const activeThemeShortLabel =
    themePreference === 'system'
      ? `System (${theme === 'dark' ? 'Dark' : 'Light'})`
      : theme === 'dark'
        ? 'Dark'
        : 'Light'

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.pageTitle}
      className={`pd-glass-canvas fixed inset-0 z-50 overflow-x-hidden overflow-y-auto ${
        closing ? 'pd-profile-exit' : 'pd-profile-enter'
      }`}
    >
      {/* Floating Full-Bleed Top Bar */}
      <header className="pd-glass-topbar sticky top-0 z-20">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3.5 py-2.5 sm:gap-3 sm:px-6 sm:py-3.5 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <PrepdeskLogo size={30} />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold tracking-tight sm:text-lg" style={{ color: 'var(--pd-text)' }}>
                {t.pageTitle}
              </h1>
              <p className="hidden truncate text-xs sm:block" style={{ color: 'var(--pd-text-muted)' }}>
                {t.pageSubtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <span
              className="hidden items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium md:inline-flex"
              style={{
                backgroundColor: 'var(--pd-glass-surface-2)',
                borderColor: 'var(--pd-glass-border)',
                color: 'var(--pd-text-muted)',
              }}
            >
              <span style={{ color: 'var(--pd-primary)' }}>
                {theme === 'dark' ? <MoonIcon className="h-3.5 w-3.5" /> : <SunIcon className="h-3.5 w-3.5" />}
              </span>
              <span>{activeThemeShortLabel}</span>
            </span>

            {user && (
              <div className="lg:hidden">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-[36px] whitespace-nowrap"
                  onClick={async () => {
                    await logout()
                    navigate('/login', { replace: true })
                  }}
                >
                  {t.logout}
                </Button>
              </div>
            )}

            <button
              type="button"
              onClick={handleClose}
              aria-label={t.close}
              className="pd-btn pd-btn-secondary min-h-[36px] whitespace-nowrap px-2.5 py-1.5 text-xs sm:px-3"
            >
              <CloseIcon className="h-4 w-4" />
              <span>{t.close}</span>
              <kbd
                className="hidden rounded border px-1.5 py-0.5 text-[10px] font-medium sm:inline-block"
                style={{
                  backgroundColor: 'var(--pd-surface-2)',
                  borderColor: 'var(--pd-border)',
                  color: 'var(--pd-text-muted)',
                }}
              >
                Esc
              </kbd>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl flex-col px-3.5 py-4 sm:px-6 sm:py-8 lg:px-8">
        {loadError && !user ? (
          <div className="pd-glass-card mx-auto my-12 w-full max-w-lg p-6 space-y-4">
            <AlertBanner tone="error" role="alert">
              {loadError}
            </AlertBanner>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={handleClose}>
                {t.close}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setLoadError('')
                  apiJson<User>('/api/v1/users/me', {}, 'Unable to load profile.')
                    .then((loaded) => setUser(loaded))
                    .catch((issue: unknown) =>
                      setLoadError(issue instanceof Error ? issue.message : 'Unable to load profile.'),
                    )
                }}
              >
                {language === 'hi' ? 'पुनः प्रयास करें' : 'Retry'}
              </Button>
            </div>
          </div>
        ) : !user ? (
          <div className="grid flex-1 gap-6 lg:grid-cols-12">
            <div className="pd-profile-hero-card lg:col-span-4 p-6 space-y-4">
              <div className="pd-skeleton mx-auto h-32 w-32 rounded-[26px]" style={{ backgroundColor: 'var(--pd-surface-2)' }} />
              <div className="pd-skeleton mx-auto h-5 w-40 rounded-lg" style={{ backgroundColor: 'var(--pd-surface-2)' }} />
              <div className="pd-skeleton mx-auto h-4 w-48 rounded-lg" style={{ backgroundColor: 'var(--pd-surface-2)' }} />
            </div>
            <div className="lg:col-span-8 space-y-4">
              <div className="pd-glass-dock p-4">
                <p className="text-sm font-medium" style={{ color: 'var(--pd-text-muted)' }}>
                  {t.loading}
                </p>
              </div>
              <div className="pd-glass-card h-44 pd-skeleton" />
              <div className="pd-glass-card h-44 pd-skeleton" />
            </div>
          </div>
        ) : (
          <UnifiedProfileContent key={user.id} user={user} onClose={handleClose} />
        )}
      </div>
    </div>
  )
}

function UnifiedProfileContent({ user, onClose }: { user: User; onClose: () => void }) {
  const { language, setUser, clearSessionLocally, logout, logoutAll } = useAuth()
  const {
    theme,
    themePreference,
    osPrefersDark,
    setTheme,
    animationPreference,
    storedAnimationPreference,
    isFollowingOsReducedMotion,
    setAnimationPreference,
    resetAnimationPreferenceToDefault,
  } = useUiPreferences()
  const { installed: pwaInstalled, canInstallNatively: pwaCanInstall, iosNeedsManualAdd: pwaIosAdd, promptInstall: promptPwaInstall } = usePwaInstall()
  const navigate = useNavigate()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const t = COPY[language]

  const [categoryFilter, setCategoryFilter] = useState<ProfileCategoryFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [fullName, setFullName] = useState(user.full_name ?? '')
  const [preferredLanguage, setPreferredLanguage] = useState<Language>(user.preferred_language)
  const [target, setTarget] = useState(user.target_examination ?? '')
  const [avatarSaving, setAvatarSaving] = useState(false)
  const [savingProfile, setSavingProfile] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [savingPassword, setSavingPassword] = useState(false)

  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')

  const activePresetId = parsePresetId(user.profile_picture_url) ?? (user.profile_picture_url ? null : 'akira')
  const hasCustomAvatar = Boolean(user.profile_picture_url && !user.profile_picture_url.startsWith('preset:'))
  const activePreset = getPresetById(activePresetId ?? 'akira')

  async function selectAvatarPreset(presetId: string) {
    if (avatarSaving) return
    setAvatarSaving(true)
    setError('')
    setFeedback('')
    try {
      clearCustomLocalAvatar(user.id)
      const updated = await apiJson<User>(
        '/api/v1/users/me',
        {
          method: 'PATCH',
          body: JSON.stringify({ profile_picture_url: `preset:${presetId}` }),
        },
        'Unable to update avatar.',
      )
      setUser(updated)
      setFeedback(t.avatarUpdated)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to update avatar.')
    } finally {
      setAvatarSaving(false)
    }
  }

  async function handleAvatarFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || avatarSaving) return
    setAvatarSaving(true)
    setError('')
    setFeedback('')
    try {
      const dataUrl = await resizeImageFileToAvatarDataUrl(file)
      saveCustomLocalAvatar(user.id, dataUrl)
      const payloadValue = dataUrl.length <= 2000 ? dataUrl : CUSTOM_LOCAL_MARKER
      const updated = await apiJson<User>(
        '/api/v1/users/me',
        {
          method: 'PATCH',
          body: JSON.stringify({ profile_picture_url: payloadValue }),
        },
        'Unable to save uploaded avatar.',
      )
      setUser(updated)
      setFeedback(t.avatarUpdated)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to process image.')
    } finally {
      setAvatarSaving(false)
    }
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault()
    if (savingProfile) return
    setError('')
    setFeedback('')
    setSavingProfile(true)
    try {
      const updated = await apiJson<User>(
        '/api/v1/users/me',
        {
          method: 'PATCH',
          body: JSON.stringify({
            full_name: fullName.trim(),
            preferred_language: preferredLanguage,
            target_examination: target.trim() || null,
          }),
        },
        'Unable to save profile.',
      )
      setUser(updated)
      setFeedback(COPY[updated.preferred_language].profileSaved)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to save profile.')
    } finally {
      setSavingProfile(false)
    }
  }

  async function handleChangePassword(event: FormEvent) {
    event.preventDefault()
    if (savingPassword) return
    setError('')
    setFeedback('')
    setSavingPassword(true)
    try {
      await apiJson<{ detail: string }>(
        '/api/v1/users/me/password',
        {
          method: 'PATCH',
          body: JSON.stringify({
            current_password: currentPassword,
            new_password: newPassword,
          }),
        },
        'Unable to change password.',
      )
      clearSessionLocally()
      navigate('/login', {
        replace: true,
        state: { notice: t.passwordChanged },
      })
    } catch (issue) {
      setError(issue instanceof ApiRequestError ? issue.message : 'Unable to change password.')
    } finally {
      setSavingPassword(false)
    }
  }

  async function handleLogout() {
    onClose()
    await logout()
    navigate('/login', { replace: true })
  }

  async function handleLogoutAll() {
    await logoutAll()
    navigate('/login', { replace: true })
  }

  async function deleteAccount() {
    if (!window.confirm(t.deleteConfirm)) return
    setError('')
    try {
      clearCustomLocalAvatar(user.id)
      await apiJson<{ detail: string }>('/api/v1/users/me', { method: 'DELETE' }, 'Unable to delete account.')
      clearSessionLocally()
      navigate('/login', { replace: true })
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to delete account.')
    }
  }

  const categoryTabs: Array<{
    id: ProfileCategoryFilter
    label: string
    shortLabel: string
    icon: ReactNode
    count: number
  }> = [
    { id: 'all', label: t.tabAll, shortLabel: t.tabAllShort, icon: <LayersIcon className="h-3.5 w-3.5" />, count: 5 },
    { id: 'personal', label: t.tabPersonal, shortLabel: t.tabPersonalShort, icon: <UserCircleIcon className="h-3.5 w-3.5" />, count: 2 },
    { id: 'appearance', label: t.tabAppearance, shortLabel: t.tabAppearanceShort, icon: <SparkleIcon className="h-3.5 w-3.5" />, count: 2 },
    { id: 'security', label: t.tabSecurity, shortLabel: t.tabSecurityShort, icon: <ShieldLockIcon className="h-3.5 w-3.5" />, count: 1 },
  ]

  const themeOptions: Array<{
    id: ThemePreference
    title: string
    subtitle: string
    previewBg: string
    previewSurface: string
    previewSurface2: string
    previewPrimary: string
    previewSecondary: string
  }> = [
    {
      id: 'light',
      title: t.themeLight,
      subtitle: '#F7F8FC · #FFFFFF · #635BFF',
      previewBg: '#F7F8FC',
      previewSurface: '#FFFFFF',
      previewSurface2: '#F1F3FA',
      previewPrimary: '#635BFF',
      previewSecondary: '#8B5CF6',
    },
    {
      id: 'dark',
      title: t.themeDark,
      subtitle: '#0B1220 · #151F32 · #818CF8',
      previewBg: '#0B1220',
      previewSurface: '#151F32',
      previewSurface2: '#1B2940',
      previewPrimary: '#818CF8',
      previewSecondary: '#38BDF8',
    },
    {
      id: 'system',
      title: t.themeSystem,
      subtitle:
        language === 'hi'
          ? `वर्तमान: ${osPrefersDark ? 'डार्क' : 'लाइट'}`
          : `Resolved: ${osPrefersDark ? 'Dark' : 'Light'}`,
      previewBg: osPrefersDark ? '#0B1220' : '#F7F8FC',
      previewSurface: osPrefersDark ? '#151F32' : '#FFFFFF',
      previewSurface2: osPrefersDark ? '#1B2940' : '#F1F3FA',
      previewPrimary: osPrefersDark ? '#818CF8' : '#635BFF',
      previewSecondary: osPrefersDark ? '#38BDF8' : '#8B5CF6',
    },
  ]

  const animOptions: Array<{ id: AnimationPreference; title: string; desc: string }> = [
    { id: 'on', title: t.animOn, desc: t.animOnDesc },
    { id: 'reduced', title: t.animReduced, desc: t.animReducedDesc },
    { id: 'off', title: t.animOff, desc: t.animOffDesc },
  ]

  const primaryRoleLabel =
    user.institutions && user.institutions.length > 0
      ? `${user.institutions[0].name} (${user.institutions[0].role})`
      : user.roles && user.roles.length > 0
        ? user.roles[0]
        : t.roleStudent

  const q = searchQuery.trim().toLowerCase()
  const matchesSearch = (keywords: string) => !q || keywords.toLowerCase().includes(q)

  const showAvatarGroup =
    (categoryFilter === 'all' || categoryFilter === 'personal') &&
    matchesSearch(
      'profile avatar photo portrait anime clay akira hana ren meera arjun yuki upload अवतार फोटो चित्र',
    )
  const showPersonalGroup =
    (categoryFilter === 'all' || categoryFilter === 'personal') &&
    matchesSearch(
      `personal information name language hindi english target examination upsc ssc uppsc mppsc bpsc व्यक्तिगत नाम भाषा परीक्षा ${user.full_name ?? ''} ${user.target_examination ?? ''}`,
    )
  const showAppearanceThemeGroup =
    (categoryFilter === 'all' || categoryFilter === 'appearance') &&
    matchesSearch('appearance theme light dark system indigo midnight color थीम डार्क लाइट सिस्टम रंग')
  const showAppearanceMotionGroup =
    (categoryFilter === 'all' || categoryFilter === 'appearance') &&
    matchesSearch('animations motion reduced off speed transitions एनिमेशन मोशन गति')
  const showSecurityGroup =
    (categoryFilter === 'all' || categoryFilter === 'security') &&
    matchesSearch('account security password change logout sessions delete खाता सुरक्षा पासवर्ड लॉगआउट हटाएं')

  const visibleCount =
    Number(showAvatarGroup) +
    Number(showPersonalGroup) +
    Number(showAppearanceThemeGroup) +
    Number(showAppearanceMotionGroup) +
    Number(showSecurityGroup)

  return (
    <div className="grid flex-1 items-start gap-4 sm:gap-6 lg:grid-cols-12 lg:gap-8">
      {/* Left Column — Compact horizontal identity on mobile, sticky Sanctuary on lg+ */}
      <aside className="pd-profile-hero-card min-w-0 lg:col-span-4 lg:sticky lg:top-24">
        {/* Studio Stage Backdrop + Concentric Ensō Halo */}
        <div className="pd-profile-hero-banner relative px-4 py-4 text-left sm:px-5 sm:py-5 lg:px-6 lg:pt-5 lg:pb-6 lg:text-center">
          <svg
            aria-hidden="true"
            viewBox="0 0 260 180"
            className="pointer-events-none absolute inset-x-0 top-0 mx-auto hidden h-full w-full opacity-55 lg:block"
          >
            <circle cx="130" cy="108" r="88" fill="none" stroke="var(--pd-border)" strokeWidth="1" strokeDasharray="3 5" />
            <circle cx="130" cy="108" r="68" fill="none" stroke="var(--pd-primary)" strokeOpacity="0.22" strokeWidth="1" />
          </svg>

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <span
              className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight"
              style={{
                backgroundColor: 'var(--pd-surface-2)',
                borderColor: 'var(--pd-border)',
                color: 'var(--pd-text-muted)',
              }}
            >
              Prepdesk ID
            </span>
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--pd-primary-soft)',
                borderColor: 'var(--pd-primary-soft-border)',
                color: 'var(--pd-primary-ink)',
              }}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--pd-primary)' }} />
              {primaryRoleLabel}
            </span>
          </div>

          {/* Mobile: Horizontal Avatar + Summary Row | Desktop: Centered Sculpted Squircle Pedestal */}
          <div className="relative z-10 mt-3.5 flex items-center gap-3.5 lg:mt-5 lg:flex-col lg:items-center lg:gap-0">
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('personal')
                setSearchQuery('')
                fileInputRef.current?.click()
              }}
              title={t.uploadPhoto}
              className="pd-avatar-pedestal group relative flex shrink-0 cursor-pointer flex-col items-center p-1.5 focus-visible:outline-none sm:p-2 lg:p-2.5"
            >
              <div
                className="relative flex items-center justify-center rounded-[18px] border p-1 sm:rounded-[20px] sm:p-1.5 lg:p-2"
                style={{
                  backgroundColor: 'var(--pd-glass-surface-2)',
                  borderColor: 'var(--pd-glass-border)',
                }}
              >
                <div className="h-[64px] w-[64px] sm:h-[76px] sm:w-[76px] lg:h-[112px] lg:w-[112px]">
                  <UserAvatar
                    profilePictureUrl={user.profile_picture_url}
                    userId={user.id}
                    fullName={user.full_name}
                    fillContainer
                  />
                </div>
              </div>

              <span
                className="mt-2 hidden items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors lg:inline-flex"
                style={{
                  backgroundColor: 'var(--pd-surface)',
                  borderColor: 'var(--pd-border)',
                  color: 'var(--pd-text)',
                }}
              >
                <span style={{ color: 'var(--pd-primary)' }}>
                  <CameraIcon className="h-3 w-3" />
                </span>
                <span>{hasCustomAvatar ? t.customPhotoLabel : activePreset.name}</span>
                <span aria-hidden="true" style={{ color: 'var(--pd-text-muted)' }}>·</span>
                <span style={{ color: 'var(--pd-primary)' }}>{t.changePortraitAction}</span>
              </span>
            </button>

            {/* Mobile/Tablet inline identity summary next to avatar */}
            <div className="min-w-0 flex-1 space-y-1.5 lg:hidden">
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                  {user.full_name || user.email}
                </h2>
                <p className="truncate text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {user.email}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="violet">
                  {user.target_examination || t.noTargetExam}
                </Badge>
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('personal')
                    setSearchQuery('')
                    fileInputRef.current?.click()
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: 'var(--pd-surface)',
                    borderColor: 'var(--pd-border)',
                    color: 'var(--pd-primary)',
                  }}
                >
                  <CameraIcon className="h-3 w-3" />
                  <span>{t.changePortraitAction}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Identity Typography (lg+) & Responsive Hairline Ledger */}
        <div className="min-w-0 px-4 py-3.5 space-y-3.5 sm:px-5 sm:py-4 lg:px-6 lg:py-5 lg:space-y-5">
          <div className="hidden min-w-0 text-center space-y-1.5 lg:block">
            <h2 className="truncate text-xl font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
              {user.full_name || user.email}
            </h2>
            <p className="truncate text-xs" style={{ color: 'var(--pd-text-muted)' }}>
              {user.email}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
              <Badge tone="violet">
                {user.target_examination || t.noTargetExam}
              </Badge>
            </div>
          </div>

          {/* Seamless 1px-gap hairline grid adapts across 2-col mobile, 4-col sm, 2-col lg */}
          <dl
            className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border text-xs sm:grid-cols-4 lg:grid-cols-2"
            style={{ backgroundColor: 'var(--pd-border)', borderColor: 'var(--pd-glass-border)' }}
          >
            <div className="p-2.5 sm:p-3" style={{ backgroundColor: 'var(--pd-surface-2)' }}>
              <dt className="text-[10px] sm:text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                {t.preferredLanguage}
              </dt>
              <dd className="mt-0.5 truncate font-semibold" style={{ color: 'var(--pd-text)' }}>
                {user.preferred_language === 'hi' ? 'हिंदी (Hindi)' : 'English'}
              </dd>
            </div>
            <div className="p-2.5 sm:p-3" style={{ backgroundColor: 'var(--pd-surface-2)' }}>
              <dt className="text-[10px] sm:text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                {t.memberSince}
              </dt>
              <dd className="mt-0.5 truncate font-semibold tabular-nums" style={{ color: 'var(--pd-text)' }}>
                {new Date(user.created_at).toLocaleDateString()}
              </dd>
            </div>
            <div className="p-2.5 sm:p-3" style={{ backgroundColor: 'var(--pd-surface-2)' }}>
              <dt className="text-[10px] sm:text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                {t.activeThemeLabel}
              </dt>
              <dd className="mt-0.5 flex items-center gap-1.5 font-semibold" style={{ color: 'var(--pd-text)' }}>
                <span style={{ color: 'var(--pd-primary)' }}>
                  {theme === 'dark' ? <MoonIcon className="h-3.5 w-3.5" /> : <SunIcon className="h-3.5 w-3.5" />}
                </span>
                <span className="truncate">
                  {themePreference === 'system'
                    ? `System (${theme === 'dark' ? 'Dark' : 'Light'})`
                    : theme === 'dark'
                      ? 'Dark'
                      : 'Light'}
                </span>
              </dd>
            </div>
            <div className="p-2.5 sm:p-3" style={{ backgroundColor: 'var(--pd-surface-2)' }}>
              <dt className="text-[10px] sm:text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                {t.activeMotionLabel}
              </dt>
              <dd className="mt-0.5 flex items-center gap-1.5 font-semibold" style={{ color: 'var(--pd-text)' }}>
                <span style={{ color: 'var(--pd-accent)' }}>
                  <SparkleIcon className="h-3.5 w-3.5" />
                </span>
                <span className="truncate">
                  {animationPreference === 'on'
                    ? t.animOn
                    : animationPreference === 'reduced'
                      ? t.animReduced
                      : t.animOff}
                </span>
              </dd>
            </div>
          </dl>

          {(pwaInstalled || pwaCanInstall || pwaIosAdd) && (
            <div
              className="rounded-2xl border p-3 text-xs space-y-2"
              style={{
                backgroundColor: 'var(--pd-surface-2)',
                borderColor: 'var(--pd-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold" style={{ color: 'var(--pd-text)' }}>
                  {language === 'hi' ? 'ऐप मोड (PWA)' : 'App Mode (PWA)'}
                </span>
                <Badge tone={pwaInstalled ? 'success' : 'primary'}>
                  {pwaInstalled
                    ? language === 'hi'
                      ? 'इंस्टॉल किया गया'
                      : 'Installed'
                    : language === 'hi'
                      ? 'इंस्टॉल के लिए तैयार'
                      : 'Ready'}
                </Badge>
              </div>
              {pwaCanInstall && (
                <Button type="button" variant="subtle" size="sm" pill onClick={() => void promptPwaInstall()} className="w-full">
                  {language === 'hi' ? 'होम स्क्रीन पर इंस्टॉल करें' : 'Install on Home Screen'}
                </Button>
              )}
              {pwaIosAdd && !pwaInstalled && (
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                  {language === 'hi'
                    ? 'iPhone/iPad Safari में Share आइकन → "Add to Home Screen" चुनें।'
                    : 'On iPhone/iPad Safari, tap Share → "Add to Home Screen" to install.'}
                </p>
              )}
            </div>
          )}

          <div className="hidden border-t pt-4 lg:block" style={{ borderColor: 'var(--pd-border)' }}>
            <Button type="button" variant="secondary" size="sm" onClick={handleLogout} className="w-full">
              {t.logout}
            </Button>
          </div>
        </div>
      </aside>

      {/* Right Column — Floating Glass Dock + Layered Setting Cards */}
      <div className="min-w-0 lg:col-span-8 space-y-4 sm:space-y-5">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          aria-label={t.uploadPhoto}
          className="hidden"
          onChange={handleAvatarFileChange}
        />

        {/* Category Filter Rail (2x2 touch grid on mobile -> pill bar on sm+) & Anti-zoom Search */}
        <div className="pd-glass-dock min-w-0 p-3 sm:p-4 space-y-3">
          <div className="flex min-w-0 flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div
              className="grid min-w-0 grid-cols-2 gap-1.5 sm:flex sm:flex-1 sm:flex-wrap sm:items-center sm:gap-2"
              role="tablist"
              aria-label="Settings categories"
            >
              {categoryTabs.map((tab) => {
                const active = categoryFilter === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCategoryFilter(tab.id)}
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--pd-primary)',
                            borderColor: 'var(--pd-primary)',
                            color: 'var(--pd-on-primary)',
                          }
                        : {
                            backgroundColor: 'var(--pd-glass-surface-2)',
                            borderColor: 'var(--pd-border)',
                            color: 'var(--pd-text-muted)',
                          }
                    }
                    className="pd-choice-card flex min-h-[40px] min-w-0 cursor-pointer items-center justify-between gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold sm:inline-flex sm:min-h-0 sm:justify-center sm:rounded-full sm:px-3.5 sm:text-xs"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="shrink-0">{tab.icon}</span>
                      {tab.shortLabel !== tab.label ? (
                        <>
                          <span aria-hidden="true" className="truncate sm:hidden">
                            {tab.shortLabel}
                          </span>
                          <span className="sr-only sm:not-sr-only sm:truncate">{tab.label}</span>
                        </>
                      ) : (
                        <span className="truncate">{tab.label}</span>
                      )}
                    </span>
                    <span
                      className="shrink-0 rounded-full px-1.5 py-0.25 text-[10px] tabular-nums"
                      style={
                        active
                          ? { backgroundColor: 'rgba(255,255,255,0.22)', color: 'var(--pd-on-primary)' }
                          : { backgroundColor: 'var(--pd-surface)', color: 'var(--pd-text-muted)' }
                      }
                    >
                      {tab.count}
                    </span>
                  </button>
                )
              })}
            </div>

            <span className="hidden shrink-0 text-[11px] font-medium tabular-nums lg:inline" style={{ color: 'var(--pd-text-muted)' }}>
              {visibleCount} {t.sectionsShown}
            </span>
          </div>

          <div className="relative">
            <span
              className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2"
              style={{ color: 'var(--pd-text-muted)' }}
            >
              <SearchFilterIcon className="h-4 w-4" />
            </span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              aria-label={t.searchPlaceholder}
              className="pd-input min-h-[42px] w-full py-2 pr-10 pl-10 text-base sm:min-h-0 sm:text-sm"
            />
            {searchQuery.trim().length > 0 && (
              <button
                type="button"
                aria-label={t.clearSearchAria}
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md transition-colors hover:opacity-80"
                style={{
                  backgroundColor: 'var(--pd-surface-2)',
                  color: 'var(--pd-text-muted)',
                }}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {(feedback || error) && (
          <div className="space-y-2">
            {feedback && <AlertBanner tone="success">{feedback}</AlertBanner>}
            {error && (
              <AlertBanner tone="error" role="alert">
                {error}
              </AlertBanner>
            )}
          </div>
        )}

        {/* Settings Sections Container — Subtle animated switch when changing categories */}
        <div key={categoryFilter} className="pd-panel-switch space-y-5">
          {visibleCount === 0 && (
            <div className="pd-glass-card flex flex-col items-center gap-3 p-10 text-center">
              <span
                className="flex h-11 w-11 items-center justify-center rounded-2xl border"
                style={{
                  backgroundColor: 'var(--pd-primary-soft)',
                  borderColor: 'var(--pd-primary-soft-border)',
                  color: 'var(--pd-primary)',
                }}
              >
                <SearchFilterIcon className="h-5 w-5" />
              </span>
              <p className="text-sm font-medium" style={{ color: 'var(--pd-text-muted)' }}>
                {t.noSearchMatches}
              </p>
              <Button
                type="button"
                variant="subtle"
                size="sm"
                onClick={() => {
                  setCategoryFilter('all')
                  setSearchQuery('')
                }}
              >
                {t.clearFilter}
              </Button>
            </div>
          )}

          {/* CARD 1: Profile Avatar Studio — Split Featured Stage + 3x2 Gallery */}
          {showAvatarGroup && (
            <SettingGroupCard
              icon={<CameraIcon className="h-4 w-4" />}
              title={t.avatarDisplayHeading}
              subtitle={t.avatarSubheading}
              action={
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="subtle"
                    size="sm"
                    disabled={avatarSaving}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {avatarSaving ? t.uploadingAvatar : t.uploadPhoto}
                  </Button>
                  {hasCustomAvatar && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={avatarSaving}
                      onClick={() => selectAvatarPreset('akira')}
                    >
                      {t.removeCustomAvatar}
                    </Button>
                  )}
                </div>
              }
            >
              {t.avatarHeading !== t.avatarDisplayHeading && <span className="sr-only">{t.avatarHeading}</span>}
              <div className="grid gap-3.5 md:grid-cols-12 md:items-stretch md:gap-4">
                {/* Active Portrait Stage (visible on md+; mobile already previews live portrait right above) */}
                <div className="pd-glass-card-subtle hidden flex-col items-center justify-center p-4 text-center md:col-span-4 md:flex">
                  <span
                    className="mb-2.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight"
                    style={{
                      backgroundColor: 'var(--pd-surface)',
                      borderColor: 'var(--pd-border)',
                      color: 'var(--pd-text-muted)',
                    }}
                  >
                    {t.activePortraitLabel}
                  </span>
                  <div
                    className="rounded-[22px] border p-2"
                    style={{
                      backgroundColor: 'var(--pd-surface)',
                      borderColor: 'var(--pd-primary-soft-border)',
                    }}
                  >
                    <UserAvatar
                      profilePictureUrl={user.profile_picture_url}
                      userId={user.id}
                      fullName={user.full_name}
                      size={76}
                    />
                  </div>
                  <p className="mt-2.5 text-sm font-bold" style={{ color: 'var(--pd-text)' }}>
                    {hasCustomAvatar ? t.customPhotoLabel : activePreset.name}
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                    {hasCustomAvatar
                      ? t.uploadPhoto
                      : language === 'hi'
                        ? activePreset.taglineHi
                        : activePreset.taglineEn}
                  </p>
                </div>

                {/* Scholar Clay-Art Preset Gallery */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:col-span-8">
                  {ANIME_AVATAR_PRESETS.map((preset) => {
                    const selected = activePresetId === preset.id && !hasCustomAvatar
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={avatarSaving}
                        onClick={() => selectAvatarPreset(preset.id)}
                        aria-pressed={selected}
                        style={
                          selected
                            ? {
                                borderColor: 'var(--pd-glass-select-border)',
                                backgroundColor: 'var(--pd-glass-select-bg)',
                              }
                            : {
                                borderColor: 'var(--pd-glass-border)',
                                backgroundColor: 'var(--pd-surface)',
                              }
                        }
                        className="pd-avatar-interactive pd-choice-card relative flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border p-3 text-center"
                      >
                        {selected && (
                          <span
                            className="absolute top-2 right-2 flex h-4 w-4 items-center justify-center rounded-full"
                            style={{ backgroundColor: 'var(--pd-primary)', color: 'var(--pd-on-primary)' }}
                          >
                            <CheckMarkIcon className="h-2.5 w-2.5" />
                          </span>
                        )}
                        <AnimePortraitSvg preset={preset} size={52} />
                        <span
                          className="text-xs font-bold"
                          style={{ color: selected ? 'var(--pd-primary)' : 'var(--pd-text)' }}
                        >
                          {preset.name}
                        </span>
                        <span className="text-[10px]" style={{ color: 'var(--pd-text-muted)' }}>
                          {language === 'hi' ? preset.taglineHi : preset.taglineEn}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </SettingGroupCard>
          )}

          {/* CARD 2: Personal Information & Language — Two-Zone Editorial Form */}
          {showPersonalGroup && (
            <SettingGroupCard
              icon={<UserCircleIcon className="h-4 w-4" />}
              title={t.personalHeading}
              subtitle={t.personalSubheading}
              action={
                <Badge tone="primary">
                  {preferredLanguage === 'hi' ? 'हिंदी' : 'English'}
                </Badge>
              }
            >
              <form onSubmit={saveProfile} className="space-y-4">
                <div className="grid gap-3.5 sm:grid-cols-2 sm:gap-4">
                  <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                    {t.fullName}
                    <input
                      required
                      minLength={2}
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="pd-input mt-1.5 min-h-[44px] w-full px-3.5 py-2 text-base font-normal sm:min-h-0 sm:py-2.5 sm:text-sm"
                    />
                  </label>

                  <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                    {t.preferredLanguage}
                    <select
                      value={preferredLanguage}
                      onChange={(e) => setPreferredLanguage(e.target.value === 'en' ? 'en' : 'hi')}
                      className="pd-select mt-1.5 min-h-[44px] w-full px-3.5 py-2 text-base font-normal sm:min-h-0 sm:py-2.5 sm:text-sm"
                    >
                      <option value="hi">हिंदी</option>
                      <option value="en">English</option>
                    </select>
                  </label>
                </div>

                {/* Inner Target Exam Goal Composer */}
                <div className="pd-glass-card-subtle p-3.5 sm:p-4 space-y-3">
                  <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                    {t.targetExamInput}
                    <input
                      value={target}
                      maxLength={120}
                      onChange={(e) => setTarget(e.target.value)}
                      placeholder={language === 'hi' ? 'जैसे UPSC CSE, SSC CGL' : 'e.g. UPSC CSE, SSC CGL'}
                      className="pd-input mt-1.5 min-h-[44px] w-full px-3.5 py-2 text-base font-normal sm:min-h-0 sm:text-sm"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2 sm:gap-1.5">
                    {SUGGESTED_EXAMS.map((presetExam) => {
                      const isTargetSelected = target.trim() === presetExam
                      return (
                        <button
                          key={presetExam}
                          type="button"
                          onClick={() => setTarget(presetExam)}
                          className="pd-choice-card min-h-[34px] cursor-pointer rounded-full border px-3.5 py-1 text-xs font-semibold sm:min-h-0 sm:px-3 sm:text-[11px]"
                          style={
                            isTargetSelected
                              ? {
                                  borderColor: 'var(--pd-primary)',
                                  backgroundColor: 'var(--pd-primary)',
                                  color: 'var(--pd-on-primary)',
                                }
                              : {
                                  borderColor: 'var(--pd-border)',
                                  backgroundColor: 'var(--pd-surface)',
                                  color: 'var(--pd-text-muted)',
                                }
                          }
                        >
                          {presetExam}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="flex justify-end border-t pt-4" style={{ borderColor: 'var(--pd-border)' }}>
                  <Button type="submit" disabled={savingProfile} className="min-h-[44px] w-full sm:min-h-0 sm:w-auto">
                    {savingProfile ? t.saving : t.saveProfile}
                  </Button>
                </div>
              </form>
            </SettingGroupCard>
          )}

          {/* CARD 3: Appearance Theme — Architectural Mini-UI Preview Bento Trio */}
          {showAppearanceThemeGroup && (
            <SettingGroupCard
              icon={theme === 'dark' ? <MoonIcon className="h-4 w-4" /> : <SunIcon className="h-4 w-4" />}
              title={t.appearanceHeading}
              subtitle={t.appearanceSubheading}
              action={
                <Badge tone="primary">
                  {theme === 'dark' ? <MoonIcon className="h-3 w-3" /> : <SunIcon className="h-3 w-3" />}
                  {themePreference === 'system'
                    ? `System (${theme === 'dark' ? 'Dark' : 'Light'})`
                    : theme === 'dark'
                      ? 'Dark'
                      : 'Light'}
                </Badge>
              }
            >
              <div role="radiogroup" aria-label={t.appearanceHeading} className="grid gap-2.5 sm:grid-cols-3 sm:gap-3.5">
                {themeOptions.map((opt) => {
                  const selected = themePreference === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setTheme(opt.id)}
                      style={
                        selected
                          ? {
                              borderColor: 'var(--pd-glass-select-border)',
                              backgroundColor: 'var(--pd-glass-select-bg)',
                            }
                          : {
                              borderColor: 'var(--pd-glass-border)',
                              backgroundColor: 'var(--pd-surface)',
                            }
                      }
                      className="pd-choice-card flex cursor-pointer flex-row items-center gap-3 rounded-2xl border p-3 text-left sm:flex-col sm:items-stretch sm:justify-between sm:p-3.5"
                    >
                      <ThemePreviewWireframe
                        mode={opt.id}
                        previewBg={opt.previewBg}
                        previewSurface={opt.previewSurface}
                        previewSurface2={opt.previewSurface2}
                        previewPrimary={opt.previewPrimary}
                        previewSecondary={opt.previewSecondary}
                      />

                      <div className="flex min-w-0 flex-1 items-center justify-between gap-2 sm:mt-3 sm:flex-none sm:items-start">
                        <div className="min-w-0">
                          <p
                            className="text-xs font-bold leading-snug"
                            style={{ color: selected ? 'var(--pd-primary)' : 'var(--pd-text)' }}
                          >
                            {opt.title}
                          </p>
                          <p className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                            {opt.subtitle}
                          </p>
                        </div>
                        {selected && (
                          <span
                            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full sm:mt-0.5"
                            style={{ backgroundColor: 'var(--pd-primary)', color: 'var(--pd-on-primary)' }}
                          >
                            <CheckMarkIcon className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            </SettingGroupCard>
          )}

          {/* CARD 4: Animations & Motion — Compact Kinetic Segmented Strip */}
          {showAppearanceMotionGroup && (
            <SettingGroupCard
              icon={<SparkleIcon className="h-4 w-4" />}
              title={t.animationsHeading}
              subtitle={t.animationsSubheading}
              action={
                <div className="flex items-center gap-2.5">
                  {storedAnimationPreference !== null && (
                    <button
                      type="button"
                      onClick={resetAnimationPreferenceToDefault}
                      className="cursor-pointer text-xs font-semibold hover:underline"
                      style={{ color: 'var(--pd-primary)' }}
                    >
                      {t.resetAnim}
                    </button>
                  )}
                  <Badge tone="primary">
                    {animationPreference === 'on'
                      ? t.animOn
                      : animationPreference === 'reduced'
                        ? t.animReduced
                        : t.animOff}
                  </Badge>
                </div>
              }
            >
              <span id="profile-animations-label" className="sr-only">
                {t.animationsHeading}
              </span>
              <div
                role="radiogroup"
                aria-labelledby="profile-animations-label"
                className="grid gap-3 sm:grid-cols-3"
              >
                {animOptions.map((opt) => {
                  const selected = animationPreference === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setAnimationPreference(opt.id)}
                      style={
                        selected
                          ? {
                              borderColor: 'var(--pd-glass-select-border)',
                              backgroundColor: 'var(--pd-glass-select-bg)',
                            }
                          : {
                              borderColor: 'var(--pd-glass-border)',
                              backgroundColor: 'var(--pd-surface)',
                            }
                      }
                      className="pd-choice-card cursor-pointer rounded-2xl border p-3.5 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <MotionGlyph mode={opt.id} selected={selected} />
                          <span
                            className="text-sm font-bold"
                            style={{ color: selected ? 'var(--pd-primary)' : 'var(--pd-text)' }}
                          >
                            {opt.title}
                          </span>
                        </div>
                        {selected && (
                          <span
                            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                            style={{ backgroundColor: 'var(--pd-primary)', color: 'var(--pd-on-primary)' }}
                          >
                            <CheckMarkIcon className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                        {opt.desc}
                      </p>
                    </button>
                  )
                })}
              </div>

              {isFollowingOsReducedMotion && <AlertBanner tone="info">{t.osReducedNotice}</AlertBanner>}
            </SettingGroupCard>
          )}

          {/* CARD 5: Account & Session Security — Dual-Zone Password + Controls Split */}
          {showSecurityGroup && (
            <SettingGroupCard
              icon={<ShieldLockIcon className="h-4 w-4" />}
              title={t.securityHeading}
              subtitle={t.securitySubheading}
            >
              <div className="grid gap-4 sm:gap-5 md:grid-cols-12 md:items-start">
                <form onSubmit={handleChangePassword} className="space-y-3 md:col-span-7">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      required
                      type="password"
                      autoComplete="current-password"
                      placeholder={t.currentPassword}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="pd-input block min-h-[44px] w-full px-3.5 py-2 text-base sm:min-h-0 sm:py-2.5 sm:text-sm"
                    />
                    <input
                      required
                      type="password"
                      autoComplete="new-password"
                      minLength={12}
                      placeholder={t.newPassword}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="pd-input block min-h-[44px] w-full px-3.5 py-2 text-base sm:min-h-0 sm:py-2.5 sm:text-sm"
                    />
                  </div>
                  <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
                    <span className="text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                      {t.passwordHint}
                    </span>
                    <Button type="submit" variant="secondary" disabled={savingPassword} className="min-h-[44px] w-full sm:min-h-0 sm:w-auto">
                      {savingPassword ? t.saving : t.changePassword}
                    </Button>
                  </div>
                </form>

                {/* Quiet Account & Session Drawer */}
                <div className="pd-glass-card-subtle p-3.5 sm:p-4 space-y-3 md:col-span-5">
                  <p className="text-xs font-semibold tracking-tight" style={{ color: 'var(--pd-text-muted)' }}>
                    {t.dangerZone}
                  </p>
                  <div className="flex flex-col gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={handleLogout} className="min-h-[42px] w-full justify-start sm:min-h-0">
                      {t.logout}
                    </Button>
                    <Button type="button" variant="secondary" size="sm" onClick={handleLogoutAll} className="min-h-[42px] w-full justify-start sm:min-h-0">
                      {t.logoutAll}
                    </Button>
                  </div>
                  <div className="border-t pt-2.5" style={{ borderColor: 'var(--pd-border)' }}>
                    <Button type="button" variant="danger" size="sm" onClick={deleteAccount} className="min-h-[42px] w-full sm:min-h-0">
                      {t.deleteAccount}
                    </Button>
                  </div>
                </div>
              </div>
            </SettingGroupCard>
          )}
        </div>
      </div>
    </div>
  )
}
