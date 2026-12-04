import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiRequestError } from '../api/client.ts'
import {
  getExamAttempt,
  recordExamIntegrityEvent,
  saveExamAnswer,
  submitExamAttempt,
} from '../api/exams.ts'
import type { ActiveExamAttempt, ExamQuestionState } from '../api/exams.ts'
import { useAuth } from '../auth/context.ts'
import { AuthenticatedImage } from '../components/AuthenticatedImage.tsx'
import { AlertBanner, Badge, Button, LoadingState, ModalShell } from '../components/ui/Primitives.tsx'
import { ArrowLeftIcon, ArrowRightIcon, ClockIcon, FlagIcon, ShieldCheckIcon } from '../components/ui/Icons.tsx'

function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const hrs = Math.floor(s / 3600)
  const mins = Math.floor((s % 3600) / 60)
  const secs = s % 60
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function paletteTileStyle(
  state: ExamQuestionState['palette_state'],
  isCurrent: boolean,
): {
  backgroundColor: string
  borderColor: string
  color: string
  boxShadow?: string
} {
  const currentRing = isCurrent ? '0 0 0 2px var(--pd-text)' : undefined
  switch (state) {
    case 'answered_marked':
      return {
        backgroundColor: 'var(--pd-primary-soft)',
        borderColor: 'var(--pd-primary)',
        color: 'var(--pd-primary-ink)',
        boxShadow: currentRing,
      }
    case 'marked':
      return {
        backgroundColor: 'var(--pd-accent-soft)',
        borderColor: 'var(--pd-accent)',
        color: 'var(--pd-accent-ink)',
        boxShadow: currentRing,
      }
    case 'answered':
      return {
        backgroundColor: 'var(--pd-success-soft)',
        borderColor: 'var(--pd-success)',
        color: 'var(--pd-success-ink)',
        boxShadow: currentRing,
      }
    case 'visited_unanswered':
      return {
        backgroundColor: 'var(--pd-warning-soft)',
        borderColor: 'var(--pd-warning)',
        color: 'var(--pd-warning-ink)',
        boxShadow: currentRing,
      }
    default:
      return {
        backgroundColor: 'var(--pd-surface)',
        borderColor: 'var(--pd-border)',
        color: 'var(--pd-text-muted)',
        boxShadow: currentRing,
      }
  }
}

