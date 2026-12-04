import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { User } from './api/client.ts'
import { AuthProvider } from './auth/AuthProvider.tsx'
import { useAuth } from './auth/context.ts'
import { UserAvatar } from './components/profile/UserAvatar.tsx'
import { AlertBanner, Button, EmptyState } from './components/ui/Primitives.tsx'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BookPracticeIcon,
  BuildingDeskIcon,
  ChartBarIcon,
  ChevronRightIcon,
  CloseIcon,
  DocumentStackIcon,
  HomeIcon,
  LockIcon,
  MailIcon,
  MenuIcon,
  MoonIcon,
  PrepdeskLogo,
  ShieldCheckIcon,
  SparkleIcon,
  SunIcon,
  TimerExamIcon,
} from './components/ui/Icons.tsx'
import { DocumentDetailPage } from './pages/DocumentDetailPage.tsx'
import { DocumentsDashboardPage } from './pages/DocumentsDashboardPage.tsx'
import { ExamReportPage } from './pages/ExamReportPage.tsx'
import { ExamRunnerPage } from './pages/ExamRunnerPage.tsx'
import { ExamSetupPage } from './pages/ExamSetupPage.tsx'
import { InstituteWorkspacePage } from './pages/InstituteWorkspacePage.tsx'
import { PracticeHistoryPage } from './pages/PracticeHistoryPage.tsx'
import { PracticeSessionPage } from './pages/PracticeSessionPage.tsx'
import { ProgressDashboardPage } from './pages/ProgressDashboardPage.tsx'
import { UnifiedProfilePage } from './pages/UnifiedProfilePage.tsx'
import { UiPreferencesProvider } from './preferences/UiPreferencesProvider.tsx'
import { useUiPreferences } from './preferences/context.ts'
import { usePwaInstall } from './pwa/usePwaInstall.ts'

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
    profile: 'प्रोफ़ाइल और सेटिंग्स',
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
    navHome: 'होम',
    navPapers: 'पेपर',
    navPractice: 'अभ्यास',
    navTests: 'टेस्ट',
    navProgress: 'प्रगति',
    navInstitute: 'संस्थान',
    navProfile: 'प्रोफ़ाइल',
  },
  en: {
    brand: 'Prepdesk',
    brandTag: 'Exam Intelligence',
    dashboard: 'Dashboard & Progress',
    documents: 'My Papers',
    practice: 'Practice Mode',
    exams: 'Exam Mode',
    institute: 'Institute Desk',
    profile: 'Profile & Settings',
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
    navHome: 'Home',
    navPapers: 'Papers',
    navPractice: 'Practice',
    navTests: 'Tests',
    navProgress: 'Progress',
    navInstitute: 'Institute',
    navProfile: 'Profile',
  },
} as const

