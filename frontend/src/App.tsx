import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ApiRequestError, apiJson } from './api/client.ts'
import type { Language, User } from './api/client.ts'
import { AuthProvider } from './auth/AuthProvider.tsx'
import { useAuth } from './auth/context.ts'
import { AlertBanner, Badge, Button, Card, EmptyState } from './components/ui/Primitives.tsx'
import { CloseIcon, MenuIcon, MoonIcon, PrepdeskLogo, SunIcon } from './components/ui/Icons.tsx'
import { DocumentDetailPage } from './pages/DocumentDetailPage.tsx'
import { DocumentsDashboardPage } from './pages/DocumentsDashboardPage.tsx'
import { ExamReportPage } from './pages/ExamReportPage.tsx'
import { ExamRunnerPage } from './pages/ExamRunnerPage.tsx'
import { ExamSetupPage } from './pages/ExamSetupPage.tsx'
import { InstituteWorkspacePage } from './pages/InstituteWorkspacePage.tsx'
import { PracticeHistoryPage } from './pages/PracticeHistoryPage.tsx'
import { PracticeSessionPage } from './pages/PracticeSessionPage.tsx'
import { ProgressDashboardPage } from './pages/ProgressDashboardPage.tsx'
import { UiPreferencesProvider } from './preferences/UiPreferencesProvider.tsx'
import { useUiPreferences } from './preferences/context.ts'
import type { AnimationPreference, ThemePreference } from './preferences/context.ts'

