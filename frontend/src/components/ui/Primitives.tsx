import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react'
import { useEffect } from 'react'
import { CloseIcon, InfoIcon } from './Icons.tsx'

export type Tone = 'neutral' | 'primary' | 'violet' | 'success' | 'warning' | 'error' | 'info'
export type SemanticTone = Tone

const BAR_COLOR_MAP: Record<Tone, string> = {
  neutral: 'var(--pd-text-muted)',
  primary: 'var(--pd-primary)',
  violet: 'var(--pd-accent)',
  success: 'var(--pd-success)',
  warning: 'var(--pd-warning)',
  error: 'var(--pd-error)',
  info: 'var(--pd-info)',
}

const STAT_VALUE_COLOR_MAP: Record<Tone, string> = {
  neutral: 'var(--pd-text)',
  primary: 'var(--pd-primary-ink)',
  violet: 'var(--pd-accent-ink)',
  success: 'var(--pd-success-ink)',
  warning: 'var(--pd-warning-ink)',
  error: 'var(--pd-error-ink)',
  info: 'var(--pd-info-ink)',
}

const TONE_MAP: Record<Tone, { bg: string; border: string; text: string }> = {
  neutral: {
    bg: 'var(--pd-surface-2)',
    border: 'var(--pd-border)',
    text: 'var(--pd-text-muted)',
  },
  primary: {
    bg: 'var(--pd-primary-soft)',
    border: 'var(--pd-primary-soft-border)',
    text: 'var(--pd-primary-ink)',
  },
  violet: {
    bg: 'var(--pd-accent-soft)',
    border: 'var(--pd-accent-border)',
    text: 'var(--pd-accent-ink)',
  },
  success: {
    bg: 'var(--pd-success-soft)',
    border: 'var(--pd-success-border)',
    text: 'var(--pd-success-ink)',
  },
  warning: {
    bg: 'var(--pd-warning-soft)',
    border: 'var(--pd-warning-border)',
    text: 'var(--pd-warning-ink)',
  },
  error: {
    bg: 'var(--pd-error-soft)',
    border: 'var(--pd-error-border)',
    text: 'var(--pd-error-ink)',
  },
  info: {
    bg: 'var(--pd-info-soft)',
    border: 'var(--pd-info-border)',
    text: 'var(--pd-info-ink)',
  },
}

export function Badge({
  tone = 'neutral',
  children,
  className = '',
  style,
}: {
  tone?: Tone
  children: ReactNode
  className?: string
  style?: CSSProperties
}) {
  const palette = TONE_MAP[tone]
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight ${className}`}
      style={{
        backgroundColor: palette.bg,
        borderColor: palette.border,
        color: palette.text,
        ...style,
      }}
    >
      {children}
    </span>
  )
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'subtle' | 'violet' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  pill?: boolean
}

export function Button({
  variant = 'primary',
  size = 'md',
  pill = false,
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const variantClass =
    variant === 'primary'
      ? 'pd-btn-primary'
      : variant === 'secondary'
        ? 'pd-btn-secondary'
        : variant === 'subtle'
          ? 'pd-btn-subtle'
          : variant === 'violet'
            ? 'pd-btn-violet'
            : 'pd-btn-danger'

  const sizeClass =
    size === 'sm'
      ? 'min-h-[38px] px-3.5 py-1.5 text-xs'
      : size === 'lg'
        ? 'min-h-[46px] px-5 py-2.5 text-sm'
        : 'min-h-[42px] px-4 py-2 text-xs sm:text-sm'

  return (
    <button
      className={`pd-btn ${variantClass} ${sizeClass} ${pill ? 'rounded-full' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="pd-ios-switch disabled:opacity-50"
    >
      <span className="pd-ios-switch-thumb" aria-hidden="true" />
    </button>
  )
}

export function Card({
  children,
  className = '',
  panel = false,
  interactive = false,
  style,
}: {
  children: ReactNode
  className?: string
  panel?: boolean
  interactive?: boolean
  style?: CSSProperties
}) {
  return (
    <div
      className={`${panel ? 'pd-surface-panel' : 'pd-surface'} ${interactive ? 'pd-ios-interactive' : ''} ${className}`}
      style={style}
    >
      {children}
    </div>
  )
}

export function StatCard({
  label,
  value,
  hint,
  sublabel,
  tooltip,
  tone,
  valueColor,
  accentColor,
  className = '',
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  sublabel?: ReactNode
  tooltip?: string
  tone?: Tone
  valueColor?: string
  accentColor?: string
  className?: string
}) {
  const dotColor = accentColor ?? (tone && tone !== 'neutral' ? BAR_COLOR_MAP[tone] : undefined)
  const resolvedValueColor = valueColor ?? (tone ? STAT_VALUE_COLOR_MAP[tone] : 'var(--pd-text)')
  const resolvedHint = hint ?? sublabel

  return (
    <div className={`pd-ios-surface p-3.5 sm:p-4 flex flex-col justify-between ${className}`}>
      <div className="flex items-start justify-between gap-2">
        <span
          className="inline-flex items-center gap-1.5 text-xs font-medium leading-snug"
          style={{ color: 'var(--pd-text-muted)' }}
        >
          {dotColor && (
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: dotColor }}
            />
          )}
          <span>{label}</span>
        </span>
        {tooltip && <InfoTooltip text={tooltip} label={label} />}
      </div>
      <div
        className="mt-2 text-xl font-bold tracking-tight tabular-nums sm:text-2xl"
        style={{ color: resolvedValueColor }}
      >
        {value}
      </div>
      {resolvedHint && (
        <div className="mt-1 text-[11px] leading-snug" style={{ color: 'var(--pd-text-muted)' }}>
          {resolvedHint}
        </div>
      )}
    </div>
  )
}