export function ExamRunnerPage() {
  const { attemptId = '' } = useParams()
  const { language } = useAuth()
  const navigate = useNavigate()
  const isHi = language === 'hi'

  const [exam, setExam] = useState<ActiveExamAttempt | null>(null)
  const [currentIdx, setCurrentIdx] = useState(0)
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [warningBanner, setWarningBanner] = useState<{ level: string; text: string } | null>(null)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false,
  )

  const questionOpenedAtRef = useRef<number>(0)
  const mountedAtRef = useRef<number>(0)
  const activeAttemptRef = useRef<ActiveExamAttempt | null>(null)
  const policyRef = useRef<ActiveExamAttempt['integrity_policy'] | null>(null)

  useEffect(() => {
    mountedAtRef.current = Date.now()
  }, [attemptId])

  useEffect(() => {
    activeAttemptRef.current = exam
    policyRef.current = exam?.integrity_policy ?? null
  }, [exam])

  const handleTerminalFinalize = useCallback(
    (targetAttemptId: string) => {
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {})
      }
      navigate(`/student/exams/report/${targetAttemptId}`, { replace: true })
    },
    [navigate],
  )

  const refreshFromServer = useCallback(async () => {
    if (!attemptId) return
    try {
      const data = await getExamAttempt(attemptId)
      if (data.status === 'submitted' || data.status === 'expired') {
        handleTerminalFinalize(data.attempt_id)
        return
      }
      setExam(data)
      setRemainingSeconds(data.remaining_seconds)
      setError('')
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to load exam state.')
    } finally {
      setLoading(false)
    }
  }, [attemptId, handleTerminalFinalize])

  useEffect(() => {
    if (!attemptId) return
    let active = true
    getExamAttempt(attemptId)
      .then((data) => {
        if (!active) return
        if (data.status === 'submitted' || data.status === 'expired') {
          handleTerminalFinalize(data.attempt_id)
          return
        }
        setExam(data)
        setRemainingSeconds(data.remaining_seconds)
        setError('')
      })
      .catch((issue: unknown) => {
        if (!active) return
        setError(issue instanceof Error ? issue.message : 'Unable to load exam state.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [attemptId, handleTerminalFinalize])

  const examAttemptId = exam?.attempt_id ?? null
  const examStatus = exam?.status ?? null

  // Server-anchored countdown timer: updates every 1s & checks server on expiry
  useEffect(() => {
    if (!examAttemptId || examStatus !== 'in_progress') return
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer)
          refreshFromServer()
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [examAttemptId, examStatus, refreshFromServer])

  // Periodic server heartbeat every 20s to sync server deadline
  useEffect(() => {
    if (!examAttemptId || examStatus !== 'in_progress') return
    const syncTimer = window.setInterval(() => {
      refreshFromServer()
    }, 20000)
    return () => window.clearInterval(syncTimer)
  }, [examAttemptId, examStatus, refreshFromServer])

  useEffect(() => {
    questionOpenedAtRef.current = Date.now()
  }, [currentIdx])

  const sendIntegrity = useCallback(
    async (eventType: string, metadata?: Record<string, unknown>) => {
      const cur = activeAttemptRef.current
      if (!cur || cur.status !== 'in_progress') return
      try {
        const res = await recordExamIntegrityEvent(cur.attempt_id, eventType, metadata)
        setExam((prev) =>
          prev
            ? {
                ...prev,
                integrity_status: {
                  total_violations: res.total_violations,
                  max_total_violations: res.max_total_violations,
                  remaining_allowance: res.remaining_allowance,
                  warning_level: res.warning_level,
                  counts: res.counts,
                },
              }
            : prev,
        )
        if (res.auto_submitted) {
          handleTerminalFinalize(cur.attempt_id)
          return
        }
        if (res.warning_level !== 'none') {
          setWarningBanner({ level: res.warning_level, text: res.message })
        }
      } catch (issue) {
        if (issue instanceof ApiRequestError && issue.status === 409) {
          handleTerminalFinalize(cur.attempt_id)
        }
      }
    },
    [handleTerminalFinalize],
  )

  // Browser-integrity event monitors (zero extraneous deps to prevent reset on click)
  useEffect(() => {
    if (!examAttemptId || examStatus !== 'in_progress') return

    function onVisibilityChange() {
      if (document.hidden) {
        void sendIntegrity('tab_switch', { source: 'visibilitychange' })
      }
    }
    function onWindowBlur() {
      if (Date.now() - mountedAtRef.current < 1000) return
      void sendIntegrity('window_blur', { source: 'window_blur' })
    }
    function onFullscreenChange() {
      const activeFs = Boolean(document.fullscreenElement)
      setIsFullscreen(activeFs)
      if (!activeFs) {
        if (Date.now() - mountedAtRef.current < 1000) return
        void sendIntegrity('fullscreen_exit', { required: policyRef.current?.fullscreen_required ?? true })
      } else {
        void sendIntegrity('fullscreen_enter', {})
      }
    }
    function onCopy(e: ClipboardEvent) {
      if (policyRef.current?.block_copy_paste ?? true) {
        e.preventDefault()
      }
      void sendIntegrity('copy_attempt', {})
    }
    function onPaste(e: ClipboardEvent) {
      if (policyRef.current?.block_copy_paste ?? true) {
        e.preventDefault()
      }
      void sendIntegrity('paste_attempt', {})
    }
    function onContextMenu(e: MouseEvent) {
      if (policyRef.current?.block_context_menu ?? true) {
        e.preventDefault()
      }
      void sendIntegrity('context_menu_attempt', {})
    }
    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = ''
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('blur', onWindowBlur)
    document.addEventListener('fullscreenchange', onFullscreenChange)
    document.addEventListener('copy', onCopy)
    document.addEventListener('paste', onPaste)
    document.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('blur', onWindowBlur)
      document.removeEventListener('fullscreenchange', onFullscreenChange)
      document.removeEventListener('copy', onCopy)
      document.removeEventListener('paste', onPaste)
      document.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [examAttemptId, examStatus, sendIntegrity])

  async function persistQuestionState(
    question: ExamQuestionState,
    updates: {
      selected_option_number?: number | null
      is_marked_for_review?: boolean
      is_visited?: boolean
    },
  ) {
    if (!exam || exam.status !== 'in_progress') return
    const deltaMs = Math.max(0, Math.min(600000, Date.now() - questionOpenedAtRef.current))
    questionOpenedAtRef.current = Date.now()
    setSaveStatus('saving')
    try {
      const res = await saveExamAnswer(exam.attempt_id, question.question_id, {
        ...updates,
        time_spent_delta_ms: deltaMs,
      })
      setRemainingSeconds(res.remaining_seconds)
      setExam((prev) => {
        if (!prev) return prev
        const nextQuestions = prev.questions.map((q) => {
          if (q.question_id !== res.question_id) return q
          const sel = res.selected_option_number
          const marked = res.is_marked_for_review
          const visited = res.is_visited
          let palette: ExamQuestionState['palette_state'] = 'not_visited'
          if (sel != null && marked) palette = 'answered_marked'
          else if (marked) palette = 'marked'
          else if (sel != null) palette = 'answered'
          else if (visited) palette = 'visited_unanswered'
          return {
            ...q,
            selected_option_number: sel,
            is_marked_for_review: marked,
            is_visited: visited,
            palette_state: palette,
            time_spent_ms: res.time_spent_ms,
          }
        })
        const answeredCount = nextQuestions.filter((q) => q.selected_option_number != null).length
        const markedCount = nextQuestions.filter((q) => q.is_marked_for_review).length
        return {
          ...prev,
          summary: {
            ...prev.summary,
            answered_count: answeredCount,
            unanswered_count: nextQuestions.length - answeredCount,
            marked_for_review_count: markedCount,
          },
          questions: nextQuestions,
        }
      })
      setSaveStatus('saved')
    } catch (issue) {
      setSaveStatus('idle')
      if (issue instanceof ApiRequestError && issue.status === 409) {
        handleTerminalFinalize(exam.attempt_id)
        return
      }
      setError(issue instanceof Error ? issue.message : 'Unable to save response.')
    }
  }

  async function jumpToQuestion(nextIdx: number) {
    if (!exam || nextIdx < 0 || nextIdx >= exam.questions.length) return
    const leaving = exam.questions[currentIdx]
    const target = exam.questions[nextIdx]
    setCurrentIdx(nextIdx)
    if (target && !target.is_visited) {
      setExam((prev) =>
        prev
          ? {
              ...prev,
              questions: prev.questions.map((q) =>
                q.question_id === target.question_id
                  ? {
                      ...q,
                      is_visited: true,
                      palette_state:
                        q.selected_option_number != null
                          ? q.is_marked_for_review
                            ? 'answered_marked'
                            : 'answered'
                          : q.is_marked_for_review
                            ? 'marked'
                            : 'visited_unanswered',
                    }
                  : q,
              ),
            }
          : prev,
      )
      void saveExamAnswer(exam.attempt_id, target.question_id, { is_visited: true }).catch(() => {})
    }
    if (leaving) {
      void persistQuestionState(leaving, { is_visited: true })
    }
  }

  async function confirmManualSubmit() {
    if (!exam || submitting) return
    setSubmitting(true)
    setError('')
    try {
      const currentQ = exam.questions[currentIdx]
      const deltaMs = currentQ ? Math.max(0, Math.min(600000, Date.now() - questionOpenedAtRef.current)) : 0
      const pending = currentQ
        ? [
            {
              question_id: currentQ.question_id,
              selected_option_number: currentQ.selected_option_number,
              is_marked_for_review: currentQ.is_marked_for_review,
              is_visited: true,
              time_spent_ms: (currentQ.time_spent_ms || 0) + deltaMs,
            },
          ]
        : undefined
      await submitExamAttempt(exam.attempt_id, pending)
      handleTerminalFinalize(exam.attempt_id)
    } catch (issue) {
      if (issue instanceof ApiRequestError && issue.status === 409) {
        handleTerminalFinalize(exam.attempt_id)
        return
      }
      setError(issue instanceof Error ? issue.message : 'Unable to finalize exam.')
      setSubmitting(false)
    }
  }

  if (loading) {
    return <LoadingState message={isHi ? 'परीक्षा लोड हो रही है...' : 'Loading Examination...'} rows={3} />
  }

  if (error && !exam) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6 text-center">
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setLoading(true)
              setError('')
              void refreshFromServer()
            }}
          >
            {isHi ? 'पुनः प्रयास करें' : 'Retry Loading Exam'}
          </Button>
          <Link to="/student/exams" className="pd-btn pd-btn-secondary px-4 py-2 text-xs">
            {isHi ? '← परीक्षा केंद्र पर जाएं' : '← Back to Exam Mode'}
          </Link>
        </div>
      </div>
    )
  }

  if (!exam) return null

  const activeQ = exam.questions[currentIdx]
  const lowTime = remainingSeconds > 0 && remainingSeconds <= 300
  const timerStyle =
    remainingSeconds === 0
      ? {
          borderColor: 'var(--pd-error)',
          backgroundColor: 'var(--pd-error-soft)',
          color: 'var(--pd-error-ink)',
        }
      : lowTime
        ? {
            borderColor: 'var(--pd-warning)',
            backgroundColor: 'var(--pd-warning-soft)',
            color: 'var(--pd-warning-ink)',
          }
        : {
            borderColor: 'var(--pd-primary)',
            backgroundColor: 'var(--pd-primary-soft)',
            color: 'var(--pd-primary-ink)',
          }

  return (
    <div className="min-h-screen select-none" style={{ backgroundColor: 'var(--pd-bg)', color: 'var(--pd-text)' }}>
      {/* Top Distraction-Free Examination Bar */}
      <header className="pd-ios-navbar sticky top-0 z-30 px-3.5 py-2.5 sm:px-6 sm:py-3">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold tracking-tight sm:text-lg" style={{ color: 'var(--pd-text)' }}>
              {exam.exam_title}
            </h1>
            <p className="text-[11px] sm:text-xs" style={{ color: 'var(--pd-text-muted)' }}>
              {exam.summary.total_questions} Qs · +{exam.correct_marks} / -{exam.wrong_penalty} ·{' '}
              {isHi ? 'स्थिति:' : 'Status:'} <strong>{exam.status}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {exam.integrity_policy.fullscreen_required && !isFullscreen && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                pill
                onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
              >
                {isHi ? 'फुलस्क्रीन पुनः खोलें' : 'Re-enter Fullscreen'}
              </Button>
            )}
            <span
              role="timer"
              aria-live="off"
              style={timerStyle}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 py-1 font-mono text-xs font-bold tabular-nums sm:text-sm"
            >
              <ClockIcon className="h-4 w-4 shrink-0" />
              <span>
                {isHi ? 'शेष समय: ' : 'Time Left: '}
                {formatDuration(remainingSeconds)}
              </span>
            </span>
            <Button type="button" size="sm" pill onClick={() => setShowConfirmModal(true)}>
              {isHi ? 'परीक्षा जमा करें' : 'Submit Exam'}
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-4 p-3.5 sm:p-6">
        {warningBanner && (
          <AlertBanner
            tone={warningBanner.level === 'final_warning' ? 'error' : 'warning'}
            role="alert"
            action={
              <button
                type="button"
                onClick={() => setWarningBanner(null)}
                className="cursor-pointer text-xs font-semibold underline"
              >
                {isHi ? 'बंद करें' : 'Dismiss'}
              </button>
            }
          >
            {warningBanner.text}
          </AlertBanner>
        )}

        {error && (
          <AlertBanner tone="error" role="alert">
            {error}
          </AlertBanner>
        )}

        <div className="grid gap-5 lg:grid-cols-12 lg:gap-6">
          {/* Main Focused Question Area */}
          <div className="lg:col-span-8">
            {activeQ && (
              <article className="pd-ios-surface p-5 sm:p-6 space-y-5">
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-b pb-3.5 text-xs"
                  style={{ borderColor: 'var(--pd-border)' }}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="primary">
                      {isHi ? `प्रश्न ${currentIdx + 1}` : `Question ${currentIdx + 1}`} / {exam.summary.total_questions}
                    </Badge>
                    {activeQ.section_name && <Badge tone="neutral">{activeQ.section_name}</Badge>}
                    {activeQ.is_marked_for_review && (
                      <Badge tone="violet">{isHi ? 'समीक्षा के लिए चिह्नित' : 'Marked for Review'}</Badge>
                    )}
                  </div>
                  <span className="text-xs font-medium" style={{ color: 'var(--pd-text-muted)' }}>
                    {saveStatus === 'saving'
                      ? isHi
                        ? 'सहेजा जा रहा है...'
                        : 'Saving...'
                      : saveStatus === 'saved'
                        ? isHi
                          ? 'सहेजा गया ✓'
                          : 'Saved ✓'
                        : isHi
                          ? 'उत्तर सुरक्षित है'
                          : 'Response synced'}
                  </span>
                </div>

                {activeQ.passage_text && (
                  <div className="pd-surface-2 rounded-2xl p-4 text-xs leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--pd-text)' }}>
                    <p className="mb-1.5 font-semibold" style={{ color: 'var(--pd-text-muted)' }}>
                      {isHi ? 'गद्यांश / निर्देश:' : 'Passage / Directions:'}
                    </p>
                    {activeQ.passage_text}
                  </div>
                )}

                <p className="max-w-3xl text-base font-medium leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--pd-text)' }}>
                  {activeQ.question_hi || activeQ.question_en}
                </p>

                {activeQ.source_images.length > 0 && (
                  <div className="flex flex-wrap gap-3">
                    {activeQ.source_images.map((img) => (
                      <AuthenticatedImage
                        key={img.asset_id}
                        src={img.url}
                        alt="Question diagram"
                        className="max-h-64 rounded-2xl border"
                      />
                    ))}
                  </div>
                )}

                <div className="space-y-2.5 pt-1">
                  {activeQ.options.map((opt) => {
                    const selected = activeQ.selected_option_number === opt.option_number
                    return (
                      <button
                        key={opt.option_number}
                        type="button"
                        onClick={() =>
                          void persistQuestionState(activeQ, {
                            selected_option_number: opt.option_number,
                            is_visited: true,
                          })
                        }
                        style={
                          selected
                            ? {
                                borderColor: 'var(--pd-primary)',
                                backgroundColor: 'var(--pd-primary-soft)',
                                color: 'var(--pd-text)',
                              }
                            : {
                                borderColor: 'var(--pd-border)',
                                backgroundColor: 'var(--pd-surface)',
                                color: 'var(--pd-text)',
                              }
                        }
                        className="flex min-h-[48px] w-full cursor-pointer items-start gap-3.5 rounded-2xl border p-3.5 text-left text-sm"
                      >
                        <span
                          style={
                            selected
                              ? {
                                  borderColor: 'var(--pd-primary)',
                                  backgroundColor: 'var(--pd-primary)',
                                  color: 'var(--pd-on-primary)',
                                }
                              : {
                                  borderColor: 'var(--pd-border)',
                                  backgroundColor: 'var(--pd-surface-2)',
                                  color: 'var(--pd-text)',
                                }
                          }
                          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold"
                        >
                          {opt.option_label || String.fromCharCode(65 + opt.option_number)}
                        </span>
                        <span className="leading-relaxed whitespace-pre-wrap">
                          {opt.text_hi || opt.text_en || opt.raw_text}
                        </span>
                      </button>
                    )
                  })}
                </div>

                {/* Action Footer */}
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-t pt-4"
                  style={{ borderColor: 'var(--pd-border)' }}
                >
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      pill
                      disabled={currentIdx === 0}
                      onClick={() => void jumpToQuestion(currentIdx - 1)}
                    >
                      <ArrowLeftIcon className="h-3.5 w-3.5" />
                      <span>{isHi ? 'पिछला' : 'Previous'}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      pill
                      onClick={() =>
                        void persistQuestionState(activeQ, {
                          selected_option_number: null,
                          is_visited: true,
                        })
                      }
                    >
                      {isHi ? 'उत्तर हटाएं' : 'Clear Response'}
                    </Button>
                    <Button
                      type="button"
                      variant="violet"
                      size="sm"
                      pill
                      onClick={() => {
                        const nextMarked = !activeQ.is_marked_for_review
                        void persistQuestionState(activeQ, {
                          is_marked_for_review: nextMarked,
                          is_visited: true,
                        })
                        if (nextMarked && currentIdx < exam.questions.length - 1) {
                          void jumpToQuestion(currentIdx + 1)
                        }
                      }}
                    >
                      <FlagIcon className="h-3.5 w-3.5" />
                      <span>
                        {activeQ.is_marked_for_review
                          ? isHi
                            ? 'समीक्षा चिह्न हटाएं'
                            : 'Unmark Review'
                          : isHi
                            ? 'समीक्षा के लिए चिह्नित व अगला'
                            : 'Mark for Review & Next'}
                      </span>
                    </Button>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    pill
                    disabled={currentIdx >= exam.questions.length - 1}
                    onClick={() => void jumpToQuestion(currentIdx + 1)}
                  >
                    <span>{isHi ? 'सहेजें व अगला' : 'Save & Next'}</span>
                    <ArrowRightIcon className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </article>
            )}
          </div>

          {/* Right Panel: Question Palette & Integrity Status */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="pd-ios-surface p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'प्रश्न पैलेट' : 'Question Palette'}
                </h2>
                <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                  {exam.summary.answered_count}/{exam.summary.total_questions}
                </span>
              </div>

              <div className="grid max-h-56 grid-cols-6 gap-1.5 overflow-y-auto p-0.5 sm:grid-cols-8 lg:max-h-[42vh] lg:grid-cols-5">
                {exam.questions.map((q, idx) => (
                  <button
                    key={q.question_id}
                    type="button"
                    onClick={() => void jumpToQuestion(idx)}
                    style={paletteTileStyle(q.palette_state, idx === currentIdx)}
                    className={`min-h-[36px] cursor-pointer rounded-xl border py-1 text-xs tabular-nums ${
                      idx === currentIdx ? 'font-bold' : 'font-medium'
                    }`}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>

              <div
                className="grid grid-cols-2 gap-2 border-t pt-3 text-xs"
                style={{ borderColor: 'var(--pd-border)', color: 'var(--pd-text-muted)' }}
              >
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-3 w-3 rounded-md border"
                    style={{ backgroundColor: 'var(--pd-success-soft)', borderColor: 'var(--pd-success)' }}
                  />
                  {isHi ? `उत्तरित (${exam.summary.answered_count})` : `Answered (${exam.summary.answered_count})`}
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-3 w-3 rounded-md border"
                    style={{ backgroundColor: 'var(--pd-warning-soft)', borderColor: 'var(--pd-warning)' }}
                  />
                  {isHi ? `बिना उत्तर (${exam.summary.unanswered_count})` : `Unanswered (${exam.summary.unanswered_count})`}
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-3 w-3 rounded-md border"
                    style={{ backgroundColor: 'var(--pd-accent-soft)', borderColor: 'var(--pd-accent)' }}
                  />
                  {isHi ? `समीक्षा (${exam.summary.marked_for_review_count})` : `Marked (${exam.summary.marked_for_review_count})`}
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-3 w-3 rounded-md border"
                    style={{ backgroundColor: 'var(--pd-surface)', borderColor: 'var(--pd-border)' }}
                  />
                  {isHi ? 'अदर्शित' : 'Not Visited'}
                </span>
              </div>
            </div>

            <div className="pd-ios-surface p-4 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold" style={{ color: 'var(--pd-text)' }}>
                <ShieldCheckIcon className="h-4 w-4" style={{ color: 'var(--pd-primary)' }} />
                <span>{isHi ? 'परीक्षा अखंडता स्थिति' : 'Integrity Monitor'}</span>
              </div>
              <p style={{ color: 'var(--pd-text-muted)' }}>
                {isHi ? 'उल्लंघन:' : 'Violations logged:'}{' '}
                <strong
                  style={{
                    color: exam.integrity_status.total_violations > 0 ? 'var(--pd-warning-ink)' : 'var(--pd-success-ink)',
                  }}
                >
                  {exam.integrity_status.total_violations} / {exam.integrity_status.max_total_violations}
                </strong>
              </p>
              <p style={{ color: 'var(--pd-text-muted)' }}>
                {isHi
                  ? `शेष चेतावनी सीमा: ${exam.integrity_status.remaining_allowance}`
                  : `Remaining allowance before auto-submit: ${exam.integrity_status.remaining_allowance}`}
              </p>
            </div>
          </aside>
        </div>
      </div>

      {/* Confirmation Summary Modal before Manual Submit */}
      <ModalShell
        open={showConfirmModal}
        onClose={() => setShowConfirmModal(false)}
        maxWidth="max-w-md"
        labelledBy="confirm-submit-title"
      >
        <div className="space-y-4">
          <div className="pr-10">
            <h2 id="confirm-submit-title" className="text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'परीक्षा अंतिम रूप से जमा करें?' : 'Confirm Final Exam Submission'}
            </h2>
          </div>
          <div className="pd-surface-2 grid grid-cols-2 gap-3 rounded-2xl p-4 text-xs">
            <div>
              <p style={{ color: 'var(--pd-text-muted)' }}>{isHi ? 'कुल प्रश्न' : 'Total Questions'}</p>
              <p className="mt-0.5 text-base font-bold tabular-nums" style={{ color: 'var(--pd-text)' }}>
                {exam.summary.total_questions}
              </p>
            </div>
            <div>
              <p style={{ color: 'var(--pd-text-muted)' }}>{isHi ? 'उत्तरित' : 'Answered'}</p>
              <p className="mt-0.5 text-base font-bold tabular-nums" style={{ color: 'var(--pd-success-ink)' }}>
                {exam.summary.answered_count}
              </p>
            </div>
            <div>
              <p style={{ color: 'var(--pd-text-muted)' }}>{isHi ? 'अनउत्तरित' : 'Unanswered'}</p>
              <p className="mt-0.5 text-base font-bold tabular-nums" style={{ color: 'var(--pd-warning-ink)' }}>
                {exam.summary.unanswered_count}
              </p>
            </div>
            <div>
              <p style={{ color: 'var(--pd-text-muted)' }}>{isHi ? 'समीक्षा चिह्नित' : 'Marked for Review'}</p>
              <p className="mt-0.5 text-base font-bold tabular-nums" style={{ color: 'var(--pd-accent-ink)' }}>
                {exam.summary.marked_for_review_count}
              </p>
            </div>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
            {isHi ? 'शेष समय:' : 'Remaining time:'}{' '}
            <strong style={{ color: 'var(--pd-text)' }}>{formatDuration(remainingSeconds)}</strong>.{' '}
            {isHi ? 'जमा करने के बाद उत्तर बदले नहीं जा सकते।' : 'Once submitted, responses cannot be modified.'}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" pill onClick={() => setShowConfirmModal(false)}>
              {isHi ? 'परीक्षा पर लौटें' : 'Return to Exam'}
            </Button>
            <Button type="button" size="sm" pill disabled={submitting} onClick={confirmManualSubmit}>
              {submitting ? (isHi ? 'जमा हो रहा है...' : 'Submitting...') : isHi ? 'हाँ, अभी जमा करें' : 'Confirm Submit'}
            </Button>
          </div>
        </div>
      </ModalShell>
    </div>
  )
}
