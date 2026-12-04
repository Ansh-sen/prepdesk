import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getPracticeSession, savePracticeAnswer, submitPracticeSession } from '../api/practice.ts'
import type { PracticeQuestionItem, PracticeSessionDetail } from '../api/practice.ts'
import { useAuth } from '../auth/context.ts'
import { AuthenticatedImage } from '../components/AuthenticatedImage.tsx'
import { ArrowLeftIcon, ArrowRightIcon, CheckCircleIcon } from '../components/ui/Icons.tsx'
import {
  AlertBanner,
  Badge,
  Button,
  LoadingState,
  ProgressBar,
  StatCard,
} from '../components/ui/Primitives.tsx'

export function PracticeSessionPage() {
  const { sessionId = '' } = useParams()
  const { language } = useAuth()
  const isHi = language === 'hi'

  const [session, setSession] = useState<PracticeSessionDetail | null>(null)
  const [currentIdx, setCurrentIdx] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savingOption, setSavingOption] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!sessionId) return
    let active = true
    getPracticeSession(sessionId)
      .then((data) => {
        if (!active) return
        setSession(data)
        setError('')
      })
      .catch((issue: unknown) => {
        if (!active) return
        setError(issue instanceof Error ? issue.message : 'Unable to load practice session.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [sessionId])

  if (loading) {
    return <LoadingState message={isHi ? 'अभ्यास सत्र लोड हो रहा है...' : 'Loading practice session...'} rows={3} />
  }

  if (error && !session) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-6 text-center">
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
        <Link to="/student/practice" className="pd-btn pd-btn-secondary inline-flex px-4 py-2 text-xs">
          {isHi ? '← अभ्यास इतिहास पर जाएं' : '← Back to Practice'}
        </Link>
      </div>
    )
  }

  if (!session) return null

  const activeQuestion: PracticeQuestionItem | undefined = session.questions[currentIdx]
  const isSubmitted = session.status === 'submitted'
  const progressPct =
    session.selected_count > 0 ? Math.round((session.answered_count / session.selected_count) * 100) : 0

  async function selectOption(optionNumber: number | null) {
    if (!session || !activeQuestion || isSubmitted || savingOption) return
    setSavingOption(true)
    setError('')
    try {
      const resp = await savePracticeAnswer(session.session_id, activeQuestion.question_id, {
        selected_option_number: optionNumber,
      })
      setSession((prev) => {
        if (!prev) return prev
        const nextQuestions = prev.questions.map((q) =>
          q.question_id === resp.question_id
            ? {
                ...q,
                selected_option_number: resp.selected_option_number,
                is_correct: resp.is_correct,
                correct_option_number: resp.correct_option_number,
                awarded_marks: resp.awarded_marks,
                explanation_hi: resp.explanation_hi,
                explanation_en: resp.explanation_en,
              }
            : q,
        )
        return {
          ...prev,
          answered_count: nextQuestions.filter((q) => q.selected_option_number != null).length,
          questions: nextQuestions,
        }
      })
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to save answer.')
    } finally {
      setSavingOption(false)
    }
  }

  async function handleSubmit() {
    if (!session || submitting || isSubmitted) return
    setSubmitting(true)
    setError('')
    try {
      const completed = await submitPracticeSession(session.session_id)
      setSession(completed)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to finish practice session.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="mx-auto max-w-6xl space-y-5 p-3.5 sm:space-y-6 sm:p-6">
      {/* Header & Progress Bar */}
      <div className="pd-ios-spotlight p-4 sm:p-6 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <Link
              to="/student/practice"
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors hover:opacity-85"
              style={{
                backgroundColor: 'var(--pd-surface)',
                borderColor: 'var(--pd-border)',
                color: 'var(--pd-primary-ink)',
              }}
            >
              <ArrowLeftIcon className="h-3.5 w-3.5" />
              <span>{isHi ? 'मेरे अभ्यास सत्र' : 'My Practice Sessions'}</span>
            </Link>
            <h1 className="text-lg font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--pd-text)' }}>
              {session.paper_title}
            </h1>
            <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
              {isHi
                ? `चयनित प्रश्न: ${session.selected_count} / ${session.total_paper_questions} कुल · मोड: ${session.selection_mode}`
                : `Practicing ${session.selected_count} of ${session.total_paper_questions} total questions · Mode: ${session.selection_mode}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Badge tone="primary">
              {session.answered_count}/{session.selected_count} {isHi ? 'उत्तरित' : 'Answered'} ({progressPct}%)
            </Badge>
            {!isSubmitted && (
              <Button type="button" size="sm" pill disabled={submitting} onClick={handleSubmit}>
                {submitting
                  ? isHi
                    ? 'जमा हो रहा है...'
                    : 'Submitting...'
                  : isHi
                    ? 'अभ्यास समाप्त करें और परिणाम देखें'
                    : 'Finish Practice & View Results'}
              </Button>
            )}
          </div>
        </div>
        <ProgressBar
          value={session.answered_count}
          max={Math.max(1, session.selected_count)}
          tone={isSubmitted ? 'success' : 'primary'}
          height="6px"
          label="Practice completion progress"
        />
      </div>

      {error && (
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
      )}

      {/* Animated Success Completion Feedback */}
      {isSubmitted && (
        <div className="pd-ios-surface pd-success-pop p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-3">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
                style={{ backgroundColor: 'var(--pd-success-soft)', color: 'var(--pd-success-ink)' }}
              >
                <CheckCircleIcon className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-base font-bold sm:text-lg" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'अभ्यास सत्र पूर्ण!' : 'Practice Session Completed'}
                </h2>
                <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? 'नीचे हर प्रश्न की व्याख्या व सही उत्तर की समीक्षा करें।' : 'Review each question, your response, and explanations below.'}
                </p>
              </div>
            </div>
            <Link to="/student/progress" className="pd-btn pd-btn-subtle min-h-[38px] rounded-full px-4 py-1.5 text-xs">
              <span>{isHi ? 'प्रगति डैशबोर्ड' : 'Progress Dashboard'}</span>
              <ArrowRightIcon className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <StatCard label={isHi ? 'स्कोर' : 'Score'} value={session.score ?? 0} tone="primary" />
            <StatCard label={isHi ? 'सही' : 'Correct'} value={session.correct_count ?? 0} tone="success" />
            <StatCard label={isHi ? 'गलत' : 'Wrong'} value={session.wrong_count ?? 0} tone="error" />
            <StatCard label={isHi ? 'छोड़े गए' : 'Skipped'} value={session.skipped_count ?? 0} tone="neutral" />
            <StatCard label={isHi ? 'बिना कुंजी' : 'Unscored (No Key)'} value={session.unscored_count} tone="warning" />
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12 lg:gap-6">
        {/* Main Comfortable Reading Column */}
        <div className="lg:col-span-8">
          {activeQuestion && (
            <article key={activeQuestion.question_id} className="pd-ios-surface pd-card-enter p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3.5" style={{ borderColor: 'var(--pd-border)' }}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="primary">
                    {isHi ? `प्रश्न ${currentIdx + 1} / ${session.selected_count}` : `Question ${currentIdx + 1} of ${session.selected_count}`}
                    {activeQuestion.source_question_number ? ` (Source Q${activeQuestion.source_question_number})` : ''}
                  </Badge>
                  {activeQuestion.section_name && <Badge tone="neutral">{activeQuestion.section_name}</Badge>}
                  {activeQuestion.subject_name && <Badge tone="violet">{activeQuestion.subject_name}</Badge>}
                </div>
                {activeQuestion.selected_option_number != null && !activeQuestion.has_verified_key && (
                  <Badge tone="warning">{isHi ? 'बिना कुंजी' : 'Unscored'}</Badge>
                )}
              </div>

              {activeQuestion.passage_text && (
                <div className="pd-surface-2 rounded-2xl p-4 text-xs leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--pd-text)' }}>
                  <p className="mb-1.5 font-semibold" style={{ color: 'var(--pd-text-muted)' }}>
                    {isHi ? 'गद्यांश / निर्देश:' : 'Passage / Directions:'}
                  </p>
                  {activeQuestion.passage_text}
                </div>
              )}

              <p className="max-w-3xl text-base font-medium leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--pd-text)' }}>
                {activeQuestion.question_hi || activeQuestion.question_en}
              </p>

              {activeQuestion.source_images.length > 0 && (
                <div className="flex flex-wrap gap-3">
                  {activeQuestion.source_images.map((img) => (
                    <AuthenticatedImage
                      key={img.asset_id}
                      src={img.url}
                      alt="Question diagram"
                      className="max-h-64 rounded-2xl border"
                    />
                  ))}
                </div>
              )}

              <div className="space-y-2.5">
                {activeQuestion.options.map((opt) => {
                  const isSelected = activeQuestion.selected_option_number === opt.option_number
                  const revealed = isSubmitted || activeQuestion.selected_option_number != null
                  const isCorrectOption = activeQuestion.correct_option_number === opt.option_number

                  let cardStyle = {
                    borderColor: 'var(--pd-border)',
                    backgroundColor: 'var(--pd-surface)',
                    color: 'var(--pd-text)',
                  }
                  let chipStyle = {
                    backgroundColor: 'var(--pd-surface-2)',
                    color: 'var(--pd-text)',
                    borderColor: 'var(--pd-border)',
                  }

                  if (revealed && activeQuestion.has_verified_key && isCorrectOption) {
                    cardStyle = {
                      borderColor: 'var(--pd-success)',
                      backgroundColor: 'var(--pd-success-soft)',
                      color: 'var(--pd-text)',
                    }
                    chipStyle = {
                      backgroundColor: 'var(--pd-success)',
                      color: '#FFFFFF',
                      borderColor: 'var(--pd-success)',
                    }
                  } else if (revealed && isSelected && activeQuestion.has_verified_key && activeQuestion.is_correct === false) {
                    cardStyle = {
                      borderColor: 'var(--pd-error)',
                      backgroundColor: 'var(--pd-error-soft)',
                      color: 'var(--pd-text)',
                    }
                    chipStyle = {
                      backgroundColor: 'var(--pd-error)',
                      color: '#FFFFFF',
                      borderColor: 'var(--pd-error)',
                    }
                  } else if (isSelected) {
                    cardStyle = {
                      borderColor: 'var(--pd-primary)',
                      backgroundColor: 'var(--pd-primary-soft)',
                      color: 'var(--pd-text)',
                    }
                    chipStyle = {
                      backgroundColor: 'var(--pd-primary)',
                      color: 'var(--pd-on-primary)',
                      borderColor: 'var(--pd-primary)',
                    }
                  }

                  return (
                    <button
                      key={opt.option_number}
                      type="button"
                      disabled={isSubmitted || savingOption}
                      onClick={() => selectOption(opt.option_number)}
                      style={cardStyle}
                      className="pd-choice-card flex min-h-[48px] w-full cursor-pointer items-start gap-3.5 rounded-2xl border p-3.5 text-left text-sm disabled:cursor-default"
                    >
                      <span
                        style={chipStyle}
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

              {(activeQuestion.selected_option_number != null || isSubmitted) && (
                <div className="pd-surface-2 space-y-2 rounded-2xl p-4 text-xs">
                  {!activeQuestion.has_verified_key ? (
                    <p className="font-semibold" style={{ color: 'var(--pd-warning-ink)' }}>
                      {isHi
                        ? 'इस प्रश्न की उत्तर कुंजी उपलब्ध नहीं है (अचिह्नित / अनमूल्यांकित)।'
                        : 'Answer key not available for this question (unscored).'}
                    </p>
                  ) : activeQuestion.is_correct === true ? (
                    <p className="font-semibold" style={{ color: 'var(--pd-success-ink)' }}>
                      ✓ {isHi ? 'सही उत्तर!' : 'Correct answer!'}
                    </p>
                  ) : activeQuestion.selected_option_number == null ? (
                    <p className="font-semibold" style={{ color: 'var(--pd-text-muted)' }}>
                      {isHi ? 'छोड़ा गया प्रश्न · सही उत्तर:' : 'Skipped · Correct option:'}{' '}
                      {String.fromCharCode(65 + (activeQuestion.correct_option_number ?? 0))}
                    </p>
                  ) : (
                    <p className="font-semibold" style={{ color: 'var(--pd-error-ink)' }}>
                      ✗ {isHi ? 'गलत उत्तर · सही उत्तर:' : 'Incorrect · Correct option:'}{' '}
                      {String.fromCharCode(65 + (activeQuestion.correct_option_number ?? 0))}
                    </p>
                  )}
                  {(activeQuestion.explanation_hi || activeQuestion.explanation_en) && (
                    <p className="leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--pd-text)' }}>
                      <strong>{isHi ? 'व्याख्या:' : 'Explanation:'}</strong>{' '}
                      {activeQuestion.explanation_hi || activeQuestion.explanation_en}
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4" style={{ borderColor: 'var(--pd-border)' }}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  pill
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                >
                  <ArrowLeftIcon className="h-3.5 w-3.5" />
                  <span>{isHi ? 'पिछला प्रश्न' : 'Previous'}</span>
                </Button>
                {!isSubmitted && activeQuestion.selected_option_number != null && (
                  <button
                    type="button"
                    disabled={savingOption}
                    onClick={() => selectOption(null)}
                    className="cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium hover:underline"
                    style={{ color: 'var(--pd-text-muted)' }}
                  >
                    {isHi ? 'चयन साफ़ करें' : 'Clear response'}
                  </button>
                )}
                <Button
                  type="button"
                  size="sm"
                  pill
                  disabled={currentIdx >= session.questions.length - 1}
                  onClick={() => setCurrentIdx((i) => Math.min(session.questions.length - 1, i + 1))}
                >
                  <span>{isHi ? 'अगला प्रश्न' : 'Next'}</span>
                  <ArrowRightIcon className="h-3.5 w-3.5" />
                </Button>
              </div>
            </article>
          )}
        </div>

        {/* Question Navigator Sidebar */}
        <aside className="lg:col-span-4">
          <div className="pd-ios-surface lg:sticky lg:top-20 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'प्रश्न संख्या नेविगेटर' : 'Question Navigator'}
              </h2>
              <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                {session.answered_count}/{session.selected_count}
              </span>
            </div>

            <div className="grid max-h-56 grid-cols-6 gap-1.5 overflow-y-auto p-0.5 sm:grid-cols-8 lg:max-h-[42vh] lg:grid-cols-5">
              {session.questions.map((q, idx) => {
                const isCurrent = idx === currentIdx
                let tileStyle = {
                  borderColor: 'var(--pd-border)',
                  backgroundColor: 'var(--pd-surface)',
                  color: 'var(--pd-text-muted)',
                }
                if (q.selected_option_number != null) {
                  if (!q.has_verified_key) {
                    tileStyle = {
                      borderColor: 'var(--pd-warning)',
                      backgroundColor: 'var(--pd-warning-soft)',
                      color: 'var(--pd-warning-ink)',
                    }
                  } else if (q.is_correct === true) {
                    tileStyle = {
                      borderColor: 'var(--pd-success)',
                      backgroundColor: 'var(--pd-success-soft)',
                      color: 'var(--pd-success-ink)',
                    }
                  } else if (q.is_correct === false) {
                    tileStyle = {
                      borderColor: 'var(--pd-error)',
                      backgroundColor: 'var(--pd-error-soft)',
                      color: 'var(--pd-error-ink)',
                    }
                  }
                }

                return (
                  <button
                    key={q.question_id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    style={{
                      ...tileStyle,
                      boxShadow: isCurrent ? '0 0 0 2px var(--pd-primary)' : undefined,
                    }}
                    className={`pd-palette-tile min-h-[36px] cursor-pointer rounded-xl border py-1 text-xs tabular-nums ${
                      isCurrent ? 'font-bold' : 'font-medium'
                    }`}
                  >
                    {idx + 1}
                  </button>
                )
              })}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t pt-3 text-xs" style={{ borderColor: 'var(--pd-border)', color: 'var(--pd-text-muted)' }}>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-md border" style={{ backgroundColor: 'var(--pd-success-soft)', borderColor: 'var(--pd-success)' }} />
                {isHi ? 'सही' : 'Correct'}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-md border" style={{ backgroundColor: 'var(--pd-error-soft)', borderColor: 'var(--pd-error)' }} />
                {isHi ? 'गलत' : 'Incorrect'}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-md border" style={{ backgroundColor: 'var(--pd-warning-soft)', borderColor: 'var(--pd-warning)' }} />
                {isHi ? 'बिना कुंजी' : 'Unscored'}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-md border" style={{ backgroundColor: 'var(--pd-surface)', borderColor: 'var(--pd-border)' }} />
                {isHi ? 'अनउत्तरित' : 'Unanswered'}
              </span>
            </div>
          </div>
        </aside>
      </div>
    </section>
  )
}
