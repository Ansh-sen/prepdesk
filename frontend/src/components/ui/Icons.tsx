import { useId } from 'react'
import type { SVGProps } from 'react'

export function PrepdeskLogo({ size, className = 'h-7 w-7' }: { size?: number; className?: string }) {
  const gradId = useId()
  return (
    <svg
      viewBox="0 0 36 36"
      width={size}
      height={size}
      style={size ? { width: size, height: size } : undefined}
      fill="none"
      className={size ? undefined : className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="3" y1="3" x2="33" y2="33" gradientUnits="userSpaceOnUse">
          <stop stopColor="#635BFF" />
          <stop offset="1" stopColor="#8B5CF6" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="32" height="32" rx="10" fill={`url(#${gradId})`} />
      <path
        d="M11 10.5C11 9.67 11.67 9 12.5 9H18.5C21.54 9 24 11.24 24 14C24 16.76 21.54 19 18.5 19H14V26.5C14 27.05 13.55 27.5 13 27.5H12C11.45 27.5 11 27.05 11 26.5V10.5Z"
        fill="#FFFFFF"
      />
      <circle cx="24" cy="24.5" r="3" fill="#38BDF8" />
    </svg>
  )
}

export function SunIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" {...props}>
      <circle cx="10" cy="10" r="3.5" />
      <path d="M10 2.5v1.8M10 15.7v1.8M2.5 10h1.8M15.7 10h1.8M4.7 4.7l1.3 1.3M14 14l1.3 1.3M15.3 4.7 14 6M6 14l-1.3 1.3" strokeLinecap="round" />
    </svg>
  )
}

export function MoonIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" {...props}>
      <path
        d="M15.9 12.6A6.5 6.5 0 0 1 7.4 4.1a6.5 6.5 0 1 0 8.5 8.5Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function MenuIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" {...props}>
      <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" strokeLinecap="round" />
    </svg>
  )
}

export function CloseIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" {...props}>
      <path d="M5 5l10 10M15 5 5 15" strokeLinecap="round" />
    </svg>
  )
}

export function SparkleIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true" {...props}>
      <path
        d="M10 2.5 11.7 7.3 16.5 9l-4.8 1.7L10 15.5l-1.7-4.8L3.5 9l4.8-1.7L10 2.5Z"
        strokeLinejoin="round"
      />
      <path d="M15.5 3.5v2M14.5 4.5h2" strokeLinecap="round" />
    </svg>
  )
}

export function CheckCircleIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" {...props}>
      <circle cx="10" cy="10" r="7.5" />
      <path d="m7 10.2 2.1 2.1 4-4.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function InfoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" {...props}>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 9.2v4.3" strokeLinecap="round" />
      <circle cx="10" cy="6.6" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function HomeIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <path
        d="M3.2 9.2 10 3.5l6.8 5.7v6.6a1.2 1.2 0 0 1-1.2 1.2H12v-4.2a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1V17H4.4a1.2 1.2 0 0 1-1.2-1.2V9.2Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function DocumentStackIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <path
        d="M5.5 4.2h6.8l3 3v8.6a1.2 1.2 0 0 1-1.2 1.2H5.5a1.2 1.2 0 0 1-1.2-1.2V5.4a1.2 1.2 0 0 1 1.2-1.2Z"
        strokeLinejoin="round"
      />
      <path d="M12.2 4.3v3h3" strokeLinejoin="round" />
      <path d="M7.2 10.4h5.6M7.2 13.4h4.1" strokeLinecap="round" />
    </svg>
  )
}

export function BookPracticeIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <path
        d="M3.5 4.8A2 2 0 0 1 5.5 3.8H9.5v12.4H5.5a2 2 0 0 0-2 1.5V4.8Zm13 0a2 2 0 0 0-2-1H10.5v12.4h4a2 2 0 0 1 2 1.5V4.8Z"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function TimerExamIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <circle cx="10" cy="11" r="6" />
      <path d="M10 8v3.2l2.2 1.3M8 2.8h4M10 2.8v2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function ChartBarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <path d="M3.5 16.5h13" strokeLinecap="round" />
      <rect x="4.8" y="10.2" width="2.4" height="4.8" rx="0.8" />
      <rect x="8.8" y="6.2" width="2.4" height="8.8" rx="0.8" />
      <rect x="12.8" y="8.2" width="2.4" height="6.8" rx="0.8" />
    </svg>
  )
}