function isInstituteStaff(user: User | null): boolean {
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

const COPY = {
  hi: {
    brand: 'Prepdesk',
    brandTag: 'एग्ज़ाम इंटेलिजेंस',
    dashboard: 'डैशबोर्ड व प्रगति',
    documents: 'मेरे पेपर',
    practice: 'अभ्यास मोड',
    exams: 'परीक्षा मोड',
    institute: 'संस्थान कार्यक्षेत्र',
    profile: 'प्रोफ़ाइल',
    settings: 'सेटिंग्स',
    logout: 'लॉगआउट',
    login: 'लॉगिन',
    register: 'खाता बनाएं',
    loading: 'लोड हो रहा है...',
    loginTitle: 'लॉगिन / Login',
    registerTitle: 'खाता बनाएं / Create account',
    authSubtitle: 'PDF से संरचित अभ्यास, समयबद्ध परीक्षा सिमुलेशन और विषयवार प्रदर्शन विश्लेषण।',
    fullName: 'पूरा नाम',
    email: 'ईमेल',
    password: 'पासवर्ड',
    passwordHint: 'कम से कम 12 अक्षर, बड़ा व छोटा अक्षर, अंक और विशेष चिह्न शामिल करें।',
    pleaseWait: 'कृपया प्रतीक्षा करें...',
    createAccountLink: 'नया खाता बनाएं',
    forgotPasswordLink: 'पासवर्ड भूल गए?',
    alreadyAccountLink: 'पहले से खाता है? लॉगिन करें',
    forgotTitle: 'पासवर्ड रीसेट / Forgot password',
    forgotSent: 'यदि इस ईमेल से खाता जुड़ा है, तो रीसेट निर्देश उपलब्ध कराए जाएंगे।',
    requestReset: 'रीसेट अनुरोध भेजें',
    backToLogin: 'लॉगिन पर वापस जाएं',
    myProfile: 'मेरी प्रोफ़ाइल / My profile',
    nameLabel: 'नाम',
    emailLabel: 'ईमेल',
    languageLabel: 'भाषा',
    targetLabel: 'लक्ष्य परीक्षा',
    createdLabel: 'खाता निर्माण',
    profileSettings: 'प्रोफ़ाइल और भाषा सेटिंग्स',
    preferredLanguage: 'पसंदीदा भाषा',
    targetExam: 'लक्ष्य परीक्षा (जैसे UPSC, SSC CGL, UPPSC)',
    save: 'सहेजें',
    profileUpdated: 'प्रोफ़ाइल अपडेट हो गई।',
    appearanceTitle: 'थीम और एनिमेशन / Appearance & Animations',
    themeLabel: 'रंग थीम',
    themeLightName: 'Indigo Intelligence (हल्का)',
    themeDarkName: 'Midnight Focus (गहरा)',
    animationsLabel: 'Animations',
    animOn: 'On',
    animOnDesc: 'सहज ट्रांज़िशन, प्रोग्रेस बार एनिमेशन और रिस्पॉन्सिव फीडबैक',
    animReduced: 'Reduced',
    animReducedDesc: 'केवल हल्की ओपेसिटी; बड़े स्लाइड व सजावटी मूवमेंट बंद',
    animOff: 'Off',
    animOffDesc: 'सभी गैर-जरूरी एनिमेशन बंद; तुरंत स्टेट बदलाव',
    osReducedNotice: 'आपके सिस्टम में Reduced Motion सक्रिय है — जब तक आप अन्य विकल्प न चुनें, Reduced मोड लागू रहेगा।',
    changePassword: 'पासवर्ड बदलें',
    currentPassword: 'वर्तमान पासवर्ड',
    newPassword: 'नया पासवर्ड (न्यूनतम 12 अक्षर)',
    passwordChanged: 'पासवर्ड बदल दिया गया है। कृपया नए पासवर्ड से दोबारा लॉगिन करें।',
    logoutAll: 'सभी डिवाइस से लॉगआउट करें',
    deleteAccount: 'खाता स्थायी रूप से हटाएं',
    deleteConfirm: 'क्या आप वाकई अपना खाता स्थायी रूप से हटाना चाहते हैं?',
    unauthorizedTitle: 'अनुमति नहीं है / Unauthorized',
    unauthorizedBody: 'इस पृष्ठ को देखने की आपके पास अनुमति नहीं है।',
    learningGroup: 'अध्ययन क्षेत्र',
    instituteGroup: 'शिक्षक / संस्थान',
    accountGroup: 'खाता और वरीयताएं',
    lightMode: 'लाइट थीम',
    darkMode: 'डार्क थीम',
    securityZone: 'खाता सुरक्षा और सत्र',
  },
  en: {
    brand: 'Prepdesk',
    brandTag: 'Exam Intelligence',
    dashboard: 'Dashboard & Progress',
    documents: 'My Papers',
    practice: 'Practice Mode',
    exams: 'Exam Mode',
    institute: 'Institute Desk',
    profile: 'Profile',
    settings: 'Settings',
    logout: 'Logout',
    login: 'Login',
    register: 'Register',
    loading: 'Loading...',
    loginTitle: 'Sign in to Prepdesk',
    registerTitle: 'Create your account',
    authSubtitle: 'Convert exam PDFs into structured practice, timed test simulation, and topic analytics.',
    fullName: 'Full name',
    email: 'Email',
    password: 'Password',
    passwordHint: 'Use at least 12 characters with uppercase, lowercase, digit, and special character.',
    pleaseWait: 'Please wait...',
    createAccountLink: 'Create account',
    forgotPasswordLink: 'Forgot password?',
    alreadyAccountLink: 'Already have an account?',
    forgotTitle: 'Reset password',
    forgotSent: 'If an account exists for that email, reset instructions will be prepared.',
    requestReset: 'Request reset',
    backToLogin: 'Back to login',
    myProfile: 'My Profile',
    nameLabel: 'Name',
    emailLabel: 'Email',
    languageLabel: 'Language',
    targetLabel: 'Target examination',
    createdLabel: 'Member since',
    profileSettings: 'Profile & Language Settings',
    preferredLanguage: 'Preferred language',
    targetExam: 'Target examination (e.g. UPSC, SSC CGL, UPPSC)',
    save: 'Save changes',
    profileUpdated: 'Profile updated.',
    appearanceTitle: 'Appearance & Animations',
    themeLabel: 'Color Theme',
    themeLightName: 'Indigo Intelligence (Light)',
    themeDarkName: 'Midnight Focus (Dark)',
    animationsLabel: 'Animations',
    animOn: 'On',
    animOnDesc: 'Smooth transitions, animated progress bars, and subtle card entrance',
    animReduced: 'Reduced',
    animReducedDesc: 'Essential state feedback and short opacity transitions without movement',
    animOff: 'Off',
    animOffDesc: 'Disable nonessential motion while keeping instant state feedback',
    osReducedNotice: 'System prefers-reduced-motion is enabled — using Reduced behavior automatically unless you choose otherwise.',
    changePassword: 'Change Password',
    currentPassword: 'Current password',
    newPassword: 'New password (min 12 chars)',
    passwordChanged: 'Password changed. Please log in again.',
    logoutAll: 'Log out from all devices',
    deleteAccount: 'Delete account permanently',
    deleteConfirm: 'Delete your account permanently?',
    unauthorizedTitle: 'Unauthorized',
    unauthorizedBody: 'You do not have permission to view this page.',
    learningGroup: 'Learning Hub',
    instituteGroup: 'Teacher & Institute',
    accountGroup: 'Account & Preferences',
    lightMode: 'Light',
    darkMode: 'Dark',
    securityZone: 'Account Security & Sessions',
  },
} as const

type NavItem = {
  to: string
  label: string
  match: (pathname: string) => boolean
  badge?: string
}

function NavGroup({
  title,
  items,
  pathname,
  onNavigate,
}: {
  title: string
  items: NavItem[]
  pathname: string
  onNavigate?: () => void
}) {
  return (
    <div className="space-y-1">
      <p
        className="px-3 text-[11px] font-semibold uppercase tracking-wider"
        style={{ color: 'var(--pd-text-muted)' }}
      >
        {title}
      </p>
      <div className="space-y-0.5">
        {items.map((item) => {
          const active = item.match(pathname)
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={onNavigate}
              style={
                active
                  ? {
                      backgroundColor: 'var(--pd-primary-soft)',
                      color: 'var(--pd-primary-ink)',
                      borderColor: 'var(--pd-primary-soft-border)',
                    }
                  : {
                      color: 'var(--pd-text)',
                      borderColor: 'transparent',
                    }
              }
              className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm font-medium transition-colors hover:opacity-90"
            >
              <span>{item.label}</span>
              {item.badge && (
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: active ? 'var(--pd-primary)' : 'var(--pd-surface-2)',
                    color: active ? 'var(--pd-on-primary)' : 'var(--pd-text-muted)',
                  }}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          )
        })}
      </div>
    </div>
  )
}