type NavItem = {
  to: string
  label: string
  match: (pathname: string) => boolean
  badge?: string
  icon?: (active: boolean) => ReactNode
  state?: Record<string, unknown>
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
    <div className="space-y-1.5">
      <p
        className="px-3 text-xs font-semibold tracking-tight"
        style={{ color: 'var(--pd-text-muted)' }}
      >
        {title}
      </p>
      <div className="space-y-1">
        {items.map((item) => {
          const active = item.match(pathname)
          return (
            <Link
              key={item.to}
              to={item.to}
              state={item.state}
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
              className="flex min-h-[40px] items-center justify-between gap-2.5 rounded-2xl border px-3 py-2 text-sm font-medium transition-colors hover:opacity-95"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                {item.icon && (
                  <span className="shrink-0 opacity-90" style={{ color: active ? 'var(--pd-primary)' : 'var(--pd-text-muted)' }}>
                    {item.icon(active)}
                  </span>
                )}
                <span className="truncate">{item.label}</span>
              </span>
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
      className="pd-btn pd-btn-secondary min-h-[38px] rounded-full px-3 py-1.5 text-xs"
    >
      {theme === 'light' ? <MoonIcon className="h-3.5 w-3.5" /> : <SunIcon className="h-3.5 w-3.5" />}
      {!compact && <span className="hidden sm:inline">{theme === 'light' ? t.darkMode : t.lightMode}</span>}
    </button>
  )
}

function Shell({ children }: { children: ReactNode }) {
  const { status, user, language, setLanguage, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileMenuForPath, setMobileMenuForPath] = useState<string | null>(null)
  const [compactForPath, setCompactForPath] = useState<string | null>(null)
  const lastScrollY = useRef(0)
  const mobileMenuOpen = mobileMenuForPath === location.pathname
  const tabCompact = compactForPath === location.pathname && !mobileMenuOpen
  const t = COPY[language]
  const staff = isInstituteStaff(user)
  const isExamRunner = location.pathname.startsWith('/student/exams/run/')
  const isProfileOverlay = location.pathname.startsWith('/profile') || location.pathname.startsWith('/settings')
  const { canInstallNatively, promptInstall } = usePwaInstall()

  useEffect(() => {
    lastScrollY.current = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      const delta = y - lastScrollY.current
      if (y < 48) {
        setCompactForPath(null)
      } else if (delta > 14 && y > 80) {
        setCompactForPath(location.pathname)
      } else if (delta < -10) {
        setCompactForPath(null)
      }
      lastScrollY.current = y
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [location.pathname])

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
        <header className="pd-ios-navbar sticky top-0 z-30">
          <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
            <Link to="/" className="flex items-center gap-2.5">
              <PrepdeskLogo size={32} />
              <div className="leading-tight">
                <span className="block text-sm font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                  {t.brand}
                </span>
                <span className="block text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                  {t.brandTag}
                </span>
              </div>
            </Link>
            <nav className="flex items-center gap-2 text-xs sm:gap-2.5">
              <Link
                to="/login"
                className="inline-flex min-h-[38px] items-center rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors"
                style={{
                  color: location.pathname === '/login' ? 'var(--pd-primary-ink)' : 'var(--pd-text-muted)',
                  backgroundColor: location.pathname === '/login' ? 'var(--pd-primary-soft)' : 'transparent',
                }}
              >
                {t.login}
              </Link>
              <Link
                to="/register"
                className="pd-btn pd-btn-primary min-h-[38px] rounded-full px-4 py-1.5 text-xs"
              >
                {t.register}
              </Link>
              <ThemeToggleButton compact />
              <button
                type="button"
                onClick={() => setLanguage(language === 'hi' ? 'en' : 'hi')}
                className="pd-btn pd-btn-secondary min-h-[38px] rounded-full px-3 py-1.5 text-xs"
                aria-label="Toggle language"
              >
                {language === 'hi' ? 'EN' : 'हिं'}
              </button>
            </nav>
          </div>
        </header>
        <main className="pd-page-enter flex-1 px-4 py-6 sm:px-6 sm:py-10">{children}</main>
      </div>
    )
  }

  const learningNav: NavItem[] = [
    {
      to: '/student/progress',
      label: t.dashboard,
      match: (p) => p.startsWith('/student/progress') || p.startsWith('/student/dashboard'),
      icon: () => <ChartBarIcon className="h-[18px] w-[18px]" />,
    },
    {
      to: '/student/papers',
      label: t.documents,
      match: (p) => p.startsWith('/student/papers') || p.startsWith('/documents'),
      icon: () => <DocumentStackIcon className="h-[18px] w-[18px]" />,
    },
    {
      to: '/student/practice',
      label: t.practice,
      match: (p) => p.startsWith('/student/practice'),
      icon: () => <BookPracticeIcon className="h-[18px] w-[18px]" />,
    },
    {
      to: '/student/exams',
      label: t.exams,
      match: (p) => p.startsWith('/student/exams'),
      icon: () => <TimerExamIcon className="h-[18px] w-[18px]" />,
    },
  ]

  const instituteNav: NavItem[] = staff
    ? [
        {
          to: '/institute/documents',
          label: t.institute,
          match: (p) => p.startsWith('/institute'),
          icon: () => <BuildingDeskIcon className="h-[18px] w-[18px]" />,
        },
      ]
    : []

  const accountNav: NavItem[] = [
    {
      to: '/profile',
      label: t.profile,
      match: (p) => p.startsWith('/profile') || p.startsWith('/settings'),
      state: { returnTo: location.pathname },
      icon: () => (
        <UserAvatar
          profilePictureUrl={user?.profile_picture_url}
          userId={user?.id}
          fullName={user?.full_name}
          size={18}
        />
      ),
    },
  ]

  const activeNavLabel =
    [...learningNav, ...instituteNav, ...accountNav].find((item) => item.match(location.pathname))?.label ?? t.brand

  const bottomNavItems: Array<{
    to: string
    label: string
    match: (p: string) => boolean
    icon: (active: boolean) => ReactNode
    state?: Record<string, unknown>
  }> = staff
    ? [
        {
          to: '/institute/documents',
          label: t.navInstitute,
          match: (p) => p.startsWith('/institute'),
          icon: () => <BuildingDeskIcon className="h-5 w-5" />,
        },
        {
          to: '/student/papers',
          label: t.navPapers,
          match: (p) => p.startsWith('/student/papers') || p.startsWith('/documents'),
          icon: () => <DocumentStackIcon className="h-5 w-5" />,
        },
        {
          to: '/student/exams',
          label: t.navTests,
          match: (p) => p.startsWith('/student/exams'),
          icon: () => <TimerExamIcon className="h-5 w-5" />,
        },
        {
          to: '/student/progress',
          label: t.navProgress,
          match: (p) => p.startsWith('/student/progress') || p.startsWith('/student/dashboard'),
          icon: () => <ChartBarIcon className="h-5 w-5" />,
        },
        {
          to: '/profile',
          label: t.navProfile,
          match: (p) => p.startsWith('/profile') || p.startsWith('/settings'),
          state: { returnTo: location.pathname },
          icon: (active) => (
            <span
              className="inline-flex rounded-full p-0.5"
              style={{
                border: active ? '1.5px solid var(--pd-primary)' : '1.5px solid var(--pd-border)',
              }}
            >
              <UserAvatar
                profilePictureUrl={user?.profile_picture_url}
                userId={user?.id}
                fullName={user?.full_name}
                size={18}
              />
            </span>
          ),
        },
      ]
    : [
        {
          to: '/student/papers',
          label: t.navHome,
          match: (p) => p === '/' || p.startsWith('/student/papers') || p.startsWith('/documents'),
          icon: () => <HomeIcon className="h-5 w-5" />,
        },
        {
          to: '/student/practice',
          label: t.navPractice,
          match: (p) => p.startsWith('/student/practice'),
          icon: () => <BookPracticeIcon className="h-5 w-5" />,
        },
        {
          to: '/student/exams',
          label: t.navTests,
          match: (p) => p.startsWith('/student/exams'),
          icon: () => <TimerExamIcon className="h-5 w-5" />,
        },
        {
          to: '/student/progress',
          label: t.navProgress,
          match: (p) => p.startsWith('/student/progress') || p.startsWith('/student/dashboard'),
          icon: () => <ChartBarIcon className="h-5 w-5" />,
        },
        {
          to: '/profile',
          label: t.navProfile,
          match: (p) => p.startsWith('/profile') || p.startsWith('/settings'),
          state: { returnTo: location.pathname },
          icon: (active) => (
            <span
              className="inline-flex rounded-full p-0.5"
              style={{
                border: active ? '1.5px solid var(--pd-primary)' : '1.5px solid var(--pd-border)',
              }}
            >
              <UserAvatar
                profilePictureUrl={user?.profile_picture_url}
                userId={user?.id}
                fullName={user?.full_name}
                size={18}
              />
            </span>
          ),
        },
      ]

  return (
    <div className="flex min-h-screen" style={{ backgroundColor: 'var(--pd-bg)', color: 'var(--pd-text)' }}>
      {/* Desktop Inset Translucent iOS 26 Sidebar */}
      <aside className="hidden shrink-0 p-3 pr-0 lg:block">
        <div className="pd-ios-sidebar sticky top-3 flex h-[calc(100vh-1.5rem)] w-64 flex-col justify-between p-4">
          <div className="space-y-6 overflow-y-auto pr-0.5 pd-no-scrollbar">
            <Link to="/student/progress" className="flex items-center gap-3 px-2 py-1">
              <PrepdeskLogo size={34} />
              <div className="leading-tight">
                <span className="block text-base font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                  {t.brand}
                </span>
                <span className="block text-[11px] font-medium" style={{ color: 'var(--pd-text-muted)' }}>
                  {t.brandTag}
                </span>
              </div>
            </Link>

            <nav aria-label="Primary Navigation" className="space-y-5">
              <NavGroup title={t.learningGroup} items={learningNav} pathname={location.pathname} />
              {instituteNav.length > 0 && (
                <NavGroup title={t.instituteGroup} items={instituteNav} pathname={location.pathname} />
              )}
              <NavGroup title={t.accountGroup} items={accountNav} pathname={location.pathname} />
            </nav>
          </div>

          <div className="space-y-2.5 border-t pt-3.5" style={{ borderColor: 'var(--pd-border)' }}>
            <Link
              to="/profile"
              state={{ returnTo: location.pathname }}
              className="pd-ios-interactive flex items-center justify-between gap-2.5 rounded-2xl border p-2.5"
              style={{
                backgroundColor: 'var(--pd-surface)',
                borderColor: 'var(--pd-border)',
              }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <UserAvatar
                  profilePictureUrl={user?.profile_picture_url}
                  userId={user?.id}
                  fullName={user?.full_name}
                  size={34}
                  className="shrink-0"
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                    {user?.full_name || user?.email}
                  </p>
                  <p className="truncate text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                    {user?.target_examination || t.profile}
                  </p>
                </div>
              </div>
              <ChevronRightIcon className="h-4 w-4 shrink-0" style={{ color: 'var(--pd-text-muted)' }} />
            </Link>
            {canInstallNatively && (
              <Button variant="subtle" size="sm" pill onClick={() => void promptInstall()} className="w-full">
                {language === 'hi' ? 'ऐप इंस्टॉल करें (PWA)' : 'Install App (PWA)'}
              </Button>
            )}
            <Button variant="secondary" size="sm" pill onClick={handleLogout} className="w-full">
              {t.logout}
            </Button>
          </div>
        </div>
      </aside>

      {/* Mobile / Tablet Floating Drawer Sheet */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation"
          className="pd-backdrop-enter fixed inset-0 z-50 flex p-2.5 backdrop-blur-md lg:hidden"
          style={{ backgroundColor: 'var(--pd-backdrop)' }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuForPath(null)
          }}
        >
          <div
            className="pd-modal-enter flex h-full w-72 max-w-[85vw] flex-col justify-between rounded-[28px] border p-4 shadow-2xl"
            style={{ backgroundColor: 'var(--pd-surface)', borderColor: 'var(--pd-border)' }}
          >
            <div className="space-y-6 overflow-y-auto">
              <div className="flex items-center justify-between">
                <Link to="/student/progress" onClick={() => setMobileMenuForPath(null)} className="flex items-center gap-2.5">
                  <PrepdeskLogo size={30} />
                  <span className="text-base font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                    {t.brand}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => setMobileMenuForPath(null)}
                  aria-label="Close navigation menu"
                  className="pd-btn pd-btn-secondary min-h-[40px] min-w-[40px] rounded-full p-2"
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
            <div className="space-y-2 border-t pt-3.5" style={{ borderColor: 'var(--pd-border)' }}>
              {canInstallNatively && (
                <Button
                  variant="subtle"
                  size="md"
                  pill
                  onClick={() => {
                    setMobileMenuForPath(null)
                    void promptInstall()
                  }}
                  className="w-full"
                >
                  {language === 'hi' ? 'ऐप इंस्टॉल करें (PWA)' : 'Install App (PWA)'}
                </Button>
              )}
              <Button variant="secondary" size="md" pill onClick={handleLogout} className="w-full">
                {t.logout}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="pd-ios-navbar sticky top-0 z-30">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-3.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <div className="flex items-center gap-2 lg:hidden">
                <button
                  type="button"
                  onClick={() => setMobileMenuForPath(location.pathname)}
                  aria-label="Open navigation menu"
                  className="pd-btn pd-btn-secondary min-h-[40px] min-w-[40px] rounded-full p-1.5"
                >
                  <MenuIcon className="h-4 w-4" />
                </button>
                <Link to="/student/progress" className="flex items-center gap-2">
                  <PrepdeskLogo size={28} />
                </Link>
              </div>
              <span className="truncate text-sm font-semibold tracking-tight sm:text-base" style={{ color: 'var(--pd-text)' }}>
                {activeNavLabel}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <ThemeToggleButton />
              <button
                type="button"
                onClick={() => setLanguage(language === 'hi' ? 'en' : 'hi')}
                className="pd-btn pd-btn-secondary min-h-[38px] min-w-[40px] rounded-full px-3 py-1.5 text-xs"
                aria-label="Toggle language"
              >
                {language === 'hi' ? 'EN' : 'हिं'}
              </button>
              <Link
                to="/profile"
                state={{ returnTo: location.pathname }}
                aria-label={t.profile}
                title={t.profile}
                className="pd-avatar-interactive inline-flex h-10 w-10 items-center justify-center rounded-full border p-0.5"
                style={{ borderColor: 'var(--pd-border)', backgroundColor: 'var(--pd-surface-2)' }}
              >
                <UserAvatar
                  profilePictureUrl={user?.profile_picture_url}
                  userId={user?.id}
                  fullName={user?.full_name}
                  size={30}
                />
              </Link>
            </div>
          </div>
        </header>

        <main key={location.pathname} className={`${isProfileOverlay ? '' : 'pd-page-enter pb-28 lg:pb-6'} flex-1`}>
          {children}
        </main>

        {/* Scroll-Responsive iOS 26 Floating Translucent Capsule Bottom Tab Bar */}
        {!isProfileOverlay && (
        <nav
          aria-label="Bottom navigation"
          className={`pd-ios-tabbar-wrap flex justify-center lg:hidden ${
            tabCompact ? 'pd-ios-tabbar-wrap-compact' : ''
          }`}
        >
          <div
            className={`pd-ios-tabbar grid w-full max-w-md grid-cols-5 gap-1 ${
              tabCompact ? 'pd-ios-tabbar-compact max-w-[340px]' : ''
            }`}
          >
            {bottomNavItems.map((item) => {
              const active = item.match(location.pathname)
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  state={item.state}
                  aria-current={active ? 'page' : undefined}
                  aria-label={item.label}
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--pd-ios-tab-pill)',
                          color: 'var(--pd-primary)',
                        }
                      : {
                          color: 'var(--pd-text-muted)',
                        }
                  }
                  className="pd-ios-tab-item px-1 text-center"
                >
                  <span className="flex h-5 items-center justify-center">
                    {item.icon(active)}
                  </span>
                  <span className={`pd-ios-tab-label max-w-full truncate text-[11px] leading-tight ${active ? 'font-bold' : 'font-medium'}`}>
                    {item.label}
                  </span>
                </Link>
              )
            })}
          </div>
        </nav>
        )}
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
  const isHi = language === 'hi'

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
    <div className="mx-auto mt-2 max-w-[440px] space-y-4 sm:mt-8">
      <div className="pd-ios-spotlight p-6 sm:p-8 space-y-6">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <PrepdeskLogo size={38} />
              <div>
                <p className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: 'var(--pd-primary-ink)' }}>
                  <SparkleIcon className="h-3.5 w-3.5" />
                  <span>{t.brandTag}</span>
                </p>
                <h1 className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--pd-text)' }}>
                  {mode === 'login' ? t.loginTitle : t.registerTitle}
                </h1>
              </div>
            </div>
          </div>
          <p className="text-xs leading-relaxed sm:text-sm" style={{ color: 'var(--pd-text-muted)' }}>
            {t.authSubtitle}
          </p>

          <div
            role="tablist"
            aria-label={isHi ? 'खाता विकल्प' : 'Account mode'}
            className="pd-ios-pill-track grid grid-cols-2 gap-1"
          >
            <Link
              to="/login"
              state={location.state}
              role="tab"
              aria-selected={mode === 'login'}
              className="flex min-h-[38px] items-center justify-center rounded-full px-3 text-xs font-semibold transition-all"
              style={
                mode === 'login'
                  ? {
                      backgroundColor: 'var(--pd-surface)',
                      color: 'var(--pd-text)',
                      boxShadow: 'var(--pd-shadow-sm)',
                    }
                  : { color: 'var(--pd-text-muted)' }
              }
            >
              {t.login}
            </Link>
            <Link
              to="/register"
              state={location.state}
              role="tab"
              aria-selected={mode === 'register'}
              className="flex min-h-[38px] items-center justify-center rounded-full px-3 text-xs font-semibold transition-all"
              style={
                mode === 'register'
                  ? {
                      backgroundColor: 'var(--pd-surface)',
                      color: 'var(--pd-text)',
                      boxShadow: 'var(--pd-shadow-sm)',
                    }
                  : { color: 'var(--pd-text-muted)' }
              }
            >
              {t.register}
            </Link>
          </div>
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
                placeholder={isHi ? 'जैसे आरव शर्मा' : 'e.g. Aarav Sharma'}
                className="pd-input mt-1.5 w-full px-3.5 py-2.5 text-sm font-normal"
              />
            </label>
          )}
          <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
            {t.email}
            <div className="relative mt-1.5">
              <MailIcon
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--pd-text-muted)' }}
              />
              <input
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="pd-input w-full py-2.5 pl-10 pr-3.5 text-sm font-normal"
              />
            </div>
          </label>
          <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
            {t.password}
            <div className="relative mt-1.5">
              <LockIcon
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--pd-text-muted)' }}
              />
              <input
                required
                type="password"
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                minLength={mode === 'register' ? 12 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="pd-input w-full py-2.5 pl-10 pr-3.5 text-sm font-normal"
              />
            </div>
          </label>
          {mode === 'register' && (
            <p className="rounded-xl px-3 py-2 text-xs" style={{ backgroundColor: 'var(--pd-surface-2)', color: 'var(--pd-text-muted)' }}>
              {t.passwordHint}
            </p>
          )}
          {error && (
            <AlertBanner tone="error" role="alert">
              {error}
            </AlertBanner>
          )}
          <Button type="submit" disabled={loading} size="lg" pill className="w-full">
            <span>{loading ? t.pleaseWait : mode === 'login' ? t.login : t.register}</span>
            {!loading && <ArrowRightIcon className="h-4 w-4" />}
          </Button>
          <div className="flex flex-wrap justify-between gap-2 pt-1 text-xs font-semibold" style={{ color: 'var(--pd-primary-ink)' }}>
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
      </div>
    </div>
  )
}