export function ProgressBar({
  value,
  max = 100,
  tone = 'primary',
  color,
  trackColor = 'var(--pd-surface-2)',
  height = 8,
  label,
}: {
  value: number
  max?: number
  tone?: Tone
  color?: string
  trackColor?: string
  height?: number | string
  label?: string
}) {
  const safeMax = max > 0 ? max : 100
  const pct = Math.max(0, Math.min(100, (value / safeMax) * 100))
  const resolvedColor = color ?? BAR_COLOR_MAP[tone]
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={Math.round(value)}
      className="w-full overflow-hidden rounded-full"
      style={{ height, backgroundColor: trackColor }}
    >
      <div
        className="pd-progress-fill h-full rounded-full"
        style={{ width: `${pct}%`, backgroundColor: resolvedColor }}
      />
    </div>
  )
}

export function AlertBanner({
  tone = 'info',
  children,
  action,
  role,
}: {
  tone?: 'info' | 'success' | 'warning' | 'error'
  children: ReactNode
  action?: ReactNode
  role?: 'alert' | 'status'
}) {
  const palette = TONE_MAP[tone]
  return (
    <div
      role={role}
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs leading-relaxed sm:text-sm"
      style={{
        backgroundColor: palette.bg,
        borderColor: palette.border,
        color: palette.text,
      }}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

export function InfoTooltip({
  text,
  content,
  label = 'More information',
}: {
  text?: string
  content?: string
  label?: string
}) {
  const resolved = text ?? content ?? ''
  return (
    <span className="pd-tooltip-wrap">
      <button
        type="button"
        aria-label={label}
        className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full transition-colors hover:opacity-80"
        style={{ color: 'var(--pd-text-muted)' }}
      >
        <InfoIcon className="h-3.5 w-3.5" />
      </button>
      <span role="tooltip" className="pd-tooltip-box font-normal">
        {resolved}
      </span>
    </span>
  )
}

export function SegmentedTabs<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  fullWidth = false,
}: {
  value: T
  onChange: (next: T) => void
  options: Array<{ value: T; label: string; count?: number }>
  ariaLabel?: string
  fullWidth?: boolean
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`pd-ios-pill-track inline-flex max-w-full items-center gap-1 overflow-x-auto pd-no-scrollbar ${
        fullWidth ? 'w-full' : ''
      }`}
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`cursor-pointer whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-semibold transition-all ${
              fullWidth ? 'flex-1 text-center' : ''
            }`}
            style={
              active
                ? {
                    backgroundColor: 'var(--pd-surface)',
                    color: 'var(--pd-text)',
                    boxShadow: 'var(--pd-shadow-sm)',
                  }
                : {
                    backgroundColor: 'transparent',
                    color: 'var(--pd-text-muted)',
                  }
            }
          >
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span
                className="ml-1.5 inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums"
                style={{
                  backgroundColor: active ? 'var(--pd-primary-soft)' : 'var(--pd-border)',
                  color: active ? 'var(--pd-primary-ink)' : 'var(--pd-text-muted)',
                }}
              >
                {opt.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export function ModalShell({
  open,
  onClose,
  children,
  maxWidth = 'max-w-2xl',
  labelledBy,
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
  maxWidth?: string
  labelledBy?: string
}) {
  useEffect(() => {
    if (!open) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      className="pd-backdrop-enter fixed inset-0 z-50 flex items-end justify-center p-0 backdrop-blur-md sm:items-center sm:p-4"
      style={{ backgroundColor: 'var(--pd-backdrop)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={`pd-modal-enter pd-surface-panel relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-b-none rounded-t-[28px] sm:max-h-[88vh] sm:rounded-[24px] ${maxWidth}`}
      >
        <div className="shrink-0 pt-2.5 pb-1 sm:hidden">
          <div className="pd-sheet-handle" />
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="absolute right-3.5 top-3.5 z-10 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border transition-colors hover:opacity-85"
          style={{
            backgroundColor: 'var(--pd-surface-2)',
            borderColor: 'var(--pd-border)',
            color: 'var(--pd-text-muted)',
          }}
        >
          <CloseIcon className="h-4 w-4" />
        </button>
        <div className="overflow-y-auto px-5 pb-6 pt-4 sm:p-6">
          {children}
        </div>
      </div>
    </div>
  )
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string
  description: string
  action?: ReactNode
  icon?: ReactNode
}) {
  return (
    <div
      className="rounded-[20px] border border-dashed px-6 py-10 text-center"
      style={{ borderColor: 'var(--pd-border)', backgroundColor: 'var(--pd-surface-2)' }}
    >
      {icon && (
        <div
          className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border"
          style={{
            backgroundColor: 'var(--pd-surface)',
            borderColor: 'var(--pd-border)',
            color: 'var(--pd-primary-ink)',
          }}
        >
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
        {title}
      </p>
      <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
        {description}
      </p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}

export function LoadingState({
  message = 'Loading...',
  rows = 3,
}: {
  message?: string
  rows?: number
}) {
  return (
    <div className="pd-ios-surface p-6 space-y-4">
      <div className="flex items-center gap-3">
        <span
          className="h-2.5 w-2.5 animate-pulse rounded-full"
          style={{ backgroundColor: 'var(--pd-primary)' }}
        />
        <p className="text-xs font-semibold" style={{ color: 'var(--pd-text-muted)' }}>
          {message}
        </p>
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="pd-skeleton h-10 rounded-2xl"
            style={{ width: i === rows - 1 ? '72%' : '100%' }}
          />
        ))}
      </div>
    </div>
  )
}
