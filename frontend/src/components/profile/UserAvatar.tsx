import { useId, useState } from 'react'
import { DEFAULT_AVATAR_ID, getPresetById, resolveEffectiveAvatar } from './avatarPresets.ts'
import type { AnimeAvatarPreset } from './avatarPresets.ts'

export function AnimePortraitSvg({
  preset,
  size = 96,
  fillContainer = false,
  className = '',
}: {
  preset: AnimeAvatarPreset
  size?: number
  fillContainer?: boolean
  className?: string
}) {
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const uid = `clay-${preset.id}-${instanceId}`
  const isLongHair = preset.id === 'hana' || preset.id === 'meera' || preset.id === 'yuki'

  return (
    <svg
      width={fillContainer ? undefined : size}
      height={fillContainer ? undefined : size}
      viewBox="0 0 120 120"
      fill="none"
      aria-label={`${preset.name} clay anime avatar`}
      className={fillContainer ? `h-full w-full ${className}` : className}
    >
      <defs>
        {/* Matte studio clay dome backdrop */}
        <radialGradient id={`${uid}-bg`} cx="35%" cy="28%" r="76%">
          <stop offset="0%" stopColor={preset.bgStart} />
          <stop offset="100%" stopColor={preset.bgEnd} />
        </radialGradient>

        {/* Sculpted clay skin volume */}
        <radialGradient id={`${uid}-skin`} cx="36%" cy="30%" r="72%">
          <stop offset="0%" stopColor="#FFF5EE" />
          <stop offset="45%" stopColor={preset.skin} />
          <stop offset="100%" stopColor="#DDA98D" stopOpacity="0.96" />
        </radialGradient>

        {/* Soft clay hair sculptural gradient */}
        <linearGradient id={`${uid}-hair`} x1="25%" y1="12%" x2="78%" y2="88%">
          <stop offset="0%" stopColor={preset.hair} />
          <stop offset="100%" stopColor={preset.hairShade} />
        </linearGradient>

        {/* Matte polymer outfit clay gradient */}
        <linearGradient id={`${uid}-outfit`} x1="20%" y1="10%" x2="80%" y2="95%">
          <stop offset="0%" stopColor={preset.outfitAccent} stopOpacity="0.45" />
          <stop offset="32%" stopColor={preset.outfit} />
          <stop offset="100%" stopColor={preset.hairShade} />
        </linearGradient>

        {/* Ambient occlusion shadows between clay pieces */}
        <filter id={`${uid}-ao`} x="-14%" y="-14%" width="128%" height="128%">
          <feDropShadow dx="0" dy="3.5" stdDeviation="2.6" floodColor="#1E293B" floodOpacity="0.16" />
        </filter>
        <filter id={`${uid}-soft`} x="-16%" y="-16%" width="132%" height="132%">
          <feDropShadow dx="0" dy="2" stdDeviation="1.6" floodColor="#0F172A" floodOpacity="0.12" />
        </filter>
      </defs>

      {/* Rounded matte clay studio circle + soft recessed rim */}
      <circle cx="60" cy="60" r="60" fill={`url(#${uid}-bg)`} />
      <circle cx="60" cy="60" r="57.5" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="1.5" />
      <circle cx="60" cy="60" r="53" stroke={preset.ring} strokeOpacity="0.16" strokeWidth="1.5" />

      {/* Back clay hair dome */}
      {isLongHair && (
        <path
          d="M25 58c0-22 15.5-38 35-38s35 16 35 38v34c-7 6-17 10-35 10s-28-4-35-10V58z"
          fill={preset.hairShade}
          filter={`url(#${uid}-soft)`}
        />
      )}

      {/* Plump sculpted shoulders & rounded turtleneck/blazer */}
      <g filter={`url(#${uid}-ao)`}>
        <path
          d="M20 118c4-22 20-32 40-32s36 10 40 32H20z"
          fill={`url(#${uid}-outfit)`}
        />
        {/* Sculpted soft clay highlight arc on shoulder */}
        <path
          d="M28 106c5-10 15-15 32-15"
          stroke="#FFFFFF"
          strokeOpacity="0.18"
          strokeWidth="4"
          strokeLinecap="round"
        />
        {/* Soft rounded clay shirt collar & tie/button pin */}
        <path
          d="M46 86c4 9 9 13 14 14 5-1 10-5 14-14-4-2-9-3-14-3s-10 1-14 3z"
          fill="#F8FAFC"
        />
        <rect x="56.5" y="96" width="7" height="15" rx="3.5" fill={preset.outfitAccent} />
      </g>

      {/* Pill-shaped clay neck + chin occlusion */}
      <rect x="51" y="70" width="18" height="20" rx="9" fill={`url(#${uid}-skin)`} />
      <ellipse cx="60" cy="76.5" rx="9" ry="4" fill="#9A5B44" fillOpacity="0.16" />

      {/* Soft rounded clay ears */}
      <g filter={`url(#${uid}-soft)`}>
        <ellipse cx="34.5" cy="57.5" rx="5.2" ry="7.6" fill={`url(#${uid}-skin)`} />
        <ellipse cx="85.5" cy="57.5" rx="5.2" ry="7.6" fill={`url(#${uid}-skin)`} />
      </g>

      {/* Main sculpted clay anime head */}
      <g filter={`url(#${uid}-ao)`}>
        <path
          d="M35.5 47.5c0-15.5 11-24.5 24.5-24.5s24.5 9 24.5 24.5c0 17.5-9.5 30-24.5 31.8-15-1.8-24.5-14.3-24.5-31.8z"
          fill={`url(#${uid}-skin)`}
        />
        {/* Specular clay cheek & forehead sheen */}
        <ellipse cx="48" cy="36" rx="10" ry="5" fill="#FFFFFF" fillOpacity="0.22" />
      </g>

      {/* Soft airbrushed clay cheek tint */}
      <ellipse cx="43.5" cy="61" rx="5.5" ry="2.8" fill="#FB7185" fillOpacity="0.2" />
      <ellipse cx="76.5" cy="61" rx="5.5" ry="2.8" fill="#FB7185" fillOpacity="0.2" />

      {/* Plump clay glossy anime eyes */}
      <g>
        <path d="M41.5 51c2.8-2.8 7.8-2.8 10.6 0" stroke={preset.hairShade} strokeWidth="2.8" strokeLinecap="round" />
        <path d="M67.9 51c2.8-2.8 7.8-2.8 10.6 0" stroke={preset.hairShade} strokeWidth="2.8" strokeLinecap="round" />
        <ellipse cx="47" cy="56.5" rx="4.9" ry="5.5" fill="#FFFFFF" />
        <ellipse cx="73" cy="56.5" rx="4.9" ry="5.5" fill="#FFFFFF" />
        <circle cx="47.4" cy="56.8" r="3.6" fill={preset.eyes} />
        <circle cx="72.6" cy="56.8" r="3.6" fill={preset.eyes} />
        <circle cx="47.4" cy="57.1" r="1.7" fill="#0F172A" />
        <circle cx="72.6" cy="57.1" r="1.7" fill="#0F172A" />
        {/* Crisp double catchlight */}
        <circle cx="48.8" cy="55" r="1.35" fill="#FFFFFF" />
        <circle cx="74" cy="55" r="1.35" fill="#FFFFFF" />
        <circle cx="45.8" cy="58.4" r="0.6" fill="#FFFFFF" fillOpacity="0.85" />
        <circle cx="71" cy="58.4" r="0.6" fill="#FFFFFF" fillOpacity="0.85" />
      </g>

      {/* Rounded clay eyebrows & warm smile */}
      <path d="M41 45.8c3.2-1.8 7.2-1.6 10.4-.2" stroke={preset.hairShade} strokeWidth="2" strokeLinecap="round" />
      <path d="M68.6 45.6c3.2-1.4 7.2-1.6 10.4.2" stroke={preset.hairShade} strokeWidth="2" strokeLinecap="round" />
      <path d="M55.2 68c3 2.4 6.6 2.4 9.6 0" stroke="#A66D5B" strokeWidth="2.2" strokeLinecap="round" />

      {/* Thick rounded clay-frame academic glasses */}
      {preset.hasGlasses && (
        <g filter={`url(#${uid}-soft)`} stroke={preset.hair} strokeWidth="2.2" fill="#FFFFFF" fillOpacity="0.16">
          <rect x="39.2" y="49.5" width="15.8" height="13" rx="5.5" />
          <rect x="65" y="49.5" width="15.8" height="13" rx="5.5" />
          <path d="M55 55.2c2-1.1 8-1.1 10 0" fill="none" />
        </g>
      )}

      {/* Sculpted volumetric clay front bangs & hair cap with soft highlight */}
      <g filter={`url(#${uid}-ao)`}>
        <path
          d="M31 50.5c-1.2-18 11.5-33 29-33 18.5 0 30 15 29 33-2.5-10.5-8.5-16.5-14.8-18.5-1.2 6-5.2 10.2-9.2 12.2-.2-5-2.2-9-5-11.2-3 6-8 10.2-14.2 11.4-.2-5-2.2-8.2-4.4-10.4-4 6-7.4 10.2-10.4 16.5z"
          fill={`url(#${uid}-hair)`}
        />
        {/* Matte clay top-left hair sheen */}
        <path
          d="M38 30c6-7.5 17-10.5 28-8"
          stroke="#FFFFFF"
          strokeOpacity="0.28"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      </g>

      {/* Rounded tactile clay headband */}
      {preset.hasHeadband && (
        <g filter={`url(#${uid}-soft)`}>
          <path
            d="M34 37.5c7-9.5 16.5-14 26-14s19 4.5 26 14"
            stroke={preset.outfitAccent}
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <circle cx="80.5" cy="30" r="3" fill="#FFFFFF" fillOpacity="0.8" />
        </g>
      )}
    </svg>
  )
}

