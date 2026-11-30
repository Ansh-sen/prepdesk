import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ApiRequestError, apiJson } from './api/client.ts'
import type { Language, User } from './api/client.ts'
import { AuthProvider } from './auth/AuthProvider.tsx'
import { useAuth } from './auth/context.ts'

const COPY = {
  hi: {
    brand: 'Prepdesk',
    profile: 'प्रोफ़ाइल',
    settings: 'सेटिंग्स',
    logout: 'लॉगआउट',
    login: 'लॉगिन',
    register: 'खाता बनाएं',
    loading: 'लोड हो रहा है...',
    loginTitle: 'लॉगिन / Login',
    registerTitle: 'खाता बनाएं / Create account',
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
    nameLabel: 'नाम:',
    emailLabel: 'ईमेल:',
    languageLabel: 'भाषा:',
    targetLabel: 'लक्ष्य परीक्षा:',
    createdLabel: 'खाता निर्माण:',
    profileSettings: 'प्रोफ़ाइल और सेटिंग्स',
    preferredLanguage: 'पसंदीदा भाषा',
    targetExam: 'लक्ष्य परीक्षा (जैसे UPSC, SSC CGL, UPPSC)',
    save: 'सहेजें',
    profileUpdated: 'प्रोफ़ाइल अपडेट हो गई।',
    changePassword: 'पासवर्ड बदलें',
    currentPassword: 'वर्तमान पासवर्ड',
    newPassword: 'नया पासवर्ड (न्यूनतम 12 अक्षर)',
    passwordChanged: 'पासवर्ड बदल दिया गया है। कृपया नए पासवर्ड से दोबारा लॉगिन करें।',
    logoutAll: 'सभी डिवाइस से लॉगआउट करें',
    deleteAccount: 'खाता स्थायी रूप से हटाएं',
    deleteConfirm: 'क्या आप वाकई अपना खाता स्थायी रूप से हटाना चाहते हैं?',
    unauthorizedTitle: 'अनुमति नहीं है / Unauthorized',
    unauthorizedBody: 'इस पृष्ठ को देखने की आपके पास अनुमति नहीं है।',
  },
  en: {
    brand: 'Prepdesk',
    profile: 'Profile',
    settings: 'Settings',
    logout: 'Logout',
    login: 'Login',
    register: 'Register',
    loading: 'Loading...',
    loginTitle: 'Login / लॉगिन',
    registerTitle: 'Create account / खाता बनाएं',
    fullName: 'Full name',
    email: 'Email',
    password: 'Password',
    passwordHint: 'Use at least 12 characters with uppercase, lowercase, digit, and special character.',
    pleaseWait: 'Please wait...',
    createAccountLink: 'Create account',
    forgotPasswordLink: 'Forgot password?',
    alreadyAccountLink: 'Already have an account?',
    forgotTitle: 'Forgot password / पासवर्ड भूल गए',
    forgotSent: 'If an account exists for that email, reset instructions will be prepared.',
    requestReset: 'Request reset',
    backToLogin: 'Back to login',
    myProfile: 'My profile / मेरी प्रोफ़ाइल',
    nameLabel: 'Name:',
    emailLabel: 'Email:',
    languageLabel: 'Language:',
    targetLabel: 'Target exam:',
    createdLabel: 'Created:',
    profileSettings: 'Profile & settings',
    preferredLanguage: 'Preferred language',
    targetExam: 'Target examination (e.g. UPSC, SSC CGL, UPPSC)',
    save: 'Save',
    profileUpdated: 'Profile updated.',
    changePassword: 'Change password',
    currentPassword: 'Current password',
    newPassword: 'New password (min 12 chars)',
    passwordChanged: 'Password changed. Please log in again.',
    logoutAll: 'Log out from all devices',
    deleteAccount: 'Delete account permanently',
    deleteConfirm: 'Delete your account permanently?',
    unauthorizedTitle: 'Unauthorized',
    unauthorizedBody: 'You do not have permission to view this page.',
  },
} as const

