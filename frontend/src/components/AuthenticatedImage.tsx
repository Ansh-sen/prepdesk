import { useEffect, useState } from 'react'
import { fetchAssetObjectUrl } from '../api/documents.ts'

export function AuthenticatedImage({
  src,
  alt,
  className = '',
}: {
  src: string
  alt: string
  className?: string
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    let createdUrl: string | null = null

    fetchAssetObjectUrl(src)
      .then((url) => {
        createdUrl = url
        if (active) {
          setObjectUrl(url)
        } else {
          URL.revokeObjectURL(url)
        }
      })
      .catch(() => {
        if (active) setFailed(true)
      })

    return () => {
      active = false
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl)
      }
    }
  }, [src])

  if (failed) {
    return (
      <div
        className="rounded-lg border px-3 py-2 text-xs"
        style={{
          borderColor: 'var(--pd-warning-border)',
          backgroundColor: 'var(--pd-warning-soft)',
          color: 'var(--pd-warning-ink)',
        }}
      >
        Image preview unavailable
      </div>
    )
  }
  if (!objectUrl) {
    return (
      <div
        className="pd-skeleton h-24 w-48 rounded-lg"
        style={{ backgroundColor: 'var(--pd-surface-2)' }}
      />
    )
  }
  return (
    <img
      src={objectUrl}
      alt={alt}
      className={className}
      style={{ backgroundColor: '#FFFFFF' }}
    />
  )
}
