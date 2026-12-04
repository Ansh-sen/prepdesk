import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getPracticeEligibility, startPracticeSession } from '../api/practice.ts'
import type { PracticeEligibility } from '../api/practice.ts'
import { AlertBanner, Button, ModalShell } from './ui/Primitives.tsx'

export function PracticeSetupModal({
  paperId,
  isHi,
  onClose,
}: {
  paperId: string
  isHi: boolean
  onClose: () => void
}) {
  const navigate = useNavigate()
  const [eligibility, setEligibility] = useState<PracticeEligibility | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectionMode, setSelectionMode] = useState<'original' | 'random' | 'unattempted' | 'incorrect'>('original')
  const [questionCount, setQuestionCount] = useState<string>('')
  const [includeUnverified, setIncludeUnverified] = useState(false)
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    let active = true
    getPracticeEligibility(paperId, includeUnverified)
      .then((data) => {
        if (!active) return
        setEligibility(data)
        setQuestionCount(String(data.available_questions))
        setError('')
      })
      .catch((issue: unknown) => {
        if (!active) return
        setError(issue instanceof Error ? issue.message : 'Unable to load practice setup.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [paperId, includeUnverified])

  const maxForMode = (() => {
    if (!eligibility) return 0
    if (selectionMode === 'unattempted') return eligibility.unattempted_count
    if (selectionMode === 'incorrect') return eligibility.incorrect_count
    return eligibility.available_questions
  })()

  function chooseMode(nextMode: 'original' | 'random' | 'unattempted' | 'incorrect') {
    setSelectionMode(nextMode)
    if (!eligibility) return
    const modeCap =
      nextMode === 'unattempted'
        ? eligibility.unattempted_count
        : nextMode === 'incorrect'
          ? eligibility.incorrect_count
          : eligibility.available_questions
    const current = Number(questionCount)
    if (!current || current > modeCap) {
      setQuestionCount(String(modeCap))
    }
  }

  async function handleStart() {
    if (!eligibility || starting) return
    const parsedCount = Number(questionCount)
    if (!Number.isInteger(parsedCount) || parsedCount < 1 || parsedCount > maxForMode) {
      setError(
        isHi
          ? `कृपया 1 से ${maxForMode} के बीच प्रश्न संख्या चुनें।`
          : `Please choose between 1 and ${maxForMode} questions.`,
      )
      return
    }
    setStarting(true)
    setError('')
    try {
      const session = await startPracticeSession(paperId, {
        question_count: parsedCount,
        selection_mode: selectionMode,
        include_unverified: includeUnverified,
      })
      navigate(`/student/practice/${session.session_id}`)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to start practice session.')
      setStarting(false)
    }
  }

  const presets = [25, 50, 100].filter((n) => n < maxForMode)

  return (
    <ModalShell open={true} onClose={onClose} maxWidth="max-w-lg" labelledBy="practice-setup-title">
      <div className="space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="practice-setup-title" className="text-lg font-bold" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'अभ्यास सत्र सेटअप / Practice Setup' : 'Practice Session Setup'}
            </h2>
            {eligibility && (
              <p className="mt-1 text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                {eligibility.title} ·{' '}
                <strong style={{ color: 'var(--pd-text)' }}>
                  {eligibility.available_questions} {isHi ? 'उपलब्ध प्रश्न' : 'questions available'}
                </strong>{' '}
                ({eligibility.verified_answers_count} {isHi ? 'सत्यापित उत्तर' : 'with verified keys'})
              </p>
            )}
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            {isHi ? 'बंद करें' : 'Close'}
          </Button>
        </div>

        {loading ? (
          <p className="py-6 text-center text-sm" style={{ color: 'var(--pd-text-muted)' }}>
            {isHi ? 'विकल्प लोड हो रहे हैं...' : 'Loading practice options...'}
          </p>
        ) : eligibility && !eligibility.is_eligible ? (
          <AlertBanner tone="warning">
            {isHi
              ? 'अभ्यास शुरू करने से पहले कम से कम कुछ प्रश्न सत्यापित करें या पेपर की पुष्टि करें।'
              : 'Verify questions or confirm this paper before starting practice.'}
          </AlertBanner>
        ) : eligibility ? (
          <div className="space-y-4">
            <div>
              <p
                className="mb-2 text-xs font-semibold tracking-tight"
                style={{ color: 'var(--pd-text-muted)' }}
              >
                {isHi ? 'प्रश्न क्रम / चयन विधि' : 'Question Order & Filter'}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      id: 'original',
                      label: isHi ? 'मूल क्रम (Original Order)' : 'Original Order',
                      disabled: false,
                    },
                    {
                      id: 'random',
                      label: isHi ? 'रैंडम क्रम (Random)' : 'Random Selection',
                      disabled: false,
                    },
                    ...(eligibility.has_attempt_history
                      ? [
                          {
                            id: 'unattempted' as const,
                            label: isHi
                              ? `केवल अनसुलझे (${eligibility.unattempted_count})`
                              : `Only Unattempted (${eligibility.unattempted_count})`,
                            disabled: eligibility.unattempted_count === 0,
                          },
                          {
                            id: 'incorrect' as const,
                            label: isHi
                              ? `पिछले गलत प्रश्न (${eligibility.incorrect_count})`
                              : `Previously Incorrect (${eligibility.incorrect_count})`,
                            disabled: eligibility.incorrect_count === 0,
                          },
                        ]
                      : []),
                  ] as const
                ).map((modeOpt) => {
                  const active = selectionMode === modeOpt.id
                  return (
                    <button
                      key={modeOpt.id}
                      type="button"
                      disabled={modeOpt.disabled}
                      onClick={() => chooseMode(modeOpt.id)}
                      style={
                        active
                          ? {
                              borderColor: 'var(--pd-primary)',
                              backgroundColor: 'var(--pd-primary-soft)',
                              color: 'var(--pd-primary-ink)',
                            }
                          : {
                              borderColor: 'var(--pd-border)',
                              backgroundColor: 'var(--pd-surface)',
                              color: 'var(--pd-text)',
                            }
                      }
                      className="pd-ios-interactive min-h-[44px] cursor-pointer rounded-2xl border px-3.5 py-2.5 text-left text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {modeOpt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              {((eligibility.total_playable_questions ?? eligibility.available_questions) > eligibility.available_questions ||
                includeUnverified) && (
                <label className="mb-3 flex cursor-pointer items-center gap-2.5 text-xs font-medium" style={{ color: 'var(--pd-text)' }}>
                  <input
                    type="checkbox"
                    checked={includeUnverified}
                    onChange={(e) => {
                      setLoading(true)
                      setIncludeUnverified(e.target.checked)
                    }}
                    className="h-4 w-4 rounded accent-[#635BFF]"
                  />
                  <span>
                    {isHi
                      ? `सभी निकाले गए अनसत्यापित प्रश्न भी शामिल करें (${eligibility.total_playable_questions ?? eligibility.available_questions})`
                      : `Include extracted unverified questions (${eligibility.total_playable_questions ?? eligibility.available_questions} total)`}
                  </span>
                </label>
              )}
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold tracking-tight" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? 'प्रश्नों की संख्या' : 'Number of Questions'}
                </span>
                <span className="font-medium tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? `अधिकतम ${maxForMode}` : `Max ${maxForMode}`}
                </span>
              </div>
              <div className="mb-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setQuestionCount(String(maxForMode))}
                  style={
                    Number(questionCount) === maxForMode
                      ? {
                          borderColor: 'var(--pd-primary)',
                          backgroundColor: 'var(--pd-primary)',
                          color: 'var(--pd-on-primary)',
                        }
                      : {
                          borderColor: 'var(--pd-border)',
                          backgroundColor: 'var(--pd-surface)',
                          color: 'var(--pd-text)',
                        }
                  }
                  className="min-h-[36px] cursor-pointer rounded-full border px-3.5 py-1 text-xs font-semibold transition-colors"
                >
                  {isHi ? `सभी (${maxForMode})` : `All (${maxForMode})`}
                </button>
                {presets.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setQuestionCount(String(n))}
                    style={
                      Number(questionCount) === n
                        ? {
                            borderColor: 'var(--pd-primary)',
                            backgroundColor: 'var(--pd-primary)',
                            color: 'var(--pd-on-primary)',
                          }
                        : {
                            borderColor: 'var(--pd-border)',
                            backgroundColor: 'var(--pd-surface)',
                            color: 'var(--pd-text)',
                          }
                    }
                    className="min-h-[36px] cursor-pointer rounded-full border px-3.5 py-1 text-xs font-semibold transition-colors tabular-nums"
                  >
                    {n}
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={1}
                max={Math.max(1, maxForMode)}
                value={questionCount}
                onChange={(e) => setQuestionCount(e.target.value)}
                aria-label="Custom question count"
                className="pd-input w-full px-3.5 py-2 text-sm"
              />
            </div>

            {error && (
              <AlertBanner tone="error" role="alert">
                {error}
              </AlertBanner>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" size="sm" pill onClick={onClose}>
                {isHi ? 'रद्द करें' : 'Cancel'}
              </Button>
              <Button type="button" size="md" pill disabled={starting || maxForMode < 1} onClick={handleStart}>
                {starting
                  ? isHi
                    ? 'सत्र शुरू हो रहा है...'
                    : 'Starting...'
                  : isHi
                    ? `${questionCount || maxForMode} प्रश्नों का अभ्यास शुरू करें`
                    : `Start Practice (${questionCount || maxForMode} Questions)`}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </ModalShell>
  )
}
