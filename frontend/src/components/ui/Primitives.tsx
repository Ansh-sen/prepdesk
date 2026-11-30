import { useEffect } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { InfoIcon } from './Icons.tsx'

export type SemanticTone = 'primary' | 'violet' | 'success' | 'warning' | 'error' | 'info' | 'neutral'

const TONE_BADGE_STYLES: Record<SemanticTone, { backgroundColor: string; borderColor: string; color: string }> = {
  primary: {
    backgroundColor: 'var(--pd-primary-soft)',
    borderColor: 'var(--pd-primary-soft-border)',
    color: 'var(--pd-primary-ink)',
  },
  violet: {
    backgroundColor: 'var(--pd-accent-soft)',
    borderColor: 'var(--pd-accent-border)',
    color: 'var(--pd-accent-ink)',
  },
  success: {
    backgroundColor: 'var(--pd-success-soft)',
    borderColor: 'var(--pd-success-border)',
    color: 'var(--pd-success-ink)',
  },
  warning: {
    backgroundColor: 'var(--pd-warning-soft)',
    borderColor: 'var(--pd-warning-border)',
    color: 'var(--pd-warning-ink)',
  },
  error: {
    backgroundColor: 'var(--pd-error-soft)',
    borderColor: 'var(--pd-error-border)',
    color: 'var(--pd-error-ink)',
  },
  info: {
    backgroundColor: 'var(--pd-info-soft)',
    borderColor: 'var(--pd-info-border)',
    color: 'var(--pd-info-ink)',
  },
  neutral: {
    backgroundColor: 'var(--pd-surface-2)',
    borderColor: 'var(--pd-border)',
    color: 'var(--pd-text-muted)',
  },
}

const PROGRESS_FILL_COLOR: Record<SemanticTone, string> = {
  primary: 'var(--pd-primary)',
  violet: 'var(--pd-accent)',
  success: 'var(--pd-success)',
  warning: 'var(--pd-warning)',
  error: 'var(--pd-error)',
  info: 'var(--pd-info)',
  neutral: 'var(--pd-text-muted)',
}