function ThemeToggleButton({ compact = false }: { compact?: boolean }) {
  const { language } = useAuth()
  const { theme, toggleTheme } = useUiPreferences()
  const t = COPY[language]

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
      title={theme === 'light' ? 'Midnight Focus (Dark)' : 'Indigo Intelligence (Light)'}
      className="pd-btn pd-btn-secondary px-2.5 py-1.5 text-xs"
    >
      {theme === 'light' ? <MoonIcon className="h-3.5 w-3.5" /> : <SunIcon className="h-3.5 w-3.5" />}
      {!compact && <span>{theme === 'light' ? t.darkMode : t.lightMode}</span>}
    </button>
  )
}

function Shell({ children }: { children: ReactNode }) {
  const { status, user, language, setLanguage, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileMenuForPath, setMobileMenuForPath] = useState<string | null>(null)
  const mobileMenuOpen = mobileMenuForPath === location.pathname
  const t = COPY[language]
  const staff = isInstituteStaff(user)
  const isExamRunner = location.pathname.startsWith('/student/exams/run/')

  async function handleLogout() {
    setMobileMenuForPath(null)
    await logout()
    navigate('/login', { replace: true })
  }

  if (isExamRunner) {
    return (
      <main data-exam-runner="true" className="min-h-screen" style={{ backgroundColor: 'var(--pd-bg)', color: 'var(--pd-text)' }}>
        {children}
      </main>
    )
  }

  if (status !== 'authenticated') {
    return (
      <div className="flex min-h-screen flex-col" style={{ backgroundColor: 'var(--pd-bg)', color: 'var(--pd-text)' }}>
        <header
          className="sticky top-0 z-30 border-b"
          style={{ backgroundColor: 'var(--pd-surface)', borderColor: 'var(--pd-border)' }}
        >
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <Link to="/" className="flex items-center gap-2.5">
              <PrepdeskLogo size={30} />
              <div className="leading-tight">
                <span className="block text-sm font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                  {t.brand}
                </span>
                <span className="block text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                  {t.brandTag}
                </span>
              </div>
            </Link>
            <nav className="flex items-center gap-2 sm:gap-3 text-sm">
              <Link
                to="/login"
                className="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
                style={{
                  color: location.pathname === '/login' ? 'var(--pd-primary-ink)' : 'var(--pd-text-muted)',
                  backgroundColor: location.pathname === '/login' ? 'var(--pd-primary-soft)' : 'transparent',
                }}
              >
                {t.login}
              </Link>
              <Link
                to="/register"
                className="pd-btn pd-btn-primary px-3 py-1.5 text-xs"
              >
                {t.register}
              </Link>
              <ThemeToggleButton compact />
              <button
                type="button"
                onClick={() => setLanguage(language === 'hi' ? 'en' : 'hi')}
                className="pd-btn pd-btn-secondary px-2.5 py-1.5 text-xs"
                aria-label="Toggle language"
              >
                {language === 'hi' ? 'EN' : 'हिं'}
              </button>
            </nav>
          </div>
        </header>
        <main className="pd-page-enter flex-1 px-4 py-8 sm:px-6">{children}</main>
      </div>
    )
  }

  const learningNav: NavItem[] = [
    {
      to: '/student/progress',
      label: t.dashboard,
      match: (p) => p.startsWith('/student/progress') || p.startsWith('/student/dashboard'),
    },
    {
      to: '/student/papers',
      label: t.documents,
      match: (p) => p.startsWith('/student/papers') || p.startsWith('/documents'),
    },
    {
      to: '/student/practice',
      label: t.practice,
      match: (p) => p.startsWith('/student/practice'),
    },
    {
      to: '/student/exams',
      label: t.exams,
      match: (p) => p.startsWith('/student/exams'),
    },
  ]

  const instituteNav: NavItem[] = staff
    ? [
        {
          to: '/institute/documents',
          label: t.institute,
          match: (p) => p.startsWith('/institute'),
        },
      ]
    : []

  const accountNav: NavItem[] = [
    { to: '/profile', label: t.profile, match: (p) => p.startsWith('/profile') },
    { to: '/settings', label: t.settings, match: (p) => p.startsWith('/settings') },
  ]

  const activeNavLabel =
    [...learningNav, ...instituteNav, ...accountNav].find((item) => item.match(location.pathname))?.label ?? t.brand

  return (
    <div className="flex min-h-screen" style={{ backgroundColor: 'var(--pd-bg)', color: 'var(--pd-text)' }}>
      {/* Desktop Structured Sidebar */}
      <aside
        className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col justify-between border-r p-4 lg:flex"
        style={{ backgroundColor: 'var(--pd-surface)', borderColor: 'var(--pd-border)' }}
      >
        <div className="space-y-6 overflow-y-auto">
          <Link to="/student/progress" className="flex items-center gap-3 px-2 py-1">
            <PrepdeskLogo size={32} />
            <div className="leading-tight">
              <span className="block text-base font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                {t.brand}
              </span>
              <span className="block text-[11px] font-medium" style={{ color: 'var(--pd-text-muted)' }}>
                {t.brandTag}
              </span>
            </div>
          </Link>

          <nav aria-label="Primary Navigation" className="space-y-6">
            <NavGroup title={t.learningGroup} items={learningNav} pathname={location.pathname} />
            {instituteNav.length > 0 && (
              <NavGroup title={t.instituteGroup} items={instituteNav} pathname={location.pathname} />
            )}
            <NavGroup title={t.accountGroup} items={accountNav} pathname={location.pathname} />
          </nav>
        </div>

        <div className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--pd-border)' }}>
          <div className="rounded-xl p-3" style={{ backgroundColor: 'var(--pd-surface-2)' }}>
            <p className="truncate text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              {user?.full_name || user?.email}
            </p>
            {user?.target_examination && (
              <p className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                {user.target_examination}
              </p>
            )}
          </div>
          <Button variant="secondary" size="sm" onClick={handleLogout} className="w-full">
            {t.logout}
          </Button>
        </div>
      </aside>

      {/* Mobile / Tablet Slide-over Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation"
          className="pd-backdrop-enter fixed inset-0 z-50 flex lg:hidden"
          style={{ backgroundColor: 'var(--pd-backdrop)' }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuForPath(null)
          }}
        >
          <div
            className="pd-modal-enter flex h-full w-72 max-w-[85vw] flex-col justify-between border-r p-4"
            style={{ backgroundColor: 'var(--pd-surface)', borderColor: 'var(--pd-border)' }}
          >
            <div className="space-y-6 overflow-y-auto">
              <div className="flex items-center justify-between">
                <Link to="/student/progress" onClick={() => setMobileMenuForPath(null)} className="flex items-center gap-2.5">
                  <PrepdeskLogo size={28} />
                  <span className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                    {t.brand}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => setMobileMenuForPath(null)}
                  aria-label="Close navigation menu"
                  className="pd-btn pd-btn-secondary p-1.5"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>
              <nav className="space-y-5">
                <NavGroup
                  title={t.learningGroup}
                  items={learningNav}
                  pathname={location.pathname}
                  onNavigate={() => setMobileMenuForPath(null)}
                />
                {instituteNav.length > 0 && (
                  <NavGroup
                    title={t.instituteGroup}
                    items={instituteNav}
                    pathname={location.pathname}
                    onNavigate={() => setMobileMenuForPath(null)}
                  />
                )}
                <NavGroup
                  title={t.accountGroup}
                  items={accountNav}
                  pathname={location.pathname}
                  onNavigate={() => setMobileMenuForPath(null)}
                />
              </nav>
            </div>
            <div className="border-t pt-3" style={{ borderColor: 'var(--pd-border)' }}>
              <Button variant="secondary" size="sm" onClick={handleLogout} className="w-full">
                {t.logout}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="sticky top-0 z-30 border-b"
          style={{ backgroundColor: 'var(--pd-surface)', borderColor: 'var(--pd-border)' }}
        >
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuForPath(location.pathname)}
                aria-label="Open navigation menu"
                className="pd-btn pd-btn-secondary p-1.5 lg:hidden"
              >
                <MenuIcon className="h-5 w-5" />
              </button>
              <Link to="/student/progress" className="flex items-center gap-2 lg:hidden">
                <PrepdeskLogo size={24} />
              </Link>
              <span className="truncate text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
                {activeNavLabel}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <ThemeToggleButton />
              <button
                type="button"
                onClick={() => setLanguage(language === 'hi' ? 'en' : 'hi')}
                className="pd-btn pd-btn-secondary px-2.5 py-1.5 text-xs"
                aria-label="Toggle language"
              >
                {language === 'hi' ? 'EN' : 'हिं'}
              </button>
            </div>
          </div>
        </header>

        <main key={location.pathname} className="pd-page-enter flex-1">
          {children}
        </main>
      </div>
    </div>
  )
}

function HomeRedirect() {
  const { status, user, language } = useAuth()
  if (status === 'loading') {
    return (
      <div className="p-12 text-center text-sm" style={{ color: 'var(--pd-text-muted)' }}>
        {COPY[language].loading}
      </div>
    )
  }
  if (status !== 'authenticated') {
    return <Navigate to="/login" replace />
  }
  return <Navigate to={isInstituteStaff(user) ? '/institute/documents' : '/student/papers'} replace />
}

function Protected({ children }: { children: ReactNode }) {
  const { status, language } = useAuth()
  const location = useLocation()

  if (status === 'loading') {
    return (
      <div className="p-12 text-center text-sm" style={{ color: 'var(--pd-text-muted)' }}>
        {COPY[language].loading}
      </div>
    )
  }
  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={{ from: location }} />
  }
  return <>{children}</>
}

function StaffOnly({ children }: { children: ReactNode }) {
  const { status, user, language } = useAuth()
  const location = useLocation()

  if (status === 'loading') {
    return (
      <div className="p-12 text-center text-sm" style={{ color: 'var(--pd-text-muted)' }}>
        {COPY[language].loading}
      </div>
    )
  }
  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={{ from: location }} />
  }
  if (!isInstituteStaff(user)) {
    return <Navigate to="/unauthorized" replace />
  }
  return <>{children}</>
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { status, user, language } = useAuth()
  if (status === 'loading') {
    return (
      <div className="p-12 text-center text-sm" style={{ color: 'var(--pd-text-muted)' }}>
        {COPY[language].loading}
      </div>
    )
  }
  if (status === 'authenticated') {
    return <Navigate to={isInstituteStaff(user) ? '/institute/documents' : '/student/papers'} replace />
  }
  return <>{children}</>
}

function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { login, register, language } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const t = COPY[language]

  const routeNotice =
    (location.state as { notice?: string; from?: { pathname?: string } } | null)?.notice ?? ''
  const redirectTarget =
    (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || '/'

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (loading) return
    setError('')
    setLoading(true)
    try {
      if (mode === 'register') {
        await register(fullName.trim(), email.trim(), password)
      } else {
        await login(email.trim(), password)
      }
      navigate(redirectTarget, { replace: true })
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Authentication failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto mt-6 max-w-md sm:mt-12">
      <Card panel className="p-6 sm:p-8">
        <div className="mb-6 space-y-1.5">
          <div className="flex items-center gap-2.5">
            <PrepdeskLogo size={32} />
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--pd-text)' }}>
              {mode === 'login' ? t.loginTitle : t.registerTitle}
            </h1>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
            {t.authSubtitle}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          {routeNotice && mode === 'login' && (
            <AlertBanner tone="success">{routeNotice}</AlertBanner>
          )}
          {mode === 'register' && (
            <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              {t.fullName}
              <input
                required
                minLength={2}
                maxLength={120}
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="pd-input mt-1.5 w-full px-3 py-2 text-sm font-normal"
              />
            </label>
          )}
          <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
            {t.email}
            <input
              required
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="pd-input mt-1.5 w-full px-3 py-2 text-sm font-normal"
            />
          </label>
          <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
            {t.password}
            <input
              required
              type="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              minLength={mode === 'register' ? 12 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pd-input mt-1.5 w-full px-3 py-2 text-sm font-normal"
            />
          </label>
          {mode === 'register' && (
            <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
              {t.passwordHint}
            </p>
          )}
          {error && (
            <AlertBanner tone="error" role="alert">
              {error}
            </AlertBanner>
          )}
          <Button type="submit" disabled={loading} size="lg" className="w-full">
            {loading ? t.pleaseWait : mode === 'login' ? t.login : t.register}
          </Button>
          <div className="flex flex-wrap justify-between gap-2 pt-2 text-xs font-medium" style={{ color: 'var(--pd-primary)' }}>
            {mode === 'login' ? (
              <>
                <Link to="/register" className="hover:underline">
                  {t.createAccountLink}
                </Link>
                <Link to="/forgot-password" className="hover:underline">
                  {t.forgotPasswordLink}
                </Link>
              </>
            ) : (
              <Link to="/login" className="hover:underline">
                {t.alreadyAccountLink}
              </Link>
            )}
          </div>
        </form>
      </Card>
    </div>
  )
}

function ForgotPassword() {
  const { language } = useAuth()
  const t = COPY[language]
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)

  return (
    <div className="mx-auto mt-8 max-w-md sm:mt-12">
      <Card panel className="p-6 sm:p-8">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            setSent(true)
          }}
          className="space-y-4"
        >
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--pd-text)' }}>
            {t.forgotTitle}
          </h1>
          {sent ? (
            <AlertBanner tone="success">{t.forgotSent}</AlertBanner>
          ) : (
            <>
              <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                {t.email}
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="pd-input mt-1.5 w-full px-3 py-2 text-sm font-normal"
                />
              </label>
              <Button type="submit" size="lg" className="w-full">
                {t.requestReset}
              </Button>
            </>
          )}
          <div className="pt-1 text-xs font-medium" style={{ color: 'var(--pd-primary)' }}>
            <Link to="/login" className="hover:underline">
              {t.backToLogin}
            </Link>
          </div>
        </form>
      </Card>
    </div>
  )
}

function ProfilePage() {
  const { user, language, setUser } = useAuth()
  const { theme, animationPreference } = useUiPreferences()
  const t = COPY[language]
  const [error, setError] = useState('')

  useEffect(() => {
    if (user) return
    let active = true
    apiJson<User>('/api/v1/users/me', {}, 'Unable to load profile.')
      .then((loaded) => {
        if (active) setUser(loaded)
      })
      .catch((issue: unknown) => {
        if (active) {
          setError(issue instanceof Error ? issue.message : 'Unable to load profile.')
        }
      })
    return () => {
      active = false
    }
  }, [user, setUser])

  if (error) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
      </div>
    )
  }
  if (!user) {
    return (
      <p className="p-10 text-center text-sm" style={{ color: 'var(--pd-text-muted)' }}>
        {t.loading}
      </p>
    )
  }

  return (
    <section className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
          {t.myProfile}
        </h1>
        <Link to="/settings" className="pd-btn pd-btn-subtle px-3.5 py-2 text-xs">
          {t.settings} →
        </Link>
      </div>

      <Card panel className="p-6">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="pd-surface-2 p-3.5">
            <dt className="text-xs font-medium" style={{ color: 'var(--pd-text-muted)' }}>
              {t.nameLabel}
            </dt>
            <dd className="mt-1 text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
              {user.full_name ?? '-'}
            </dd>
          </div>
          <div className="pd-surface-2 p-3.5">
            <dt className="text-xs font-medium" style={{ color: 'var(--pd-text-muted)' }}>
              {t.emailLabel}
            </dt>
            <dd className="mt-1 text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
              {user.email}
            </dd>
          </div>
          <div className="pd-surface-2 p-3.5">
            <dt className="text-xs font-medium" style={{ color: 'var(--pd-text-muted)' }}>
              {t.languageLabel}
            </dt>
            <dd className="mt-1 text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
              {user.preferred_language === 'hi' ? 'हिंदी (Hindi)' : 'English'}
            </dd>
          </div>
          <div className="pd-surface-2 p-3.5">
            <dt className="text-xs font-medium" style={{ color: 'var(--pd-text-muted)' }}>
              {t.targetLabel}
            </dt>
            <dd className="mt-1 text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
              {user.target_examination ?? '-'}
            </dd>
          </div>
          <div className="pd-surface-2 p-3.5">
            <dt className="text-xs font-medium" style={{ color: 'var(--pd-text-muted)' }}>
              {t.themeLabel} / {t.animationsLabel}
            </dt>
            <dd className="mt-1 flex flex-wrap gap-2 text-xs font-semibold">
              <Badge tone="primary">{theme === 'dark' ? t.themeDarkName : t.themeLightName}</Badge>
              <Badge tone="neutral">
                {t.animationsLabel}: {animationPreference === 'on' ? t.animOn : animationPreference === 'reduced' ? t.animReduced : t.animOff}
              </Badge>
            </dd>
          </div>
          <div className="pd-surface-2 p-3.5">
            <dt className="text-xs font-medium" style={{ color: 'var(--pd-text-muted)' }}>
              {t.createdLabel}
            </dt>
            <dd className="mt-1 text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
              {new Date(user.created_at).toLocaleDateString()}
            </dd>
          </div>
        </dl>
      </Card>
    </section>
  )
}

function SettingsPage() {
  const { user, language, setUser } = useAuth()
  const t = COPY[language]
  const [error, setError] = useState('')

  useEffect(() => {
    if (user) return
    let active = true
    apiJson<User>('/api/v1/users/me', {}, 'Unable to load settings.')
      .then((loaded) => {
        if (active) setUser(loaded)
      })
      .catch((issue: unknown) => {
        if (active) {
          setError(issue instanceof Error ? issue.message : 'Unable to load settings.')
        }
      })
    return () => {
      active = false
    }
  }, [user, setUser])

  if (error) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
      </div>
    )
  }
  if (!user) {
    return (
      <p className="p-10 text-center text-sm" style={{ color: 'var(--pd-text-muted)' }}>
        {t.loading}
      </p>
    )
  }

  return <SettingsForm key={user.id} user={user} />
}

function SettingsForm({ user }: { user: User }) {
  const { language, setUser, clearSessionLocally, logoutAll } = useAuth()
  const {
    theme,
    setTheme,
    animationPreference,
    storedAnimationPreference,
    isFollowingOsReducedMotion,
    setAnimationPreference,
    resetAnimationPreferenceToDefault,
  } = useUiPreferences()
  const navigate = useNavigate()
  const t = COPY[language]

  const [fullName, setFullName] = useState(user.full_name ?? '')
  const [preferredLanguage, setPreferredLanguage] = useState<Language>(user.preferred_language)
  const [target, setTarget] = useState(user.target_examination ?? '')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function saveProfile(event: FormEvent) {
    event.preventDefault()
    if (savingProfile) return
    setError('')
    setMessage('')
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
      setMessage(t.profileUpdated)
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
    setMessage('')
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

  async function handleLogoutAll() {
    await logoutAll()
    navigate('/login', { replace: true })
  }

  async function deleteAccount() {
    if (!window.confirm(t.deleteConfirm)) return
    setError('')
    try {
      await apiJson<{ detail: string }>(
        '/api/v1/users/me',
        { method: 'DELETE' },
        'Unable to delete account.',
      )
      clearSessionLocally()
      navigate('/login', { replace: true })
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to delete account.')
    }
  }

  const themeChoices: Array<{ id: ThemePreference; title: string; bg: string; accent: string }> = [
    { id: 'light', title: t.themeLightName, bg: '#F7F8FC', accent: '#635BFF' },
    { id: 'dark', title: t.themeDarkName, bg: '#0B1220', accent: '#818CF8' },
  ]

  const animChoices: Array<{ id: AnimationPreference; title: string; desc: string }> = [
    { id: 'on', title: t.animOn, desc: t.animOnDesc },
    { id: 'reduced', title: t.animReduced, desc: t.animReducedDesc },
    { id: 'off', title: t.animOff, desc: t.animOffDesc },
  ]

  return (
    <section className="mx-auto grid max-w-4xl gap-6 p-4 sm:p-6">
      <Card panel className="p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
            {t.appearanceTitle}
          </h1>
          <Badge tone="primary">
            {t.animationsLabel}: {animationPreference === 'on' ? t.animOn : animationPreference === 'reduced' ? t.animReduced : t.animOff}
          </Badge>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--pd-text-muted)' }}>
            {t.themeLabel}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {themeChoices.map((opt) => {
              const active = theme === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTheme(opt.id)}
                  aria-pressed={active}
                  style={
                    active
                      ? {
                          borderColor: 'var(--pd-primary)',
                          backgroundColor: 'var(--pd-primary-soft)',
                        }
                      : {
                          borderColor: 'var(--pd-border)',
                          backgroundColor: 'var(--pd-surface)',
                        }
                  }
                  className="flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 text-left transition-colors"
                >
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
                    style={{ backgroundColor: opt.bg, borderColor: opt.accent }}
                  >
                    <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: opt.accent }} />
                  </span>
                  <span className="text-xs font-semibold sm:text-sm" style={{ color: 'var(--pd-text)' }}>
                    {opt.title}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--pd-border)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              id="animations-setting-label"
              className="text-xs font-semibold uppercase tracking-wide"
              style={{ color: 'var(--pd-text-muted)' }}
            >
              {t.animationsLabel}
            </label>
            {storedAnimationPreference !== null && (
              <button
                type="button"
                onClick={resetAnimationPreferenceToDefault}
                className="cursor-pointer text-xs font-medium hover:underline"
                style={{ color: 'var(--pd-primary)' }}
              >
                {language === 'hi' ? 'डिफ़ॉल्ट पर रीसेट करें' : 'Reset to default'}
              </button>
            )}
          </div>
          <div
            role="radiogroup"
            aria-labelledby="animations-setting-label"
            className="grid gap-3 sm:grid-cols-3"
          >
            {animChoices.map((opt) => {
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
                          borderColor: 'var(--pd-primary)',
                          backgroundColor: 'var(--pd-primary-soft)',
                        }
                      : {
                          borderColor: 'var(--pd-border)',
                          backgroundColor: 'var(--pd-surface)',
                        }
                  }
                  className="cursor-pointer rounded-xl border p-3.5 text-left transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold" style={{ color: selected ? 'var(--pd-primary-ink)' : 'var(--pd-text)' }}>
                      {opt.title}
                    </span>
                    {selected && <Badge tone="primary">{language === 'hi' ? 'चयनित' : 'Active'}</Badge>}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                    {opt.desc}
                  </p>
                </button>
              )
            })}
          </div>
          {isFollowingOsReducedMotion && (
            <AlertBanner tone="info">{t.osReducedNotice}</AlertBanner>
          )}
        </div>
      </Card>

      <Card panel className="p-6">
        <form onSubmit={saveProfile} className="space-y-4">
          <h2 className="text-lg font-bold" style={{ color: 'var(--pd-text)' }}>
            {t.profileSettings}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              {t.fullName}
              <input
                required
                minLength={2}
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="pd-input mt-1.5 w-full px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              {t.preferredLanguage}
              <select
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value === 'en' ? 'en' : 'hi')}
                className="pd-select mt-1.5 w-full px-3 py-2 text-sm font-normal"
              >
                <option value="hi">हिंदी</option>
                <option value="en">English</option>
              </select>
            </label>
          </div>
          <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
            {t.targetExam}
            <input
              value={target}
              maxLength={120}
              onChange={(e) => setTarget(e.target.value)}
              className="pd-input mt-1.5 w-full px-3 py-2 text-sm font-normal"
            />
          </label>
          <Button type="submit" disabled={savingProfile}>
            {savingProfile ? t.pleaseWait : t.save}
          </Button>
        </form>
      </Card>

      <Card panel className="p-6">
        <form onSubmit={handleChangePassword} className="space-y-4">
          <h2 className="text-lg font-bold" style={{ color: 'var(--pd-text)' }}>
            {t.changePassword}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              required
              type="password"
              autoComplete="current-password"
              placeholder={t.currentPassword}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="pd-input block w-full px-3 py-2 text-sm"
            />
            <input
              required
              type="password"
              autoComplete="new-password"
              minLength={12}
              placeholder={t.newPassword}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="pd-input block w-full px-3 py-2 text-sm"
            />
          </div>
          <Button type="submit" variant="secondary" disabled={savingPassword}>
            {savingPassword ? t.pleaseWait : t.changePassword}
          </Button>
        </form>
      </Card>

      {message && <AlertBanner tone="success">{message}</AlertBanner>}
      {error && (
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
        <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--pd-text-muted)' }}>
          {t.securityZone}
        </span>
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="secondary" size="sm" onClick={handleLogoutAll}>
            {t.logoutAll}
          </Button>
          <Button type="button" variant="danger" size="sm" onClick={deleteAccount}>
            {t.deleteAccount}
          </Button>
        </div>
      </Card>
    </section>
  )
}

function Unauthorized() {
  const { language } = useAuth()
  const t = COPY[language]
  return (
    <div className="mx-auto max-w-md p-8">
      <EmptyState
        title={t.unauthorizedTitle}
        description={t.unauthorizedBody}
        action={
          <Link to="/" className="pd-btn pd-btn-primary px-4 py-2 text-xs">
            {language === 'hi' ? 'होम पर जाएं' : 'Go Home'}
          </Link>
        }
      />
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <UiPreferencesProvider>
        <AuthProvider>
          <Shell>
            <Routes>
              <Route path="/" element={<HomeRedirect />} />
              <Route
                path="/login"
                element={
                  <GuestOnly>
                    <AuthForm key="login" mode="login" />
                  </GuestOnly>
                }
              />
              <Route
                path="/register"
                element={
                  <GuestOnly>
                    <AuthForm key="register" mode="register" />
                  </GuestOnly>
                }
              />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route
                path="/student/papers"
                element={
                  <Protected>
                    <DocumentsDashboardPage workspace="student" />
                  </Protected>
                }
              />
              <Route
                path="/student/papers/:documentId"
                element={
                  <Protected>
                    <DocumentDetailPage workspace="student" />
                  </Protected>
                }
              />
              <Route
                path="/student/practice"
                element={
                  <Protected>
                    <PracticeHistoryPage />
                  </Protected>
                }
              />
              <Route
                path="/student/practice/:sessionId"
                element={
                  <Protected>
                    <PracticeSessionPage />
                  </Protected>
                }
              />
              <Route
                path="/student/exams"
                element={
                  <Protected>
                    <ExamSetupPage />
                  </Protected>
                }
              />
              <Route
                path="/student/exams/paper/:paperId"
                element={
                  <Protected>
                    <ExamSetupPage />
                  </Protected>
                }
              />
              <Route
                path="/student/exams/setup/:testId"
                element={
                  <Protected>
                    <ExamSetupPage />
                  </Protected>
                }
              />
              <Route
                path="/student/exams/run/:attemptId"
                element={
                  <Protected>
                    <ExamRunnerPage />
                  </Protected>
                }
              />
              <Route
                path="/student/exams/report/:attemptId"
                element={
                  <Protected>
                    <ExamReportPage />
                  </Protected>
                }
              />
              <Route
                path="/student/progress"
                element={
                  <Protected>
                    <ProgressDashboardPage />
                  </Protected>
                }
              />
              <Route
                path="/student/dashboard"
                element={
                  <Protected>
                    <ProgressDashboardPage />
                  </Protected>
                }
              />
              <Route
                path="/documents"
                element={
                  <Protected>
                    <DocumentsDashboardPage workspace="student" />
                  </Protected>
                }
              />
              <Route
                path="/documents/:documentId"
                element={
                  <Protected>
                    <DocumentDetailPage workspace="student" />
                  </Protected>
                }
              />
              <Route
                path="/institute/documents"
                element={
                  <StaffOnly>
                    <InstituteWorkspacePage />
                  </StaffOnly>
                }
              />
              <Route
                path="/institute/documents/:documentId"
                element={
                  <StaffOnly>
                    <DocumentDetailPage workspace="institute" />
                  </StaffOnly>
                }
              />
              <Route
                path="/profile"
                element={
                  <Protected>
                    <ProfilePage />
                  </Protected>
                }
              />
              <Route
                path="/settings"
                element={
                  <Protected>
                    <SettingsPage />
                  </Protected>
                }
              />
              <Route path="/unauthorized" element={<Unauthorized />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Shell>
        </AuthProvider>
      </UiPreferencesProvider>
    </BrowserRouter>
  )
}