function Shell({ children }: { children: ReactNode }) {
  const { status, language, setLanguage, logout } = useAuth()
  const navigate = useNavigate()
  const t = COPY[language]

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link to="/" className="font-bold text-blue-800">
            {t.brand}
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            {status === 'authenticated' ? (
              <>
                <Link to="/profile" className="hover:text-blue-700">
                  {t.profile}
                </Link>
                <Link to="/settings" className="hover:text-blue-700">
                  {t.settings}
                </Link>
                <button
                  onClick={handleLogout}
                  type="button"
                  className="cursor-pointer text-slate-700 hover:text-red-700"
                >
                  {t.logout}
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="hover:text-blue-700">
                  {t.login}
                </Link>
                <Link to="/register" className="hover:text-blue-700">
                  {t.register}
                </Link>
              </>
            )}
            <button
              type="button"
              onClick={() => setLanguage(language === 'hi' ? 'en' : 'hi')}
              className="cursor-pointer rounded border border-slate-300 px-2 py-1 text-xs font-medium"
              aria-label="Toggle language"
            >
              {language === 'hi' ? 'EN' : 'हिं'}
            </button>
          </nav>
        </div>
      </header>
      {children}
    </main>
  )
}

function HomeRedirect() {
  const { status, language } = useAuth()
  if (status === 'loading') {
    return <div className="p-10 text-center text-slate-600">{COPY[language].loading}</div>
  }
  return <Navigate to={status === 'authenticated' ? '/profile' : '/login'} replace />
}

function Protected({ children }: { children: ReactNode }) {
  const { status, language } = useAuth()
  const location = useLocation()

  if (status === 'loading') {
    return <div className="p-10 text-center text-slate-600">{COPY[language].loading}</div>
  }
  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={{ from: location }} />
  }
  return <>{children}</>
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { status, language } = useAuth()
  if (status === 'loading') {
    return <div className="p-10 text-center text-slate-600">{COPY[language].loading}</div>
  }
  if (status === 'authenticated') {
    return <Navigate to="/profile" replace />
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
    (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || '/profile'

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
    <form
      onSubmit={submit}
      className="mx-auto mt-12 max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <h1 className="mb-5 text-2xl font-bold">
        {mode === 'login' ? t.loginTitle : t.registerTitle}
      </h1>
      {routeNotice && mode === 'login' && (
        <p className="mb-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          {routeNotice}
        </p>
      )}
      {mode === 'register' && (
        <label className="mb-3 block text-sm font-medium">
          {t.fullName}
          <input
            required
            minLength={2}
            maxLength={120}
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1 w-full rounded border border-slate-300 p-2 font-normal"
          />
        </label>
      )}
      <label className="mb-3 block text-sm font-medium">
        {t.email}
        <input
          required
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1 w-full rounded border border-slate-300 p-2 font-normal"
        />
      </label>
      <label className="mb-3 block text-sm font-medium">
        {t.password}
        <input
          required
          type="password"
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
          minLength={mode === 'register' ? 12 : 1}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1 w-full rounded border border-slate-300 p-2 font-normal"
        />
      </label>
      {mode === 'register' && <p className="mb-3 text-xs text-slate-600">{t.passwordHint}</p>}
      {error && (
        <p role="alert" className="mb-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        disabled={loading}
        className="w-full cursor-pointer rounded bg-blue-700 py-2 font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {loading ? t.pleaseWait : mode === 'login' ? t.login : t.register}
      </button>
      <div className="mt-4 flex justify-between text-sm text-blue-700">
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
  )
}

function ForgotPassword() {
  const { language } = useAuth()
  const t = COPY[language]
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        setSent(true)
      }}
      className="mx-auto mt-12 max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <h1 className="mb-4 text-2xl font-bold">{t.forgotTitle}</h1>
      {sent ? (
        <p className="text-green-700">{t.forgotSent}</p>
      ) : (
        <>
          <label className="block text-sm font-medium">
            {t.email}
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 p-2 font-normal"
            />
          </label>
          <button className="mt-4 w-full cursor-pointer rounded bg-blue-700 py-2 font-semibold text-white hover:bg-blue-800">
            {t.requestReset}
          </button>
        </>
      )}
      <div className="mt-4 text-sm text-blue-700">
        <Link to="/login" className="hover:underline">
          {t.backToLogin}
        </Link>
      </div>
    </form>
  )
}

