export type Language = 'hi' | 'en'

export type InstitutionMembership = {
  institution_id: string
  name: string
  slug: string
  role: string
}

export type User = {
  id: string
  full_name: string | null
  email: string
  preferred_language: Language
  target_examination: string | null
  profile_picture_url: string | null
  roles?: string[]
  institutions?: InstitutionMembership[]
  created_at: string
}

export type AuthPayload = {
  access_token: string
  token_type: string
  user: User
}

export class ApiRequestError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
  }
}

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

let accessToken: string | null = null
let inFlightRefresh: Promise<string | null> | null = null
let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

export function getAccessToken(): string | null {
  return accessToken
}

export function setAccessToken(token: string | null): void {
  accessToken = token
}

export function getCsrfToken(): string | null {
  if (typeof document === 'undefined') return null
  const prefix = 'prepdesk_csrf='
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim()
    if (trimmed.startsWith(prefix)) {
      const raw = trimmed.slice(prefix.length)
      try {
        return decodeURIComponent(raw)
      } catch {
        return raw
      }
    }
  }
  return null
}

function buildUrl(path: string): string {
  return `${apiBaseUrl}${path}`
}

function formatValidationDetail(detail: unknown): string | null {
  if (typeof detail === 'string' && detail.trim()) {
    return detail.trim()
  }
  if (Array.isArray(detail)) {
    const messages = detail
      .map((entry) => {
        if (typeof entry === 'string') return entry
        if (entry && typeof entry === 'object' && 'msg' in entry && typeof entry.msg === 'string') {
          return entry.msg.replace(/^Value error,\s*/i, '')
        }
        return ''
      })
      .filter(Boolean)
    if (messages.length > 0) {
      return messages.join(' ')
    }
  }
  return null
}

export async function extractErrorMessage(response: Response, fallback: string): Promise<string> {
  const statusFallback =
    response.status === 503
      ? 'Service is temporarily unavailable. Check that PostgreSQL and the backend API are running.'
      : response.status === 429
        ? 'Too many attempts. Please wait a moment and try again.'
        : fallback

  let rawText = ''
  try {
    rawText = await response.text()
  } catch {
    return statusFallback
  }

  if (!rawText) {
    return statusFallback
  }

  try {
    const parsed = JSON.parse(rawText) as { detail?: unknown; error?: { message?: unknown } }
    const detailMessage = formatValidationDetail(parsed.detail)
    if (detailMessage) return detailMessage
    if (parsed.error && typeof parsed.error.message === 'string' && parsed.error.message.trim()) {
      return parsed.error.message.trim()
    }
  } catch {
    if (response.status >= 500) {
      return statusFallback
    }
  }

  return statusFallback
}

export async function refreshAccessToken(): Promise<string | null> {
  if (inFlightRefresh) {
    return inFlightRefresh
  }

  const csrf = getCsrfToken()
  if (!csrf) {
    accessToken = null
    return null
  }

  inFlightRefresh = (async () => {
    try {
      const response = await fetch(buildUrl('/api/v1/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'X-CSRF-Token': csrf,
        },
      })
      if (!response.ok) {
        accessToken = null
        return null
      }
      const data = (await response.json()) as { access_token?: string }
      if (!data.access_token) {
        accessToken = null
        return null
      }
      accessToken = data.access_token
      return accessToken
    } catch {
      return null
    } finally {
      inFlightRefresh = null
    }
  })()

  return inFlightRefresh
}

const SKIP_AUTO_REFRESH_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/v1/auth/refresh',
  '/api/v1/auth/logout',
])

export async function apiFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const sendRequest = async (token: string | null) => {
    const headers = new Headers(options.headers)
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
    const method = (options.method ?? 'GET').toUpperCase()
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) && path.includes('/auth/')) {
      const csrf = getCsrfToken()
      if (csrf) {
        headers.set('X-CSRF-Token', csrf)
      }
    }
    if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }

    return fetch(buildUrl(path), {
      ...options,
      method,
      headers,
      credentials: 'include',
    })
  }

  const response = await sendRequest(accessToken)

  if (response.status === 401 && !SKIP_AUTO_REFRESH_PATHS.has(path)) {
    const renewedToken = await refreshAccessToken()
    if (renewedToken) {
      return sendRequest(renewedToken)
    }
    accessToken = null
    unauthorizedHandler?.()
  }

  return response
}

export async function apiJson<T>(path: string, options: RequestInit = {}, fallbackError = 'Request failed.'): Promise<T> {
  let response: Response
  try {
    response = await apiFetch(path, options)
  } catch {
    throw new ApiRequestError('Unable to reach the server. Please verify the API is running.', 0)
  }

  if (!response.ok) {
    const message = await extractErrorMessage(response, fallbackError)
    throw new ApiRequestError(message, response.status)
  }

  return (await response.json()) as T
}
