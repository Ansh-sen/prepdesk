import { useCallback, useEffect, useRef, useState } from 'react'
import type { DragEvent, FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  deleteDocument,
  listDocuments,
  retryDocumentProcessing,
  uploadDocument,
} from '../api/documents.ts'
import type { DocumentSummary } from '../api/documents.ts'
import { useAuth } from '../auth/context.ts'
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  LoadingState,
  ProgressBar,
} from '../components/ui/Primitives.tsx'
import type { SemanticTone } from '../components/ui/Primitives.tsx'
import {
  DocumentStackIcon,
  UploadCloudIcon,
} from '../components/ui/Icons.tsx'

const MAX_MB = 25

function formatFileSize(bytes: number | null): string {
  if (bytes == null) return '-'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function statusBadgeTone(status: string): SemanticTone {
  switch (status) {
    case 'published':
    case 'ready':
    case 'verified':
      return 'success'
    case 'needs_review':
    case 'review_required':
      return 'warning'
    case 'processing':
    case 'uploaded':
    case 'queued':
      return 'info'
    case 'failed':
      return 'error'
    default:
      return 'neutral'
  }
}

export function DocumentsDashboardPage({
  workspace = 'student',
  institutionId = null,
  institutionName = null,
}: {
  workspace?: 'student' | 'institute'
  institutionId?: string | null
  institutionName?: string | null
} = {}) {
  const { language } = useAuth()
  const navigate = useNavigate()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const apiPrefix = workspace === 'institute' ? '/api/v1/institute/documents' : '/api/v1/documents'
  const detailBase = workspace === 'institute' ? '/institute/documents' : '/student/papers'

  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [loadingList, setLoadingList] = useState(true)
  const [listError, setListError] = useState('')

  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [title, setTitle] = useState('')
  const [examName, setExamName] = useState('')
  const [examYear, setExamYear] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadError, setUploadError] = useState('')

  const isHi = language === 'hi'

  const refreshDocuments = useCallback(async () => {
    try {
      const data = await listDocuments(apiPrefix, institutionId)
      setDocuments(data.items)
      setListError('')
    } catch (issue) {
      setListError(issue instanceof Error ? issue.message : 'Unable to load documents.')
    } finally {
      setLoadingList(false)
    }
  }, [apiPrefix, institutionId])

  useEffect(() => {
    let active = true
    listDocuments(apiPrefix, institutionId)
      .then((data) => {
        if (!active) return
        setDocuments(data.items)
        setListError('')
      })
      .catch((issue: unknown) => {
        if (!active) return
        setListError(issue instanceof Error ? issue.message : 'Unable to load documents.')
      })
      .finally(() => {
        if (active) setLoadingList(false)
      })
    return () => {
      active = false
    }
  }, [apiPrefix, institutionId])

  // Refresh list gently if any document is actively queued/processing
  useEffect(() => {
    const hasActive = documents.some((doc) =>
      ['uploaded', 'processing', 'queued'].includes(doc.latest_job?.status || doc.status),
    )
    if (!hasActive) return
    const timer = window.setInterval(refreshDocuments, 2500)
    return () => window.clearInterval(timer)
  }, [documents, refreshDocuments])

  function acceptFile(file: File | null) {
    setUploadError('')
    if (!file) {
      setSelectedFile(null)
      return
    }
    const lowerName = file.name.toLowerCase()
    if (!lowerName.endsWith('.pdf') && file.type !== 'application/pdf') {
      setSelectedFile(null)
      setUploadError(
        isHi ? 'कृपया केवल मान्य PDF फ़ाइल (.pdf) चुनें।' : 'Please choose a valid PDF file (.pdf).',
      )
      return
    }
    if (file.size === 0) {
      setSelectedFile(null)
      setUploadError(isHi ? 'चयनित PDF फ़ाइल खाली है।' : 'Selected PDF file is empty.')
      return
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      setSelectedFile(null)
      setUploadError(
        isHi
          ? `PDF फ़ाइल का आकार ${MAX_MB} MB से अधिक नहीं होना चाहिए।`
          : `PDF exceeds maximum limit of ${MAX_MB} MB.`,
      )
      return
    }
    setSelectedFile(file)
    if (!title.trim()) {
      setTitle(file.name.replace(/\.pdf$/i, ''))
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragActive(false)
    const file = event.dataTransfer.files?.[0] ?? null
    acceptFile(file)
  }

  async function handleUpload(event: FormEvent) {
    event.preventDefault()
    if (uploading || !selectedFile) return
    setUploadError('')
    setUploading(true)
    setUploadProgress(0)
    try {
      const created = await uploadDocument(
        selectedFile,
        { title, examName, examYear, institutionId },
        (pct) => setUploadProgress(pct),
        apiPrefix,
      )
      navigate(`${detailBase}/${created.id}`)
    } catch (issue) {
      setUploadError(issue instanceof Error ? issue.message : 'Upload failed.')
    } finally {
      setUploading(false)
    }
  }

  async function handleRetry(documentId: string) {
    try {
      await retryDocumentProcessing(documentId, apiPrefix, institutionId)
      await refreshDocuments()
    } catch (issue) {
      setListError(issue instanceof Error ? issue.message : 'Unable to retry.')
    }
  }

  async function handleDelete(documentId: string) {
    if (
      !window.confirm(
        isHi
          ? 'क्या आप वाकई इस अपलोड किए गए पेपर को हटाना चाहते हैं?'
          : 'Delete this uploaded paper and its extracted questions?',
      )
    ) {
      return
    }
    try {
      await deleteDocument(documentId, apiPrefix, institutionId)
      await refreshDocuments()
    } catch (issue) {
      setListError(issue instanceof Error ? issue.message : 'Unable to delete document.')
    }
  }

  return (
    <section className="mx-auto max-w-6xl space-y-5 p-3.5 sm:space-y-6 sm:p-6">
      <div className="pd-ios-spotlight p-5 sm:p-7 space-y-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="primary">
              <DocumentStackIcon className="h-3.5 w-3.5" />
              <span>
                {workspace === 'institute'
                  ? isHi
                    ? 'संस्थान पेपर इंजन'
                    : 'Institute Document Engine'
                  : isHi
                    ? 'PDF से परीक्षा निर्माण'
                    : 'Document-to-Exam Engine'}
              </span>
            </Badge>
          </div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--pd-text)' }}>
            {workspace === 'institute'
              ? isHi
                ? `${institutionName || 'संस्थान'} प्रश्न पत्र अपलोड करें`
                : `Upload ${institutionName || 'Institute'} Question Paper PDF`
              : isHi
                ? 'प्रश्न पत्र PDF अपलोड करें'
                : 'Upload Question Paper PDF'}
          </h1>
          <p className="max-w-2xl text-xs leading-relaxed sm:text-sm" style={{ color: 'var(--pd-text-muted)' }}>
            {isHi
              ? 'टेक्स्ट या स्कैन किए गए PDF अपलोड करें। Prepdesk प्रश्न, विकल्प और उत्तर कुंजी निकालकर समीक्षा के लिए तैयार करेगा।'
              : 'Upload text, scanned, or mixed Hindi/English PDFs. Prepdesk extracts questions, options, diagrams, and answer keys.'}
          </p>
        </div>

        <form onSubmit={handleUpload} className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setDragActive(true)
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                fileInputRef.current?.click()
              }
            }}
            style={
              dragActive
                ? {
                    borderColor: 'var(--pd-primary)',
                    backgroundColor: 'var(--pd-primary-soft)',
                  }
                : selectedFile
                  ? {
                      borderColor: 'var(--pd-primary-soft-border)',
                      backgroundColor: 'var(--pd-surface)',
                    }
                  : {
                      borderColor: 'var(--pd-border)',
                      backgroundColor: 'var(--pd-surface)',
                    }
            }
            className="pd-ios-interactive flex cursor-pointer flex-col items-center justify-center rounded-[22px] border-2 border-dashed px-4 py-6 text-center sm:px-6 sm:py-8"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                acceptFile(e.target.files?.[0] ?? null)
                e.currentTarget.value = ''
              }}
            />
            <span
              className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl border"
              style={{
                backgroundColor: selectedFile ? 'var(--pd-primary-soft)' : 'var(--pd-surface-2)',
                borderColor: selectedFile ? 'var(--pd-primary-soft-border)' : 'var(--pd-border)',
                color: selectedFile ? 'var(--pd-primary-ink)' : 'var(--pd-text-muted)',
              }}
            >
              <UploadCloudIcon className="h-6 w-6" />
            </span>
            {selectedFile ? (
              <div className="space-y-1 max-w-full">
                <p className="truncate text-sm font-bold" style={{ color: 'var(--pd-primary-ink)' }}>
                  {selectedFile.name}
                </p>
                <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {formatFileSize(selectedFile.size)} · PDF · {isHi ? 'बदलने के लिए टैप करें' : 'Tap to replace file'}
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
                  {isHi
                    ? 'PDF को यहाँ खींचें और छोड़ें, या फ़ाइल चुनने के लिए टैप करें'
                    : 'Drag and drop a PDF here, or tap to browse'}
                </p>
                <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? `अधिकतम आकार: ${MAX_MB} MB · हिंदी व अंग्रेज़ी OCR समर्थित` : `Maximum size: ${MAX_MB} MB · Hindi & English OCR supported`}
                </p>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'पेपर शीर्षक (वैकल्पिक)' : 'Paper title (optional)'}
              <input
                value={title}
                maxLength={240}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isHi ? 'जैसे SSC CGL 2024 Tier-1' : 'e.g. SSC CGL 2024 Tier-1'}
                className="pd-input mt-1.5 w-full px-3.5 py-2 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'परीक्षा का नाम (वैकल्पिक)' : 'Exam name (optional)'}
              <input
                value={examName}
                maxLength={200}
                onChange={(e) => setExamName(e.target.value)}
                placeholder="UPSC / SSC / BPSC"
                className="pd-input mt-1.5 w-full px-3.5 py-2 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'वर्ष (वैकल्पिक)' : 'Exam year (optional)'}
              <input
                type="number"
                min={1990}
                max={2035}
                value={examYear}
                onChange={(e) => setExamYear(e.target.value)}
                placeholder="2025"
                className="pd-input mt-1.5 w-full px-3.5 py-2 text-sm font-normal"
              />
            </label>
          </div>

          {uploading && (
            <div className="rounded-2xl border p-3.5 space-y-2" style={{ backgroundColor: 'var(--pd-surface)', borderColor: 'var(--pd-border)' }}>
              <div className="flex justify-between text-xs font-medium" style={{ color: 'var(--pd-text)' }}>
                <span>{isHi ? 'अपलोड हो रहा है...' : 'Uploading PDF...'}</span>
                <span className="tabular-nums font-bold">{uploadProgress}%</span>
              </div>
              <ProgressBar value={uploadProgress} max={100} tone="primary" height="8px" />
            </div>
          )}

          {uploadError && (
            <AlertBanner tone="error" role="alert">
              {uploadError}
            </AlertBanner>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <Button type="submit" disabled={!selectedFile || uploading} size="lg" pill className="w-full sm:w-auto">
              {uploading
                ? isHi
                  ? 'अपलोड हो रहा है...'
                  : 'Uploading...'
                : isHi
                  ? 'PDF अपलोड करें और प्रोसेसिंग शुरू करें'
                  : 'Upload PDF & Start Processing'}
            </Button>
          </div>
        </form>
      </div>

      <div className="pd-ios-surface p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
              {workspace === 'institute'
                ? isHi
                  ? 'संस्थान पेपर सूची'
                  : 'Institute Question Papers'
                : isHi
                  ? 'मेरे अपलोड किए गए पेपर'
                  : 'My Uploaded Papers'}
            </h2>
            <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
              {documents.length} {isHi ? 'दस्तावेज़' : 'documents'}
            </p>
          </div>
          <Button type="button" variant="secondary" size="sm" pill onClick={refreshDocuments}>
            {isHi ? 'रीफ़्रेश' : 'Refresh'}
          </Button>
        </div>

        {listError && (
          <AlertBanner tone="error" role="alert">
            {listError}
          </AlertBanner>
        )}

        {loadingList ? (
          <LoadingState message={isHi ? 'दस्तावेज़ लोड हो रहे हैं...' : 'Loading documents...'} rows={3} />
        ) : documents.length === 0 ? (
          <EmptyState
            icon={<UploadCloudIcon className="h-5 w-5" />}
            title={isHi ? 'अभी कोई PDF अपलोड नहीं किया गया' : 'No PDFs uploaded yet'}
            description={
              isHi
                ? 'ऊपर से अपना पहला प्रश्न पत्र PDF अपलोड करें और प्रश्नों की समीक्षा करें।'
                : 'Upload your first question paper PDF above to start extracting questions and answers.'
            }
          />
        ) : (
          <div className="pd-ios-inset-group divide-y" style={{ borderColor: 'var(--pd-border)' }}>
            {documents.map((doc) => {
              const verifiedRatio = doc.questions_count > 0 ? Math.round((doc.verified_answers_count / doc.questions_count) * 100) : 0
              const activeStatus = doc.latest_job?.status || doc.status
              const isProcessing = ['uploaded', 'processing', 'queued'].includes(activeStatus)
              const canPlay = workspace === 'student' && !['uploaded', 'processing', 'queued', 'failed', 'archived'].includes(activeStatus) && doc.questions_count > 0
              return (
                <div
                  key={doc.id}
                  className="pd-ios-inset-row flex flex-col justify-between gap-3.5 p-4 sm:flex-row sm:items-center"
                  style={{ borderColor: 'var(--pd-border)' }}
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`${detailBase}/${doc.id}`}
                        className="truncate text-sm font-bold hover:underline sm:text-base"
                        style={{ color: 'var(--pd-primary-ink)' }}
                      >
                        {doc.title}
                      </Link>
                      <Badge tone={statusBadgeTone(doc.status)}>{doc.status}</Badge>
                      {doc.needs_review_count > 0 && (
                        <Badge tone="warning">
                          {doc.needs_review_count} {isHi ? 'समीक्षा बाकी' : 'need review'}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                      <span className="font-medium" style={{ color: 'var(--pd-text)' }}>{doc.original_filename}</span> ·{' '}
                      {doc.page_count} {isHi ? 'पृष्ठ' : 'pages'} · {formatFileSize(doc.file_size_bytes)} ·{' '}
                      {doc.questions_count} {isHi ? 'प्रश्न' : 'questions'} ·{' '}
                      <span className="tabular-nums">{doc.verified_answers_count}</span> {isHi ? 'सत्यापित उत्तर' : 'verified keys'}
                    </p>
                    {doc.questions_count > 0 && (
                      <div className="flex max-w-xs items-center gap-2.5 pt-0.5">
                        <ProgressBar
                          value={verifiedRatio}
                          max={100}
                          tone={verifiedRatio === 100 ? 'success' : 'primary'}
                          height="6px"
                        />
                        <span className="text-[11px] font-semibold tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                          {verifiedRatio}%
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`${detailBase}/${doc.id}`}
                      className="pd-btn pd-btn-primary min-h-[38px] rounded-full px-4 py-1.5 text-xs"
                    >
                      {isProcessing
                        ? isHi
                          ? 'प्रगति देखें'
                          : 'View status'
                        : isHi
                          ? 'समीक्षा करें'
                          : 'Review'}
                    </Link>
                    {canPlay && (
                      <>
                        <Link
                          to={`/student/practice?paperId=${doc.id}`}
                          className="pd-btn pd-btn-secondary min-h-[38px] rounded-full px-3.5 py-1.5 text-xs"
                        >
                          {isHi ? 'अभ्यास' : 'Practice'}
                        </Link>
                        <Link
                          to={`/student/exams/paper/${doc.id}`}
                          className="pd-btn pd-btn-subtle min-h-[38px] rounded-full px-3.5 py-1.5 text-xs"
                        >
                          {isHi ? 'परीक्षा' : 'Exam'}
                        </Link>
                      </>
                    )}
                    {doc.status === 'failed' && (
                      <Button type="button" variant="secondary" size="sm" pill onClick={() => handleRetry(doc.id)}>
                        {isHi ? 'पुनः प्रयास' : 'Retry'}
                      </Button>
                    )}
                    <Button type="button" variant="danger" size="sm" pill onClick={() => handleDelete(doc.id)}>
                      {isHi ? 'हटाएं' : 'Delete'}
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
