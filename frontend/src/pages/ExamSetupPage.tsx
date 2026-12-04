import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  createExamConfig,
  getExamConfig,
  listAvailableExams,
  listExamAttempts,
  startExamAttempt,
} from '../api/exams.ts'
import type {
  AvailablePaperForExam,
  ExamAttemptListItem,
  ExamConfigSummary,
} from '../api/exams.ts'
import { useAuth } from '../auth/context.ts'
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  LoadingState,
  ModalShell,
} from '../components/ui/Primitives.tsx'
import { ArrowRightIcon, DocumentStackIcon, ShieldCheckIcon, TimerExamIcon } from '../components/ui/Icons.tsx'

export function ExamSetupPage() {
  const { testId: routeTestId, paperId: routeParamPaperId } = useParams()
  const [searchParams] = useSearchParams()
  const targetPaperId = routeParamPaperId || searchParams.get('paperId') || ''
  const { language } = useAuth()
  const navigate = useNavigate()
  const isHi = language === 'hi'

  const [papers, setPapers] = useState<AvailablePaperForExam[]>([])
  const [configuredExams, setConfiguredExams] = useState<ExamConfigSummary[]>([])
  const [recentAttempts, setRecentAttempts] = useState<ExamAttemptListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [paperNotice, setPaperNotice] = useState('')

  const [selectedPaper, setSelectedPaper] = useState<AvailablePaperForExam | null>(null)
  const [title, setTitle] = useState('')
  const [durationMinutes, setDurationMinutes] = useState('60')
  const [questionCount, setQuestionCount] = useState('')
  const [correctMarks, setCorrectMarks] = useState('1')
  const [wrongPenalty, setWrongPenalty] = useState('0.25')
  const [unansweredMarks, setUnansweredMarks] = useState('0')
  const [randomize, setRandomize] = useState(false)
  const [allowUnkeyed, setAllowUnkeyed] = useState(false)
  const [fullscreenRequired, setFullscreenRequired] = useState(true)
  const [maxViolations, setMaxViolations] = useState('3')
  const [includeUnverified, setIncludeUnverified] = useState(false)
  const [savingConfig, setSavingConfig] = useState(false)

  const [activeExam, setActiveExam] = useState<ExamConfigSummary | null>(null)
  const [rulesAccepted, setRulesAccepted] = useState(false)
  const [startingExam, setStartingExam] = useState(false)
  const [modalError, setModalError] = useState('')

  const openPaperConfig = useCallback((paper: AvailablePaperForExam) => {
    setSelectedPaper(paper)
    setTitle(`${paper.title} Exam`)
    const initialCount = paper.available_questions
    setDurationMinutes(String(Math.max(15, initialCount)))
    setQuestionCount(String(initialCount))
    setCorrectMarks(String(paper.default_correct_marks || 1))
    setWrongPenalty(String(paper.default_wrong_penalty || 0))
    setUnansweredMarks('0')
    setAllowUnkeyed(!paper.has_verified_keys)
    setIncludeUnverified(Boolean(paper.using_unverified_questions))
    setError('')
    setModalError('')
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([listAvailableExams(), listExamAttempts()])
      .then(([avail, atts]) => {
        if (!active) return
        setPapers(avail.papers)
        setConfiguredExams(avail.configured_exams)
        setRecentAttempts(atts.items)
        setPaperNotice('')
        if (routeTestId) {
          const found = avail.configured_exams.find((e) => e.test_id === routeTestId)
          if (found) {
            setActiveExam(found)
            setModalError('')
          } else {
            getExamConfig(routeTestId)
              .then((cfg) => {
                if (active) {
                  setActiveExam(cfg)
                  setModalError('')
                }
              })
              .catch((issue: unknown) => {
                if (active) {
                  setError(issue instanceof Error ? issue.message : 'Unable to load requested exam configuration.')
                }
              })
          }
        } else if (targetPaperId) {
          const matchedPaper = avail.papers.find((p) => p.paper_id === targetPaperId)
          if (matchedPaper) {
            openPaperConfig(matchedPaper)
          } else {
            setPaperNotice(
              isHi
                ? 'चुने गए पेपर में अभी परीक्षा मोड के लिए पर्याप्त सत्यापित प्रश्न नहीं हैं। कृपया पहले पेपर समीक्षा में कम से कम कुछ प्रश्न सत्यापित करें।'
                : 'The selected paper has no verified questions eligible for Exam Mode yet. Please verify questions or confirm the paper in Review first.',
            )
          }
        }
        setError('')
      })
      .catch((issue: unknown) => {
        if (!active) return
        setError(issue instanceof Error ? issue.message : 'Unable to load Exam Mode workspace.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [routeTestId, targetPaperId, openPaperConfig, isHi])

  async function handleCreateConfig(event: FormEvent) {
    event.preventDefault()
    if (!selectedPaper || savingConfig) return
    setSavingConfig(true)
    setError('')
    try {
      const created = await createExamConfig({
        question_paper_id: selectedPaper.paper_id,
        title: title.trim() || `${selectedPaper.title} Exam`,
        duration_minutes: Math.max(1, Number(durationMinutes) || 30),
        question_count: questionCount.trim() ? Number(questionCount) : null,
        correct_marks: Math.max(0, Number(correctMarks) || 0),
        wrong_penalty: Math.max(0, Number(wrongPenalty) || 0),
        unanswered_marks: Number(unansweredMarks) || 0,
        randomize_questions: randomize,
        allow_unkeyed_questions: allowUnkeyed,
        instructions_text: selectedPaper.instructions_text,
        include_unverified: includeUnverified,
        integrity_policy: {
          fullscreen_required: fullscreenRequired,
          max_total_violations: Math.max(1, Number(maxViolations) || 3),
        },
      })
      setConfiguredExams((prev) => [created, ...prev])
      setSelectedPaper(null)
      setActiveExam(created)
      setRulesAccepted(false)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to configure exam.')
    } finally {
      setSavingConfig(false)
    }
  }

  async function handleStartExam() {
    if (!activeExam || startingExam || !rulesAccepted) return
    setStartingExam(true)
    setError('')
    setModalError('')
    let enteredFullscreen = false
    try {
      if (activeExam.integrity_policy?.fullscreen_required && typeof document !== 'undefined') {
        try {
          if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
            await document.documentElement.requestFullscreen()
            enteredFullscreen = true
          }
        } catch {
          // Browsers may restrict fullscreen in embedded windows; ExamRunner handles state gracefully
        }
      }
      const started = await startExamAttempt(activeExam.test_id)
      navigate(`/student/exams/run/${started.attempt_id}`)
    } catch (issue) {
      if (enteredFullscreen && typeof document !== 'undefined' && document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {})
      }
      const msg = issue instanceof Error ? issue.message : 'Unable to start exam.'
      setError(msg)
      setModalError(msg)
      setStartingExam(false)
    }
  }

  return (
    <section className="mx-auto max-w-6xl space-y-5 p-3.5 sm:space-y-6 sm:p-6">
      <div className="pd-ios-spotlight p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <Badge tone="primary">
              <TimerExamIcon className="h-3.5 w-3.5" />
              <span>{isHi ? 'मोड 2: औपचारिक परीक्षा सिमुलेशन' : 'Mode 2: Timed Examination Simulation'}</span>
            </Badge>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'परीक्षा केंद्र' : 'Exam Mode'}
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed sm:text-sm" style={{ color: 'var(--pd-text-muted)' }}>
              {isHi
                ? 'सर्वर-नियंत्रित टाइमर, प्रश्न पैलेट, ब्राउज़र अखंडता निगरानी और विस्तृत विषयवार रिपोर्ट के साथ वास्तविक परीक्षा का अनुभव करें।'
                : 'Take a timed, distraction-free examination with server-authoritative timing, integrity monitoring, and topic-wise evaluation.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/student/papers" className="pd-btn pd-btn-subtle min-h-[38px] rounded-full px-4 py-1.5 text-xs">
              {isHi ? 'मेरे पेपर चुनें' : 'Select Paper'}
            </Link>
            <Link to="/student/progress" className="pd-btn pd-btn-secondary min-h-[38px] rounded-full px-4 py-1.5 text-xs">
              {isHi ? 'प्रगति डैशबोर्ड' : 'Progress Dashboard'}
            </Link>
          </div>
        </div>
      </div>

      {paperNotice && (
        <AlertBanner
          tone="warning"
          role="alert"
          action={
            targetPaperId ? (
              <Link to={`/student/papers/${targetPaperId}`} className="pd-btn pd-btn-primary min-h-[36px] rounded-full px-3.5 py-1.5 text-xs">
                <span>{isHi ? 'पेपर समीक्षा खोलें' : 'Open Paper Review'}</span>
                <ArrowRightIcon className="h-3.5 w-3.5" />
              </Link>
            ) : undefined
          }
        >
          {paperNotice}
        </AlertBanner>
      )}

      {error && (
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
      )}

      {loading ? (
        <LoadingState message={isHi ? 'परीक्षा विकल्प लोड हो रहे हैं...' : 'Loading Exam Mode papers and configurations...'} rows={3} />
      ) : (
        <>
          {configuredExams.length > 0 && (
            <div className="pd-ios-surface p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'कॉन्फ़िगर की गई परीक्षाएं' : 'Configured Examinations'}
                </h2>
                <Badge tone="neutral">{configuredExams.length}</Badge>
              </div>
              <div className="pd-ios-inset-group divide-y" style={{ borderColor: 'var(--pd-border)' }}>
                {configuredExams.map((exam) => (
                  <div
                    key={exam.test_id}
                    className="pd-ios-inset-row flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                    style={{ borderColor: 'var(--pd-border)' }}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-semibold" style={{ color: 'var(--pd-text)' }}>
                          {exam.title}
                        </p>
                        {exam.randomize_questions && <Badge tone="neutral">Randomized</Badge>}
                      </div>
                      <p className="text-xs tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                        {exam.total_questions} {isHi ? 'प्रश्न' : 'Qs'} · {exam.duration_minutes}{' '}
                        {isHi ? 'मिनट' : 'min'} · Max {exam.max_marks} marks (+{exam.correct_marks} / -{exam.wrong_penalty})
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {exam.active_attempt_id ? (
                        <Link
                          to={`/student/exams/run/${exam.active_attempt_id}`}
                          className="pd-btn pd-btn-primary min-h-[38px] rounded-full px-4 py-1.5 text-xs"
                        >
                          {isHi ? 'सक्रिय परीक्षा जारी रखें' : 'Resume Active Exam'}
                        </Link>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          pill
                          disabled={!exam.is_available_now}
                          onClick={() => {
                            setActiveExam(exam)
                            setRulesAccepted(false)
                            setModalError('')
                          }}
                        >
                          {exam.is_available_now
                            ? isHi
                              ? 'निर्देश पढ़ें व शुरू करें'
                              : 'Instructions & Start'
                            : isHi
                              ? 'उपलब्ध नहीं'
                              : 'Outside Window'}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="pd-ios-surface p-5 sm:p-6 space-y-4">
            <h2 className="text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'सत्यापित पेपर से नई परीक्षा बनाएं' : 'Create Timed Exam from Verified Paper'}
            </h2>
            {papers.length === 0 ? (
              <EmptyState
                icon={<DocumentStackIcon className="h-5 w-5" />}
                title={isHi ? 'अभी कोई सत्यापित पेपर उपलब्ध नहीं' : 'No verified or published papers yet'}
                description={
                  isHi
                    ? 'पहले "मेरे पेपर" में PDF अपलोड करें और कम से कम कुछ प्रश्न सत्यापित करें।'
                    : 'Upload a PDF in My Papers and verify at least one question before creating a timed exam.'
                }
                action={
                  <Link to="/student/papers" className="pd-btn pd-btn-primary rounded-full px-5 py-2 text-xs">
                    {isHi ? 'मेरे पेपर खोलें' : 'Go to My Papers'}
                  </Link>
                }
              />
            ) : (
              <div className="pd-ios-inset-group divide-y" style={{ borderColor: 'var(--pd-border)' }}>
                {papers.map((paper) => (
                  <div
                    key={paper.paper_id}
                    className="pd-ios-inset-row flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                    style={{ borderColor: 'var(--pd-border)' }}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-semibold" style={{ color: 'var(--pd-text)' }}>
                          {paper.title}
                        </p>
                        {paper.using_unverified_questions ? (
                          <Badge tone="neutral">
                            {isHi ? 'समीक्षाधीन' : 'Extracted · Draft'}
                          </Badge>
                        ) : paper.is_partially_verified ? (
                          <Badge tone="primary">
                            {isHi ? 'आंशिक सत्यापित' : 'Partially verified'}
                          </Badge>
                        ) : null}
                        {!paper.has_verified_keys && (
                          <Badge tone="warning">
                            {isHi ? 'बिना सत्यापित कुंजी' : 'No verified keys'}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                        {paper.available_questions} {isHi ? 'प्रश्न' : 'questions'}
                        {paper.total_playable_questions && paper.total_playable_questions > paper.available_questions
                          ? ` (${paper.total_playable_questions} ${isHi ? 'कुल निकाले गए' : 'total extracted'})`
                          : ''}{' '}
                        · {paper.verified_answers_count} {isHi ? 'सत्यापित उत्तर' : 'verified answer keys'}
                      </p>
                    </div>
                    {!paper.institution_id ? (
                      <Button type="button" variant="subtle" size="sm" pill onClick={() => openPaperConfig(paper)}>
                        {isHi ? 'परीक्षा सेटअप करें' : 'Configure Exam'}
                      </Button>
                    ) : (
                      <Badge tone="neutral">
                        {isHi ? 'संस्थान परीक्षा ऊपर उपलब्ध है' : 'Institute exam configured by teacher'}
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {recentAttempts.length > 0 && (
            <div className="pd-ios-surface p-5 sm:p-6 space-y-4">
              <h2 className="text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'पिछली परीक्षाएं और रिपोर्ट' : 'Exam Attempts & Reports'}
              </h2>
              <div className="pd-ios-inset-group divide-y" style={{ borderColor: 'var(--pd-border)' }}>
                {recentAttempts.map((att) => (
                  <div
                    key={att.attempt_id}
                    className="pd-ios-inset-row flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                    style={{ borderColor: 'var(--pd-border)' }}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-semibold" style={{ color: 'var(--pd-text)' }}>
                          {att.exam_title}
                        </p>
                        <Badge tone={att.status === 'submitted' ? 'success' : att.status === 'in_progress' ? 'warning' : 'neutral'}>
                          {att.status}
                        </Badge>
                      </div>
                      <p className="text-xs tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                        {att.submission_reason ? `${att.submission_reason} · ` : ''}
                        {att.total_questions} {isHi ? 'प्रश्न' : 'Qs'}
                        {att.score != null &&
                          ` · Score ${att.score}${att.max_possible_score != null ? ` / ${att.max_possible_score}` : ''}`}
                        {att.accuracy_pct != null ? ` · Accuracy ${att.accuracy_pct}%` : ''}
                      </p>
                    </div>
                    {att.status === 'in_progress' ? (
                      <Link
                        to={`/student/exams/run/${att.attempt_id}`}
                        className="pd-btn pd-btn-primary min-h-[38px] rounded-full px-4 py-1.5 text-xs"
                      >
                        {isHi ? 'जारी रखें' : 'Resume'}
                      </Link>
                    ) : (
                      <Link
                        to={`/student/exams/report/${att.attempt_id}`}
                        className="pd-btn pd-btn-secondary min-h-[38px] rounded-full px-4 py-1.5 text-xs"
                      >
                        {isHi ? 'रिपोर्ट व विश्लेषण देखें' : 'View Performance Report'}
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Modal 1: Configure Student Exam */}
      <ModalShell open={Boolean(selectedPaper)} onClose={() => setSelectedPaper(null)} labelledBy="config-exam-title">
        {selectedPaper && (
          <form onSubmit={handleCreateConfig} className="space-y-4">
            <div className="pr-10">
              <h2 id="config-exam-title" className="text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'परीक्षा विन्यास' : 'Configure Timed Exam'}
              </h2>
            </div>

            <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'परीक्षा का शीर्षक' : 'Exam Title'}
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="pd-input mt-1.5 w-full px-3.5 py-2 text-sm font-normal"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'अवधि (मिनट)' : 'Duration (minutes)'}
                <input
                  required
                  type="number"
                  min={1}
                  max={600}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  className="pd-input mt-1.5 w-full px-3.5 py-2 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                {isHi
                  ? `प्रश्न संख्या (अधिकतम ${includeUnverified && selectedPaper.total_playable_questions ? selectedPaper.total_playable_questions : selectedPaper.available_questions})`
                  : `Questions (max ${includeUnverified && selectedPaper.total_playable_questions ? selectedPaper.total_playable_questions : selectedPaper.available_questions})`}
                <input
                  required
                  type="number"
                  min={1}
                  max={
                    includeUnverified && selectedPaper.total_playable_questions
                      ? selectedPaper.total_playable_questions
                      : selectedPaper.available_questions
                  }
                  value={questionCount}
                  onChange={(e) => setQuestionCount(e.target.value)}
                  className="pd-input mt-1.5 w-full px-3.5 py-2 text-sm font-normal"
                />
              </label>
            </div>

            {selectedPaper.total_playable_questions &&
              selectedPaper.total_playable_questions > selectedPaper.available_questions && (
                <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium" style={{ color: 'var(--pd-text)' }}>
                  <input
                    type="checkbox"
                    checked={includeUnverified}
                    onChange={(e) => {
                      const next = e.target.checked
                      setIncludeUnverified(next)
                      setQuestionCount(
                        String(
                          next
                            ? selectedPaper.total_playable_questions ?? selectedPaper.available_questions
                            : selectedPaper.available_questions,
                        ),
                      )
                    }}
                    className="h-4 w-4 rounded accent-[#635BFF]"
                  />
                  <span>
                    {isHi
                      ? `सभी अनसत्यापित निकाले गए प्रश्न भी शामिल करें (कुल ${selectedPaper.total_playable_questions})`
                      : `Include all extracted unverified questions as well (${selectedPaper.total_playable_questions} total)`}
                  </span>
                </label>
              )}

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'सही उत्तर अंक' : 'Correct Marks (+)'}
                <input
                  type="number"
                  step="0.25"
                  min={0}
                  value={correctMarks}
                  onChange={(e) => setCorrectMarks(e.target.value)}
                  className="pd-input mt-1.5 w-full px-3.5 py-2 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'नकारात्मक अंक (कटौती)' : 'Wrong Penalty (-)'}
                <input
                  type="number"
                  step="0.25"
                  min={0}
                  value={wrongPenalty}
                  onChange={(e) => setWrongPenalty(e.target.value)}
                  className="pd-input mt-1.5 w-full px-3.5 py-2 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'बिना उत्तर अंक' : 'Unanswered Marks'}
                <input
                  type="number"
                  step="0.25"
                  value={unansweredMarks}
                  onChange={(e) => setUnansweredMarks(e.target.value)}
                  className="pd-input mt-1.5 w-full px-3.5 py-2 text-sm font-normal"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'अधिकतम उल्लंघन सीमा (ऑटो-सबमिट)' : 'Max Integrity Violations (Auto-submit)'}
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={maxViolations}
                  onChange={(e) => setMaxViolations(e.target.value)}
                  className="pd-input mt-1.5 w-full px-3.5 py-2 text-sm font-normal"
                />
              </label>
              <div className="flex flex-col justify-end gap-2.5 text-xs font-medium" style={{ color: 'var(--pd-text)' }}>
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input type="checkbox" checked={fullscreenRequired} onChange={(e) => setFullscreenRequired(e.target.checked)} className="h-4 w-4 rounded accent-[#635BFF]" />
                  <span>{isHi ? 'फुलस्क्रीन आवश्यक रखें' : 'Require Fullscreen Mode'}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input type="checkbox" checked={randomize} onChange={(e) => setRandomize(e.target.checked)} className="h-4 w-4 rounded accent-[#635BFF]" />
                  <span>{isHi ? 'प्रश्न क्रम रैंडम करें' : 'Randomize question order'}</span>
                </label>
              </div>
            </div>

            {!selectedPaper.has_verified_keys && (
              <AlertBanner tone="warning">
                <label className="flex cursor-pointer items-center gap-2.5 text-xs">
                  <input type="checkbox" checked={allowUnkeyed} onChange={(e) => setAllowUnkeyed(e.target.checked)} className="h-4 w-4 rounded accent-[#635BFF]" />
                  <span>
                    {isHi
                      ? 'इस पेपर में सत्यापित उत्तर कुंजी नहीं है; अनमूल्यांकित परीक्षा की स्पष्ट अनुमति दें।'
                      : 'This paper lacks verified answer keys; explicitly allow unscored examination.'}
                  </span>
                </label>
              </AlertBanner>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" size="sm" pill onClick={() => setSelectedPaper(null)}>
                {isHi ? 'रद्द करें' : 'Cancel'}
              </Button>
              <Button type="submit" size="md" pill disabled={savingConfig}>
                {savingConfig
                  ? isHi
                    ? 'सहेजा जा रहा है...'
                    : 'Saving...'
                  : isHi
                    ? 'आगे बढ़ें: निर्देश देखें'
                    : 'Continue to Instructions'}
              </Button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Modal 2: Instructions & Rules Confirmation */}
      <ModalShell open={Boolean(activeExam)} onClose={() => setActiveExam(null)} labelledBy="exam-rules-title">
        {activeExam && (
          <div className="space-y-4">
            <div className="pr-10">
              <Badge tone="primary">
                <ShieldCheckIcon className="h-3.5 w-3.5" />
                <span>{isHi ? 'परीक्षा निर्देश और नियम' : 'Examination Instructions & Rules'}</span>
              </Badge>
              <h2 id="exam-rules-title" className="mt-2 text-xl font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                {activeExam.title}
              </h2>
            </div>

            <div className="pd-surface-2 grid grid-cols-2 gap-3 rounded-2xl p-4 text-xs sm:grid-cols-4">
              <div>
                <p style={{ color: 'var(--pd-text-muted)' }}>{isHi ? 'प्रश्न' : 'Questions'}</p>
                <p className="mt-0.5 text-sm font-bold tabular-nums" style={{ color: 'var(--pd-text)' }}>
                  {activeExam.total_questions}
                </p>
              </div>
              <div>
                <p style={{ color: 'var(--pd-text-muted)' }}>{isHi ? 'अवधि' : 'Duration'}</p>
                <p className="mt-0.5 text-sm font-bold tabular-nums" style={{ color: 'var(--pd-text)' }}>
                  {activeExam.duration_minutes} min
                </p>
              </div>
              <div>
                <p style={{ color: 'var(--pd-text-muted)' }}>{isHi ? 'अधिकतम अंक' : 'Max Marks'}</p>
                <p className="mt-0.5 text-sm font-bold tabular-nums" style={{ color: 'var(--pd-text)' }}>
                  {activeExam.max_marks}
                </p>
              </div>
              <div>
                <p style={{ color: 'var(--pd-text-muted)' }}>{isHi ? 'अंकन' : 'Marking'}</p>
                <p className="mt-0.5 text-sm font-bold tabular-nums" style={{ color: 'var(--pd-text)' }}>
                  +{activeExam.correct_marks} / -{activeExam.wrong_penalty}
                </p>
              </div>
            </div>

            <div
              className="max-h-44 overflow-y-auto rounded-2xl border p-3.5 text-xs leading-relaxed whitespace-pre-wrap"
              style={{ borderColor: 'var(--pd-border)', color: 'var(--pd-text-muted)' }}
            >
              {activeExam.instructions_text}
            </div>

            <AlertBanner tone="warning">
              <p className="font-semibold">
                {isHi ? 'ब्राउज़र अखंडता निगरानी नीति:' : 'Browser Integrity Monitoring Notice:'}
              </p>
              <p className="mt-1">
                {isHi
                  ? `यह परीक्षा ब्राउज़र टैब बदलने, विंडो फ़ोकस खोने, फुलस्क्रीन से बाहर निकलने और कॉपी/पेस्ट प्रयासों को लॉग करती है (अधिकतम अनुमति: ${activeExam.integrity_policy.max_total_violations})। यह एक मानक ब्राउज़र निगरानी है, पूर्ण लॉक-डाउन ब्राउज़र नहीं है।`
                  : `This interface monitors tab switches, visibility/focus changes, fullscreen exits, and copy/paste attempts (max threshold: ${activeExam.integrity_policy.max_total_violations}). Brief accidental interruptions generate warnings first; this is browser-level monitoring rather than an OS lockdown browser.`}
              </p>
            </AlertBanner>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              <input
                type="checkbox"
                checked={rulesAccepted}
                onChange={(e) => setRulesAccepted(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-[#635BFF]"
              />
              <span>
                {isHi
                  ? 'मैंने सभी परीक्षा निर्देश, समय नियम और अखंडता नीति पढ़ और समझ ली है।'
                  : 'I have read and understood the examination timing, marking, and integrity rules.'}
              </span>
            </label>

            {modalError && (
              <AlertBanner tone="error" role="alert">
                {modalError}
              </AlertBanner>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" size="sm" pill onClick={() => setActiveExam(null)}>
                {isHi ? 'वापस' : 'Back'}
              </Button>
              <Button type="button" size="md" pill disabled={!rulesAccepted || startingExam} onClick={handleStartExam}>
                {startingExam
                  ? isHi
                    ? 'प्रारंभ हो रहा है...'
                    : 'Starting Exam...'
                  : isHi
                    ? 'परीक्षा शुरू करें'
                    : 'Enter Exam Mode'}
              </Button>
            </div>
          </div>
        )}
      </ModalShell>
    </section>
  )
}