export function Badge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: ReactNode
  tone?: SemanticTone
  className?: string
}) {
  return (
    <span
      style={TONE_BADGE_STYLES[tone]}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold leading-tight ${className}`}
    >
      {children}
    </span>
  )
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'subtle' | 'violet' | 'danger'
  size?: 'sm' | 'md' | 'lg'
}) {
  const variantCls = {
    primary: 'pd-btn-primary',
    secondary: 'pd-btn-secondary',
    subtle: 'pd-btn-subtle',
    violet: 'pd-btn-violet',
    danger: 'pd-btn-danger',
  }[variant]

  const sizeCls = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2 text-xs sm:text-sm',
    lg: 'px-5 py-2.5 text-sm',
  }[size]

  return (
    <button className={`pd-btn ${variantCls} ${sizeCls} ${className}`} {...rest}>
      {children}
    </button>
  )
}

export function Card({
  children,
  className = '',
  panel = false,
  animate = false,
}: {
  children: ReactNode
  className?: string
  panel?: boolean
  animate?: boolean
}) {
  return (
    <div className={`${panel ? 'pd-surface-panel' : 'pd-surface'} ${animate ? 'pd-card-enter' : ''} ${className}`}>
      {children}
    </div>
  )
}

export function StatCard({
  label,
  value,
  sublabel,
  tone = 'neutral',
  tooltip,
}: {
  label: string
  value: string | number
  sublabel?: string
  tone?: SemanticTone
  tooltip?: string
}) {
  const accentColor = PROGRESS_FILL_COLOR[tone]
  return (
    <div
      className="pd-surface pd-card-enter flex flex-col justify-between p-4"
      style={{ borderTop: `3px solid ${tone === 'neutral' ? 'var(--pd-border)' : accentColor}` }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium" style={{ color: 'var(--pd-text-muted)' }}>
          {label}
        </span>
        {tooltip && <InfoTooltip content={tooltip} />}
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2">
        <span className="text-2xl font-bold tracking-tight tabular-nums" style={{ color: 'var(--pd-text)' }}>
          {value}
        </span>
        {sublabel && (
          <span className="text-xs font-medium" style={{ color: 'var(--pd-text-muted)' }}>
            {sublabel}
          </span>
        )}
      </div>
    </div>
  )
}

export function ProgressBar({
  value,
  max = 100,
  tone = 'primary',
  height = '8px',
  label,
}: {
  value: number
  max?: number
  tone?: SemanticTone
  height?: string
  label?: string
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className="w-full overflow-hidden rounded-full"
      style={{ height, backgroundColor: 'var(--pd-surface-2)' }}
    >
      <div
        className="pd-progress-fill h-full rounded-full"
        style={{ width: `${pct}%`, backgroundColor: PROGRESS_FILL_COLOR[tone] }}
      />
    </div>
  )
}

export function AlertBanner({
  tone = 'info',
  role,
  children,
  action,
  className = '',
}: {
  tone?: SemanticTone
  role?: 'alert' | 'status'
  children: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div
      role={role}
      style={TONE_BADGE_STYLES[tone]}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm ${className}`}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

export function InfoTooltip({ content, label = 'More details' }: { content: string; label?: string }) {
  return (
    <span className="pd-tooltip-wrap">
      <button
        type="button"
        aria-label={label}
        className="inline-flex h-5 w-5 cursor-help items-center justify-center rounded-full"
        style={{ color: 'var(--pd-text-muted)' }}
      >
        <InfoIcon className="h-3.5 w-3.5" />
      </button>
      <span role="tooltip" className="pd-tooltip-box">
        {content}
      </span>
    </span>
  )
}

export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: Array<{ value: T; label: string }>
  value: T
  onChange: (value: T) => void
  ariaLabel?: string
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex flex-wrap gap-1 rounded-xl p-1"
      style={{ backgroundColor: 'var(--pd-surface-2)', border: '1px solid var(--pd-border)' }}
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            style={
              active
                ? {
                    backgroundColor: 'var(--pd-surface)',
                    color: 'var(--pd-primary-ink)',
                    boxShadow: 'var(--pd-shadow-sm)',
                  }
                : { color: 'var(--pd-text-muted)' }
            }
            className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

export function ModalShell({
  open,
  onClose,
  maxWidth = 'max-w-xl',
  children,
  labelledBy,
}: {
  open: boolean
  onClose?: () => void
  maxWidth?: string
  children: ReactNode
  labelledBy?: string
}) {
  useEffect(() => {
    if (!open || !onClose) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      className="pd-backdrop-enter fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--pd-backdrop)' }}
      onClick={(e) => {
        if (onClose && e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={`pd-surface-panel pd-modal-enter w-full ${maxWidth} max-h-[90vh] overflow-y-auto p-6`}
        style={{ boxShadow: 'var(--pd-shadow-md)' }}
      >
        {children}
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
      className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-8 text-center"
      style={{ borderColor: 'var(--pd-border)', backgroundColor: 'var(--pd-surface-2)' }}
    >
      {icon && (
        <div
          className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl"
          style={{ backgroundColor: 'var(--pd-primary-soft)', color: 'var(--pd-primary-ink)' }}
        >
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
        {title}
      </p>
      <p className="mt-1 max-w-md text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function LoadingState({ message, rows = 3 }: { message: string; rows?: number }) {
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
      <div className="pd-surface p-6 space-y-3">
        <p className="text-sm font-medium" style={{ color: 'var(--pd-text-muted)' }}>
          {message}
        </p>
        <div className="space-y-2.5">
          {Array.from({ length: rows }).map((_, i) => (
            <div
              key={i}
              className="pd-skeleton h-10 rounded-lg"
              style={{ backgroundColor: 'var(--pd-surface-2)' }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