function ProfilePage() {
  const { user, language, setUser } = useAuth()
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

  if (error) return <p role="alert" className="p-10 text-center text-red-700">{error}</p>
  if (!user) return <p className="p-10 text-center text-slate-600">{t.loading}</p>

  return (
    <section className="mx-auto max-w-2xl p-6">
      <h1 className="mb-5 text-3xl font-bold">{t.myProfile}</h1>
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p>
          <strong>{t.nameLabel}</strong> {user.full_name ?? '-'}
        </p>
        <p>
          <strong>{t.emailLabel}</strong> {user.email}
        </p>
        <p>
          <strong>{t.languageLabel}</strong> {user.preferred_language === 'hi' ? 'हिंदी (Hindi)' : 'English'}
        </p>
        <p>
          <strong>{t.targetLabel}</strong> {user.target_examination ?? '-'}
        </p>
        <p>
          <strong>{t.createdLabel}</strong> {new Date(user.created_at).toLocaleString()}
        </p>
      </div>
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

  if (error) return <p role="alert" className="p-10 text-center text-red-700">{error}</p>
  if (!user) return <p className="p-10 text-center text-slate-600">{t.loading}</p>

  return <SettingsForm key={user.id} user={user} />
}

function SettingsForm({ user }: { user: User }) {
  const { language, setUser, clearSessionLocally, logoutAll } = useAuth()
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

  return (
    <section className="mx-auto grid max-w-3xl gap-6 p-6">
      <form onSubmit={saveProfile} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="mb-4 text-2xl font-bold">{t.profileSettings}</h1>
        <label className="mb-3 block text-sm font-medium">
          {t.fullName}
          <input
            required
            minLength={2}
            maxLength={120}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1 w-full rounded border border-slate-300 p-2 font-normal"
          />
        </label>
        <label className="mb-3 block text-sm font-medium">
          {t.preferredLanguage}
          <select
            value={preferredLanguage}
            onChange={(e) => setPreferredLanguage(e.target.value === 'en' ? 'en' : 'hi')}
            className="mt-1 w-full rounded border border-slate-300 p-2 font-normal"
          >
            <option value="hi">हिंदी</option>
            <option value="en">English</option>
          </select>
        </label>
        <label className="mb-4 block text-sm font-medium">
          {t.targetExam}
          <input
            value={target}
            maxLength={120}
            onChange={(e) => setTarget(e.target.value)}
            className="mt-1 w-full rounded border border-slate-300 p-2 font-normal"
          />
        </label>
        <button
          disabled={savingProfile}
          className="cursor-pointer rounded bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-60"
        >
          {savingProfile ? t.pleaseWait : t.save}
        </button>
      </form>

      <form onSubmit={handleChangePassword} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-xl font-bold">{t.changePassword}</h2>
        <input
          required
          type="password"
          autoComplete="current-password"
          placeholder={t.currentPassword}
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          className="mb-3 block w-full rounded border border-slate-300 p-2"
        />
        <input
          required
          type="password"
          autoComplete="new-password"
          minLength={12}
          placeholder={t.newPassword}
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          className="mb-4 block w-full rounded border border-slate-300 p-2"
        />
        <button
          disabled={savingPassword}
          className="cursor-pointer rounded bg-slate-800 px-4 py-2 font-medium text-white hover:bg-slate-900 disabled:opacity-60"
        >
          {savingPassword ? t.pleaseWait : t.changePassword}
        </button>
      </form>

      {message && (
        <p className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">{message}</p>
      )}
      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handleLogoutAll}
          className="cursor-pointer rounded border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          {t.logoutAll}
        </button>
        <button
          type="button"
          onClick={deleteAccount}
          className="cursor-pointer rounded border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
        >
          {t.deleteAccount}
        </button>
      </div>
    </section>
  )
}

function Unauthorized() {
  const { language } = useAuth()
  const t = COPY[language]
  return (
    <div className="mx-auto max-w-md p-10 text-center">
      <h1 className="text-2xl font-bold">{t.unauthorizedTitle}</h1>
      <p className="mt-2 text-slate-600">{t.unauthorizedBody}</p>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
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
    </BrowserRouter>
  )
}