function ForgotPassword() {
  const { language } = useAuth()
  const t = COPY[language]
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)

  return (
    <div className="mx-auto mt-4 max-w-[440px] sm:mt-10">
      <div className="pd-ios-surface p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <span
            className="inline-flex h-10 w-10 items-center justify-center rounded-2xl border"
            style={{
              backgroundColor: 'var(--pd-primary-soft)',
              borderColor: 'var(--pd-primary-soft-border)',
              color: 'var(--pd-primary-ink)',
            }}
          >
            <MailIcon className="h-5 w-5" />
          </span>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--pd-text)' }}>
            {t.forgotTitle}
          </h1>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault()
            setSent(true)
          }}
          className="space-y-4"
        >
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
                  placeholder="you@example.com"
                  className="pd-input mt-1.5 w-full px-3.5 py-2.5 text-sm font-normal"
                />
              </label>
              <Button type="submit" size="lg" pill className="w-full">
                {t.requestReset}
              </Button>
            </>
          )}
          <div className="pt-1 text-xs font-semibold" style={{ color: 'var(--pd-primary-ink)' }}>
            <Link to="/login" className="inline-flex items-center gap-1.5 hover:underline">
              <ArrowLeftIcon className="h-3.5 w-3.5" />
              <span>{t.backToLogin}</span>
            </Link>
          </div>
        </form>
      </div>
    </div>
  )
}

function Unauthorized() {
  const { language } = useAuth()
  const t = COPY[language]
  return (
    <div className="mx-auto max-w-md p-6 sm:p-8">
      <EmptyState
        icon={<ShieldCheckIcon className="h-5 w-5" />}
        title={t.unauthorizedTitle}
        description={t.unauthorizedBody}
        action={
          <Link to="/" className="pd-btn pd-btn-primary rounded-full px-5 py-2 text-xs">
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
                    <UnifiedProfilePage />
                  </Protected>
                }
              />
              <Route
                path="/settings"
                element={
                  <Protected>
                    <Navigate to="/profile" replace />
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