export function BuildingDeskIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <path
        d="M3.5 17h13M5 17V4.5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1V17M8.2 7h1.4m1.8 0h1.4M8.2 10h1.4m1.8 0h1.4M9 17v-3.5h2V17"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function ChevronRightIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" {...props}>
      <path d="m7.5 4.8 5 5.2-5 5.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function TrendLineIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" {...props}>
      <path d="m3.5 13.5 4.2-4.2 3 2.8 5.8-5.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 6.3h3.5v3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function UploadCloudIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <path
        d="M6.5 14.8H5.2a3.2 3.2 0 0 1-.4-6.38A4.8 4.8 0 0 1 14 7.4a3.4 3.4 0 0 1 1.3 6.56"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M10 16.5V9.5m0 0-2.4 2.4M10 9.5l2.4 2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function SearchIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" {...props}>
      <circle cx="9" cy="9" r="5.5" />
      <path d="m13.2 13.2 3.3 3.3" strokeLinecap="round" />
    </svg>
  )
}

export function LockIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <rect x="4.5" y="9" width="11" height="7.5" rx="2" />
      <path d="M7 9V6.8a3 3 0 0 1 6 0V9" strokeLinecap="round" />
    </svg>
  )
}

export function MailIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <rect x="3" y="4.8" width="14" height="10.4" rx="2" />
      <path d="m3.8 6 6.2 4.6L16.2 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function ShieldCheckIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <path
        d="M10 2.8 15.8 5v4.5c0 3.7-2.4 6.6-5.8 7.8-3.4-1.2-5.8-4.1-5.8-7.8V5L10 2.8Z"
        strokeLinejoin="round"
      />
      <path d="m7.6 10.1 1.7 1.7 3.3-3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function AlertTriangleIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <path
        d="M8.7 3.8 2.9 14a1.4 1.4 0 0 0 1.2 2.1h11.8a1.4 1.4 0 0 0 1.2-2.1L11.3 3.8a1.5 1.5 0 0 0-2.6 0Z"
        strokeLinejoin="round"
      />
      <path d="M10 7.6v3.6" strokeLinecap="round" />
      <circle cx="10" cy="13.5" r="0.75" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function SlidersIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <path d="M3.5 5.5h3m3 0h7M3.5 10h9m3 0h1M3.5 14.5h5m3 0h5" strokeLinecap="round" />
      <circle cx="8" cy="5.5" r="1.5" />
      <circle cx="14" cy="10" r="1.5" />
      <circle cx="10" cy="14.5" r="1.5" />
    </svg>
  )
}

export function ClockIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <circle cx="10" cy="10" r="7.2" />
      <path d="M10 6.2v4.1l2.7 1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function UsersIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <circle cx="7.5" cy="7" r="2.7" />
      <path d="M3.2 15.8c.4-2.4 2.1-3.8 4.3-3.8s3.9 1.4 4.3 3.8" strokeLinecap="round" />
      <circle cx="13.6" cy="7.6" r="2.1" />
      <path d="M13.5 12.2c1.6.2 2.9 1.3 3.3 3.3" strokeLinecap="round" />
    </svg>
  )
}

export function FlagIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" {...props}>
      <path d="M4.5 17V3.8m0 0h9.3l-1.6 3.1 1.6 3.1H4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function PlusIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" {...props}>
      <path d="M10 4.2v11.6M4.2 10h11.6" strokeLinecap="round" />
    </svg>
  )
}

export function ArrowLeftIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" {...props}>
      <path d="M15.5 10H4.8m0 0 4.2-4.2M4.8 10l4.2 4.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function ArrowRightIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" {...props}>
      <path d="M4.5 10h10.7m0 0L11 5.8M15.2 10 11 14.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
