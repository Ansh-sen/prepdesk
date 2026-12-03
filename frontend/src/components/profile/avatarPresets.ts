export type AnimeAvatarId = 'akira' | 'hana' | 'ren' | 'meera' | 'arjun' | 'yuki'

export type AnimeAvatarPreset = {
  id: AnimeAvatarId
  name: string
  taglineHi: string
  taglineEn: string
  bgStart: string
  bgEnd: string
  ring: string
  hair: string
  hairShade: string
  skin: string
  outfit: string
  outfitAccent: string
  eyes: string
  hasGlasses?: boolean
  hasHeadband?: boolean
}

export const ANIME_AVATAR_PRESETS: AnimeAvatarPreset[] = [
  {
    id: 'akira',
    name: 'Akira',
    taglineHi: 'रणनीति व विश्लेषण',
    taglineEn: 'Strategist',
    bgStart: '#F7F8FC',
    bgEnd: '#E6E8FA',
    ring: '#635BFF',
    hair: '#1E293B',
    hairShade: '#111827',
    skin: '#FAD9C6',
    outfit: '#2C3357',
    outfitAccent: '#818CF8',
    eyes: '#635BFF',
    hasGlasses: true,
  },
  {
    id: 'hana',
    name: 'Hana',
    taglineHi: 'साहित्य व भाषा',
    taglineEn: 'Scholar',
    bgStart: '#F7F5FD',
    bgEnd: '#ECE6FA',
    ring: '#8B5CF6',
    hair: '#442C59',
    hairShade: '#2C1B3B',
    skin: '#FCE0CF',
    outfit: '#5B438A',
    outfitAccent: '#C4B5FD',
    eyes: '#8B5CF6',
    hasHeadband: true,
  },
  {
    id: 'ren',
    name: 'Ren',
    taglineHi: 'विज्ञान व तर्क',
    taglineEn: 'Analyst',
    bgStart: '#F2F7FD',
    bgEnd: '#DFEBF8',
    ring: '#38BDF8',
    hair: '#1B283C',
    hairShade: '#0B1220',
    skin: '#F9D9C4',
    outfit: '#1E3A5F',
    outfitAccent: '#38BDF8',
    eyes: '#38BDF8',
  },
  {
    id: 'meera',
    name: 'Meera',
    taglineHi: 'निरंतर अभ्यास',
    taglineEn: 'Focused',
    bgStart: '#F6F7FC',
    bgEnd: '#E5E7F5',
    ring: '#635BFF',
    hair: '#2E2A3B',
    hairShade: '#1A1724',
    skin: '#F0C4A8',
    outfit: '#3D4270',
    outfitAccent: '#A5B4FC',
    eyes: '#635BFF',
    hasGlasses: true,
  },
  {
    id: 'arjun',
    name: 'Arjun',
    taglineHi: 'समयबद्ध परीक्षा',
    taglineEn: 'Challenger',
    bgStart: '#F5F6FB',
    bgEnd: '#E3E6F4',
    ring: '#818CF8',
    hair: '#272E42',
    hairShade: '#151F32',
    skin: '#ECC0A0',
    outfit: '#26324A',
    outfitAccent: '#818CF8',
    eyes: '#635BFF',
  },
  {
    id: 'yuki',
    name: 'Yuki',
    taglineHi: 'गहन अध्ययन',
    taglineEn: 'Night Owl',
    bgStart: '#F3F7FC',
    bgEnd: '#E2ECFA',
    ring: '#38BDF8',
    hair: '#334155',
    hairShade: '#151F32',
    skin: '#FDE2D5',
    outfit: '#242E4C',
    outfitAccent: '#38BDF8',
    eyes: '#818CF8',
    hasHeadband: true,
  },
]

const CUSTOM_AVATAR_STORAGE_PREFIX = 'prepdesk_avatar_custom_'
export const CUSTOM_LOCAL_MARKER = 'custom:local'
export const DEFAULT_AVATAR_ID: AnimeAvatarId = 'akira'

export function parsePresetId(value: string | null | undefined): AnimeAvatarId | null {
  if (!value || !value.startsWith('preset:')) return null
  const rawId = value.slice('preset:'.length)
  const found = ANIME_AVATAR_PRESETS.find((p) => p.id === rawId)
  return found ? found.id : null
}

export function getPresetById(id: AnimeAvatarId): AnimeAvatarPreset {
  return ANIME_AVATAR_PRESETS.find((p) => p.id === id) ?? ANIME_AVATAR_PRESETS[0]
}

export function loadCustomLocalAvatar(userId: string): string | null {
  try {
    return window.localStorage.getItem(`${CUSTOM_AVATAR_STORAGE_PREFIX}${userId}`)
  } catch {
    return null
  }
}

export function saveCustomLocalAvatar(userId: string, dataUrl: string): void {
  try {
    window.localStorage.setItem(`${CUSTOM_AVATAR_STORAGE_PREFIX}${userId}`, dataUrl)
  } catch {
    // Ignore storage quota / security restrictions gracefully
  }
}

export function clearCustomLocalAvatar(userId: string): void {
  try {
    window.localStorage.removeItem(`${CUSTOM_AVATAR_STORAGE_PREFIX}${userId}`)
  } catch {
    // Ignore
  }
}

export function resolveEffectiveAvatar(
  profilePictureUrl: string | null | undefined,
  userId?: string,
): { kind: 'custom'; src: string } | { kind: 'preset'; preset: AnimeAvatarPreset } {
  if (profilePictureUrl) {
    if (profilePictureUrl === CUSTOM_LOCAL_MARKER && userId) {
      const localData = loadCustomLocalAvatar(userId)
      if (localData) return { kind: 'custom', src: localData }
    } else if (
      profilePictureUrl.startsWith('data:image/') ||
      profilePictureUrl.startsWith('https://') ||
      profilePictureUrl.startsWith('http://')
    ) {
      return { kind: 'custom', src: profilePictureUrl }
    } else {
      const presetId = parsePresetId(profilePictureUrl)
      if (presetId) return { kind: 'preset', preset: getPresetById(presetId) }
    }
  }
  return { kind: 'preset', preset: getPresetById(DEFAULT_AVATAR_ID) }
}

export async function resizeImageFileToAvatarDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a PNG, JPG, or WebP image file.')
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Avatar image must be smaller than 8 MB.')
  }

  const bitmapUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Unable to read image file.'))
      el.src = bitmapUrl
    })

    const size = 160
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Image processing unavailable in this browser.')

    const minDim = Math.min(img.width, img.height)
    const sx = Math.max(0, (img.width - minDim) / 2)
    const sy = Math.max(0, (img.height - minDim) / 2)
    ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size)

    const webp = canvas.toDataURL('image/webp', 0.8)
    if (webp.startsWith('data:image/webp')) {
      return webp
    }
    return canvas.toDataURL('image/jpeg', 0.82)
  } finally {
    URL.revokeObjectURL(bitmapUrl)
  }
}