export function UserAvatar({
  profilePictureUrl,
  userId,
  fullName,
  size = 96,
  fillContainer = false,
  className = '',
}: {
  profilePictureUrl: string | null | undefined
  userId?: string
  fullName?: string | null
  size?: number
  fillContainer?: boolean
  className?: string
}) {
  const [imgErrorSrc, setImgErrorSrc] = useState<string | null>(null)
  const resolved = resolveEffectiveAvatar(profilePictureUrl, userId)

  if (resolved.kind === 'custom' && imgErrorSrc !== resolved.src) {
    return (
      <img
        src={resolved.src}
        alt={fullName ? `${fullName} avatar` : 'User avatar'}
        width={fillContainer ? undefined : size}
        height={fillContainer ? undefined : size}
        onError={() => setImgErrorSrc(resolved.src)}
        style={fillContainer ? undefined : { width: size, height: size }}
        className={`rounded-full object-cover ${fillContainer ? 'h-full w-full' : ''} ${className}`}
      />
    )
  }

  return (
    <AnimePortraitSvg
      preset={resolved.kind === 'preset' ? resolved.preset : getPresetById(DEFAULT_AVATAR_ID)}
      size={size}
      fillContainer={fillContainer}
      className={`rounded-full ${className}`}
    />
  )
}
