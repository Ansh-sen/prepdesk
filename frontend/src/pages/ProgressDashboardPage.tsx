import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { listDocuments } from '../api/documents.ts'
import type { DocumentSummary } from '../api/documents.ts'
import { getStudentProgressDashboard, listExamAttempts } from '../api/exams.ts'
import type { ExamAttemptListItem, StudentProgressDashboard } from '../api/exams.ts'
import { listPracticeSessions } from '../api/practice.ts'
import type { PracticeSessionListItem } from '../api/practice.ts'
import { useAuth } from '../auth/context.ts'
import { SparkleIcon } from '../components/ui/Icons.tsx'
import {
  AlertBanner,
  Badge,
  Card,
  EmptyState,
  LoadingState,
  ProgressBar,
  StatCard,
} from '../components/ui/Primitives.tsx'

type DailyActivityBucket = {
  dayKey: string
  weekdayLabel: string
  dateLabel: string
  examCount: number
  practiceCount: number
  totalCount: number
}

function toLocalDayKey(isoDate: string | null | undefined): string | null {
  if (!isoDate) return null
  const parsed = new Date(isoDate)
  if (Number.isNaN(parsed.getTime())) return null
  const y = parsed.getFullYear()
  const m = String(parsed.getMonth() + 1).padStart(2, '0')
  const d = String(parsed.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function buildWeeklyActivity(
  exams: ExamAttemptListItem[],
  practices: PracticeSessionListItem[],
  isHi: boolean,
): {
  days: DailyActivityBucket[]
  activeDaysCount: number
  totalActivities7d: number
  examDurationSeconds7d: number
  maxDayCount: number
} {
  const now = new Date()
  const locale = isHi ? 'hi-IN' : 'en-US'
  const dayMap = new Map<string, DailyActivityBucket>()
  const days: DailyActivityBucket[] = []

  for (let offset = 6; offset >= 0; offset -= 1) {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
    const bucket: DailyActivityBucket = {
      dayKey: key,
      weekdayLabel: dt.toLocaleDateString(locale, { weekday: 'short' }),
      dateLabel: dt.toLocaleDateString(locale, { day: 'numeric', month: 'short' }),
      examCount: 0,
      practiceCount: 0,
      totalCount: 0,
    }
    dayMap.set(key, bucket)
    days.push(bucket)
  }

  let examDurationSeconds7d = 0
  for (const ex of exams) {
    const k = toLocalDayKey(ex.submitted_at || ex.started_at)
    if (!k) continue
    const bucket = dayMap.get(k)
    if (bucket) {
      bucket.examCount += 1
      bucket.totalCount += 1
      if (ex.attempt_duration_seconds) {
        examDurationSeconds7d += ex.attempt_duration_seconds
      }
    }
  }

  for (const pr of practices) {
    const k = toLocalDayKey(pr.submitted_at || pr.started_at)
    if (!k) continue
    const bucket = dayMap.get(k)
    if (bucket) {
      bucket.practiceCount += 1
      bucket.totalCount += 1
    }
  }

  let activeDaysCount = 0
  let totalActivities7d = 0
  let maxDayCount = 1
  for (const b of days) {
    if (b.totalCount > 0) activeDaysCount += 1
    totalActivities7d += b.totalCount
    if (b.totalCount > maxDayCount) maxDayCount = b.totalCount
  }

  return { days, activeDaysCount, totalActivities7d, examDurationSeconds7d, maxDayCount }
}

function formatSecondsShort(totalSec: number): string {
  if (totalSec <= 0) return '0m'
  const mins = Math.floor(totalSec / 60)
  const hrs = Math.floor(mins / 60)
  const remMins = mins % 60
  if (hrs > 0) return `${hrs}h ${remMins}m`
  if (mins > 0) return `${mins}m ${totalSec % 60}s`
  return `${totalSec}s`
}

export function ProgressDashboardPage() {
  const { user, language } = useAuth()
  const isHi = language === 'hi'

  const [data, setData] = useState<StudentProgressDashboard | null>(null)
  const [docs, setDocs] = useState<DocumentSummary[]>([])
  const [examAttempts, setExamAttempts] = useState<ExamAttemptListItem[]>([])
  const [practiceSessions, setPracticeSessions] = useState<PracticeSessionListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([
      getStudentProgressDashboard(),
      listDocuments().catch(() => ({ total: 0, items: [] as DocumentSummary[] })),
      listExamAttempts().catch(() => ({ items: [] as ExamAttemptListItem[] })),
      listPracticeSessions().catch(() => ({
        items: [] as PracticeSessionListItem[],
        summary: { total_sessions: 0, total_correct: 0, total_wrong: 0, overall_accuracy_pct: null },
      })),
    ])
      .then(([dash, docsRes, exRes, prRes]) => {
        if (!active) return
        setData(dash)
        setDocs(docsRes.items)
        setExamAttempts(exRes.items)
        setPracticeSessions(prRes.items)
        setError('')
      })
      .catch((issue: unknown) => {
        if (!active) return
        setError(issue instanceof Error ? issue.message : 'Unable to load progress dashboard.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  if (loading) {
    return <LoadingState message={isHi ? 'प्रगति व विश्लेषण लोड हो रहा है...' : 'Loading your learning dashboard...'} rows={4} />
  }

  const inProgressExam = examAttempts.find((a) => a.status === 'in_progress') ?? null
  const inProgressPractice = practiceSessions.find((s) => s.status === 'in_progress') ?? null
  const papersNeedingReview = docs.filter((d) => ['needs_review', 'review_required'].includes(d.status))
  const readyPapers = docs.filter(
    (d) =>
      d.questions_count > 0 &&
      ['published', 'verified', 'ready', 'needs_review'].includes(d.status),
  )

  const weekly = buildWeeklyActivity(examAttempts, practiceSessions, isHi)
  const primaryRec = data?.recommendations?.[0] ?? null

  const firstName = user?.full_name?.trim() || (isHi ? 'छात्र' : 'Learner')

  return (
    <section className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      {/* 1. Welcome Section */}
      <Card panel className="p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="primary">{isHi ? 'व्यक्तिगत लर्निंग हब' : 'Student Dashboard'}</Badge>
              {user?.target_examination && <Badge tone="violet">{user.target_examination}</Badge>}
            </div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl" style={{ color: 'var(--pd-text)' }}>
              {isHi ? `स्वागत है, ${firstName}` : `Welcome back, ${firstName}`}
            </h1>
            <p className="max-w-2xl text-sm" style={{ color: 'var(--pd-text-muted)' }}>
              {isHi
                ? 'आपकी परीक्षा तैयारी, साप्ताहिक अध्ययन निरंतरता, विषयवार सटीकता और अगले अभ्यास के स्पष्ट चरण।'
                : 'Structured study activity, verified topic mastery, and timed exam performance built directly from your completed sessions.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/student/papers" className="pd-btn pd-btn-secondary px-3.5 py-2 text-xs">
              {isHi ? 'PDF अपलोड / पेपर' : 'My Papers'}
            </Link>
            <Link to="/student/practice" className="pd-btn pd-btn-subtle px-3.5 py-2 text-xs">
              {isHi ? 'अभ्यास मोड' : 'Practice Mode'}
            </Link>
            <Link to="/student/exams" className="pd-btn pd-btn-primary px-4 py-2 text-xs">
              {isHi ? 'परीक्षा मोड' : 'Exam Mode'}
            </Link>
          </div>
        </div>

        {data && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard
              label={isHi ? 'पूर्ण परीक्षाएं' : 'Completed Exams'}
              value={data.exam_summary.total_completed_exams}
              tone="primary"
            />
            <StatCard
              label={isHi ? 'औसत स्कोर' : 'Avg Exam Score'}
              value={data.exam_summary.average_percentage != null ? `${data.exam_summary.average_percentage}%` : '—'}
              tone="info"
            />
            <StatCard
              label={isHi ? 'सर्वश्रेष्ठ स्कोर' : 'Best Exam Score'}
              value={data.exam_summary.best_percentage != null ? `${data.exam_summary.best_percentage}%` : '—'}
              tone="success"
            />
            <StatCard
              label={isHi ? 'औसत सटीकता' : 'Avg Exam Accuracy'}
              value={data.exam_summary.average_accuracy_pct != null ? `${data.exam_summary.average_accuracy_pct}%` : '—'}
              tooltip={
                isHi
                  ? 'सही उत्तर / कुल मूल्यांकित प्रयासों का प्रतिशत'
                  : 'Calculated as correct answers divided by scored attempts across completed exams.'
              }
              tone="violet"
            />
            <StatCard
              label={isHi ? 'अभ्यास सत्र' : 'Practice Sessions'}
              value={data.practice_summary.total_completed_practice_sessions}
              sublabel={`${docs.length} ${isHi ? 'पेपर' : 'papers'}`}
              tone="neutral"
            />
          </div>
        )}
      </Card>

      {error && (
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
      )}

      {data && (
        <>
          {/* 2. Recommended Next Action & 3. Continue Learning */}
          <div className="grid gap-6 lg:grid-cols-12">
            {/* 2. Recommended Next Action (Riiid AI insight) */}
            <Card panel className="lg:col-span-5 flex flex-col justify-between p-5 space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="violet">
                    <SparkleIcon className="h-3.5 w-3.5" />
                    {isHi ? 'अनुशंसित अगला कदम' : 'Recommended Next Action'}
                  </Badge>
                </div>

                {primaryRec ? (
                  <div className="space-y-2">
                    <h2 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                      {primaryRec.title}
                    </h2>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                      {primaryRec.reason}
                    </p>
                  </div>
                ) : inProgressExam ? (
                  <div className="space-y-2">
                    <h2 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                      {isHi ? 'अधूरी परीक्षा जारी रखें' : `Resume ${inProgressExam.exam_title}`}
                    </h2>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                      {isHi
                        ? 'आपकी समयबद्ध परीक्षा अभी प्रगति में है।'
                        : 'You have an active timed examination waiting in Exam Mode.'}
                    </p>
                  </div>
                ) : readyPapers.length > 0 ? (
                  <div className="space-y-2">
                    <h2 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                      {isHi
                        ? `"${readyPapers[0].title}" पर समयबद्ध परीक्षा दें`
                        : `Attempt Timed Exam: ${readyPapers[0].title}`}
                    </h2>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                      {isHi
                        ? `${readyPapers[0].verified_answers_count} सत्यापित उत्तरों के साथ वास्तविक परीक्षा विश्लेषण प्राप्त करें।`
                        : `${readyPapers[0].questions_count} extracted questions (${readyPapers[0].verified_answers_count} verified keys) ready for timed simulation.`}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <h2 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                      {isHi ? 'अपना पहला प्रश्न पत्र अपलोड करें' : 'Upload Your First Question Paper'}
                    </h2>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                      {isHi
                        ? 'PDF अपलोड करें ताकि Prepdesk प्रश्न निकालकर व्यक्तिगत अभ्यास और परीक्षा तैयार कर सके।'
                        : 'Upload a competitive exam PDF to extract structured questions, verify keys, and unlock analytics.'}
                    </p>
                  </div>
                )}
              </div>

              <div className="pt-2">
                {primaryRec ? (
                  <Link
                    to={primaryRec.type === 'practice_repeated_incorrect' ? '/student/practice' : '/student/exams'}
                    className="pd-btn pd-btn-primary w-full px-4 py-2 text-xs"
                  >
                    {primaryRec.type === 'practice_repeated_incorrect'
                      ? isHi
                        ? 'गलत प्रश्नों का अभ्यास करें →'
                        : 'Practice Incorrect Questions →'
                      : isHi
                        ? 'परीक्षा मोड में सुधार करें →'
                        : 'Start Recommended Practice →'}
                  </Link>
                ) : inProgressExam ? (
                  <Link
                    to={`/student/exams/run/${inProgressExam.attempt_id}`}
                    className="pd-btn pd-btn-primary w-full px-4 py-2 text-xs"
                  >
                    {isHi ? 'सक्रिय परीक्षा जारी रखें →' : 'Resume Active Exam →'}
                  </Link>
                ) : readyPapers.length > 0 ? (
                  <Link
                    to={`/student/exams/paper/${readyPapers[0].id}`}
                    className="pd-btn pd-btn-primary w-full px-4 py-2 text-xs"
                  >
                    {isHi ? 'परीक्षा सेटअप खोलें →' : 'Configure Timed Exam →'}
                  </Link>
                ) : (
                  <Link to="/student/papers" className="pd-btn pd-btn-primary w-full px-4 py-2 text-xs">
                    {isHi ? 'PDF अपलोड करें →' : 'Upload PDF Paper →'}
                  </Link>
                )}
              </div>
            </Card>

            {/* 3. Continue Learning (Xueersi structured resume modules) */}
            <Card panel className="lg:col-span-7 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'सीखना जारी रखें / Continue Learning' : 'Continue Learning'}
                </h2>
                <Link to="/student/papers" className="text-xs font-semibold hover:underline" style={{ color: 'var(--pd-primary)' }}>
                  {isHi ? 'सभी पेपर देखें' : 'All Papers →'}
                </Link>
              </div>

              {!inProgressExam && !inProgressPractice && papersNeedingReview.length === 0 && readyPapers.length === 0 ? (
                <EmptyState
                  title={isHi ? 'अभी कोई सक्रिय मॉड्यूल नहीं' : 'No active study modules yet'}
                  description={
                    isHi
                      ? 'शुरू करने के लिए एक प्रश्न पत्र PDF अपलोड करें या अभ्यास सत्र प्रारंभ करें।'
                      : 'Upload a PDF paper or begin a practice session to pick up where you left off.'
                  }
                  action={
                    <Link to="/student/papers" className="pd-btn pd-btn-primary px-4 py-2 text-xs">
                      {isHi ? 'पेपर अपलोड करें' : 'Upload Question Paper'}
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-2.5">
                  {inProgressExam && (
                    <div className="pd-surface-2 flex flex-wrap items-center justify-between gap-3 p-3.5">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="warning">{isHi ? 'सक्रिय परीक्षा' : 'Active Exam'}</Badge>
                          <span className="truncate text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
                            {inProgressExam.exam_title}
                          </span>
                        </div>
                        <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                          {inProgressExam.total_questions} {isHi ? 'प्रश्न · चल रहा प्रयास' : 'questions · In progress'}
                        </p>
                      </div>
                      <Link
                        to={`/student/exams/run/${inProgressExam.attempt_id}`}
                        className="pd-btn pd-btn-primary px-3.5 py-1.5 text-xs"
                      >
                        {isHi ? 'जारी रखें' : 'Resume'}
                      </Link>
                    </div>
                  )}

                  {inProgressPractice && (
                    <div className="pd-surface-2 flex flex-wrap items-center justify-between gap-3 p-3.5">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="info">{isHi ? 'अभ्यास प्रगति में' : 'Practice In Progress'}</Badge>
                          <span className="truncate text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
                            {inProgressPractice.paper_title}
                          </span>
                        </div>
                        <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                          {inProgressPractice.selected_count} {isHi ? 'चयनित प्रश्न' : 'selected questions'} · {inProgressPractice.selection_mode}
                        </p>
                      </div>
                      <Link
                        to={`/student/practice/${inProgressPractice.session_id}`}
                        className="pd-btn pd-btn-subtle px-3.5 py-1.5 text-xs"
                      >
                        {isHi ? 'जारी रखें' : 'Continue'}
                      </Link>
                    </div>
                  )}

                  {papersNeedingReview.slice(0, 2).map((doc) => {
                    const verifiedCount = doc.verified_answers_count
                    const totalQ = Math.max(1, doc.questions_count)
                    return (
                      <div key={doc.id} className="pd-surface-2 flex flex-wrap items-center justify-between gap-3 p-3.5">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone="warning">{isHi ? 'समीक्षा बाकी' : 'Needs Review'}</Badge>
                            <span className="truncate text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
                              {doc.title}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="w-32">
                              <ProgressBar value={verifiedCount} max={totalQ} tone="warning" height="6px" />
                            </div>
                            <span className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                              {verifiedCount}/{doc.questions_count} {isHi ? 'सत्यापित' : 'verified'}
                            </span>
                          </div>
                        </div>
                        <Link to={`/student/papers/${doc.id}`} className="pd-btn pd-btn-secondary px-3.5 py-1.5 text-xs">
                          {isHi ? 'समीक्षा करें' : 'Review Paper'}
                        </Link>
                      </div>
                    )
                  })}

                  {!inProgressExam && !inProgressPractice && papersNeedingReview.length === 0 && readyPapers.slice(0, 2).map((doc) => (
                    <div key={doc.id} className="pd-surface-2 flex flex-wrap items-center justify-between gap-3 p-3.5">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="success">{isHi ? 'तैयार' : 'Ready'}</Badge>
                          <span className="truncate text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
                            {doc.title}
                          </span>
                        </div>
                        <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                          {doc.questions_count} {isHi ? 'प्रश्न' : 'questions'} · {doc.verified_answers_count} {isHi ? 'उत्तर कुंजी' : 'verified keys'}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Link to={`/student/practice`} className="pd-btn pd-btn-secondary px-3 py-1.5 text-xs">
                          {isHi ? 'अभ्यास' : 'Practice'}
                        </Link>
                        <Link to={`/student/exams/paper/${doc.id}`} className="pd-btn pd-btn-primary px-3 py-1.5 text-xs">
                          {isHi ? 'परीक्षा' : 'Exam'}
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* 4. Recent Exam Results & 5. Weekly Study Activity (Studyplus-inspired) */}
          <div className="grid gap-6 lg:grid-cols-12">
            {/* 4. Recent Exam Results */}
            <Card panel className="lg:col-span-7 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'हाल के परीक्षा परिणाम / Recent Exam Results' : 'Recent Exam Results'}
                </h2>
                <Link to="/student/exams" className="text-xs font-semibold hover:underline" style={{ color: 'var(--pd-primary)' }}>
                  {isHi ? 'सभी परीक्षाएं' : 'View Exams →'}
                </Link>
              </div>

              {data.exam_summary.recent_exams.length === 0 ? (
                <EmptyState
                  title={isHi ? 'अभी कोई पूर्ण परीक्षा नहीं' : 'No completed timed exams yet'}
                  description={
                    isHi
                      ? 'परीक्षा मोड में एक परीक्षण पूरा करें — स्कोर, समय और विषयवार सटीकता यहाँ दिखाई देगी।'
                      : 'Finish a timed exam in Exam Mode to track your score, accuracy, and speed here.'
                  }
                  action={
                    <Link to="/student/exams" className="pd-btn pd-btn-primary px-4 py-2 text-xs">
                      {isHi ? 'परीक्षा शुरू करें' : 'Open Exam Mode'}
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {data.exam_summary.recent_exams.slice(0, 5).map((ex) => {
                    const pct = ex.percentage ?? 0
                    const tone = pct >= 75 ? 'success' : pct >= 50 ? 'primary' : 'error'
                    return (
                      <div key={ex.attempt_id} className="pd-surface-2 space-y-2.5 p-3.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold" style={{ color: 'var(--pd-text)' }}>
                              {ex.title}
                            </p>
                            <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                              {ex.submitted_at ? new Date(ex.submitted_at).toLocaleDateString() : '—'} ·{' '}
                              <span style={{ color: 'var(--pd-success-ink)' }}>{ex.correct_count}✓</span>{' '}
                              <span style={{ color: 'var(--pd-error-ink)' }}>{ex.wrong_count}✗</span>{' '}
                              <span>{ex.skipped_count}–</span> ·{' '}
                              {Math.round(ex.avg_time_per_question_ms / 1000)}s/Q
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge tone={tone}>
                              {ex.score}
                              {ex.max_possible_score != null ? ` / ${ex.max_possible_score}` : ''}
                              {ex.percentage != null ? ` (${ex.percentage}%)` : ''}
                            </Badge>
                            <Link
                              to={`/student/exams/report/${ex.attempt_id}`}
                              className="pd-btn pd-btn-secondary px-2.5 py-1 text-xs"
                            >
                              {isHi ? 'रिपोर्ट' : 'Report'}
                            </Link>
                          </div>
                        </div>
                        <ProgressBar value={pct} max={100} tone={tone} height="6px" label={ex.title} />
                      </div>
                    )
                  })}
                </div>
              )}
            </Card>

            {/* 5. Weekly Study Activity (Studyplus consistency tracker) */}
            <Card panel className="lg:col-span-5 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                    {isHi ? 'साप्ताहिक अध्ययन गतिविधि / Weekly Activity' : 'Weekly Study Activity'}
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                    {isHi ? 'पिछले 7 दिनों में दर्ज अभ्यास व परीक्षा सत्र' : 'Real sessions recorded over the last 7 days'}
                  </p>
                </div>
                <Badge tone={weekly.activeDaysCount > 0 ? 'success' : 'neutral'}>
                  {weekly.activeDaysCount}/7 {isHi ? 'सक्रिय दिन' : 'days'}
                </Badge>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="pd-surface-2 p-2.5 text-center">
                  <p className="text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                    {isHi ? 'सत्र (7 दिन)' : 'Sessions (7d)'}
                  </p>
                  <p className="mt-0.5 text-lg font-bold tabular-nums" style={{ color: 'var(--pd-text)' }}>
                    {weekly.totalActivities7d}
                  </p>
                </div>
                <div className="pd-surface-2 p-2.5 text-center">
                  <p className="text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                    {isHi ? 'सक्रिय दिन' : 'Active Days'}
                  </p>
                  <p className="mt-0.5 text-lg font-bold tabular-nums" style={{ color: 'var(--pd-success)' }}>
                    {weekly.activeDaysCount} / 7
                  </p>
                </div>
                <div className="pd-surface-2 p-2.5 text-center">
                  <p className="text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                    {isHi ? 'परीक्षा समय' : 'Exam Time'}
                  </p>
                  <p className="mt-0.5 text-lg font-bold tabular-nums" style={{ color: 'var(--pd-primary)' }}>
                    {formatSecondsShort(weekly.examDurationSeconds7d)}
                  </p>
                </div>
              </div>

              {/* 7-day bar visualization */}
              <div className="rounded-xl border p-4" style={{ borderColor: 'var(--pd-border)', backgroundColor: 'var(--pd-surface-2)' }}>
                <div className="flex h-28 items-end justify-between gap-2">
                  {weekly.days.map((day) => {
                    const heightPct = day.totalCount === 0 ? 6 : Math.max(20, Math.round((day.totalCount / weekly.maxDayCount) * 100))
                    return (
                      <div key={day.dayKey} className="flex flex-1 flex-col items-center gap-1.5">
                        <span className="text-[11px] font-semibold tabular-nums" style={{ color: day.totalCount > 0 ? 'var(--pd-text)' : 'var(--pd-text-muted)' }}>
                          {day.totalCount}
                        </span>
                        <div className="flex h-16 w-full max-w-8 items-end justify-center overflow-hidden rounded-md" style={{ backgroundColor: 'var(--pd-surface)' }}>
                          <div
                            className="pd-progress-fill w-full rounded-t-md"
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor: day.totalCount > 0 ? 'var(--pd-primary)' : 'var(--pd-border)',
                            }}
                            title={`${day.dateLabel}: ${day.examCount} exam(s), ${day.practiceCount} practice`}
                          />
                        </div>
                        <span className="text-[11px] font-medium" style={{ color: 'var(--pd-text-muted)' }}>
                          {day.weekdayLabel}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {weekly.totalActivities7d === 0 && (
                <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi
                    ? 'पिछले 7 दिनों में कोई अध्ययन गतिविधि दर्ज नहीं हुई है। आज एक अभ्यास सत्र शुरू करें!'
                    : 'No study sessions recorded in the past 7 days. Complete a practice or exam session to build consistency.'}
                </p>
              )}
            </Card>
          </div>

          {/* Compatible Trends */}
          {data.cross_paper_comparison_note && (
            <AlertBanner tone="warning">{data.cross_paper_comparison_note}</AlertBanner>
          )}

          {data.compatible_trend_groups.length > 0 && (
            <Card panel className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'संगत परीक्षा तुलना / Compatible Assessment Trends' : 'Compatible Assessment Trends'}
                </h2>
                <span className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? 'समान पेपर के प्रयासों की तुलना' : 'Comparing repeat attempts on identical papers'}
                </span>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {data.compatible_trend_groups.map((grp, idx) => (
                  <div key={grp.paper_id ?? idx} className="pd-surface-2 space-y-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold" style={{ color: 'var(--pd-text)' }}>
                        {grp.paper_title}
                      </span>
                      {grp.is_trend_comparable && grp.latest_accuracy_delta != null ? (
                        <Badge tone={grp.latest_accuracy_delta >= 0 ? 'success' : 'error'}>
                          {grp.latest_accuracy_delta >= 0 ? '+' : ''}
                          {grp.latest_accuracy_delta}% accuracy
                        </Badge>
                      ) : (
                        <Badge tone="neutral">{grp.attempt_count} attempt</Badge>
                      )}
                    </div>
                    <div className="space-y-2">
                      {grp.accuracy_series.map((pt, i) => {
                        const pctVal = Math.max(0, Math.min(100, pt.percentage ?? 0))
                        return (
                          <Link
                            key={pt.attempt_id}
                            to={`/student/exams/report/${pt.attempt_id}`}
                            className="block rounded-lg border p-2.5 transition-colors hover:opacity-95"
                            style={{ backgroundColor: 'var(--pd-surface)', borderColor: 'var(--pd-border)' }}
                          >
                            <div className="flex items-center justify-between text-xs font-medium">
                              <span style={{ color: 'var(--pd-text)' }}>Attempt #{i + 1}</span>
                              <span className="tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                                {pt.percentage != null ? `${pt.percentage}% score` : 'Unscored'} ·{' '}
                                {pt.accuracy_pct != null ? `${pt.accuracy_pct}% acc` : 'No scored Qs'} ·{' '}
                                {Math.round(pt.avg_time_ms / 1000)}s/Q
                              </span>
                            </div>
                            <div className="mt-1.5">
                              <ProgressBar value={pctVal} max={100} tone="primary" height="6px" />
                            </div>
                          </Link>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* 6. Weak Topics, Strong Topics & Structured Subject -> Topic Mastery */}
          <div className="grid gap-6 md:grid-cols-2">
            <Card panel className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold" style={{ color: 'var(--pd-error-ink)' }}>
                  {isHi ? 'कमजोर विषय / Weak Topics' : 'Weak Topics Needing Attention'}
                </h2>
                <Badge tone="error">&lt;55%</Badge>
              </div>
              {data.topic_weaknesses.length === 0 ? (
                <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi
                    ? 'अभी कोई कमजोर सत्यापित विषय चिह्नित नहीं हुआ है (न्यूनतम 3 सत्यापित प्रश्न आवश्यक)।'
                    : 'No weak verified topics below 55% accuracy (requires >=3 verified topic questions).'}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {data.topic_weaknesses.map((t) => (
                    <div key={t.topic_id} className="pd-surface-2 space-y-1.5 p-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold" style={{ color: 'var(--pd-text)' }}>
                          {t.subject} → {t.topic}
                        </span>
                        <span className="font-bold tabular-nums" style={{ color: 'var(--pd-error-ink)' }}>
                          {t.accuracy_pct ?? 0}% ({t.correct_count}/{t.sample_count})
                        </span>
                      </div>
                      <ProgressBar value={t.accuracy_pct ?? 0} max={100} tone="error" height="6px" />
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card panel className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold" style={{ color: 'var(--pd-success-ink)' }}>
                  {isHi ? 'मजबूत विषय / Topic Strengths' : 'Verified Topic Strengths'}
                </h2>
                <Badge tone="success">≥75%</Badge>
              </div>
              {data.topic_strengths.length === 0 ? (
                <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi
                    ? 'अभी पर्याप्त सत्यापित डेटा नहीं है (न्यूनतम 3 प्रश्न और ≥75% सटीकता आवश्यक)।'
                    : 'No verified strong topics yet (requires >=3 questions & >=75% accuracy).'}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {data.topic_strengths.map((t) => (
                    <div key={t.topic_id} className="pd-surface-2 space-y-1.5 p-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold" style={{ color: 'var(--pd-text)' }}>
                          {t.subject} → {t.topic}
                        </span>
                        <span className="font-bold tabular-nums" style={{ color: 'var(--pd-success-ink)' }}>
                          {t.accuracy_pct ?? 0}% ({t.correct_count}/{t.sample_count})
                        </span>
                      </div>
                      <ProgressBar value={t.accuracy_pct ?? 0} max={100} tone="success" height="6px" />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            {/* Repeatedly Incorrect Questions */}
            <Card panel className="p-5 space-y-3">
              <h2 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'बार-बार गलत होने वाले प्रश्न' : 'Repeatedly Incorrect Questions'}
              </h2>
              {data.repeatedly_incorrect_questions.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? 'अभी तक कोई प्रश्न बार-बार गलत नहीं हुआ है।' : 'No repeatedly missed questions recorded yet.'}
                </p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {data.repeatedly_incorrect_questions.map((item) => (
                    <li
                      key={item.question_id}
                      className="rounded-xl border p-3"
                      style={{
                        borderColor: 'var(--pd-error-border)',
                        backgroundColor: 'var(--pd-error-soft)',
                        color: 'var(--pd-text)',
                      }}
                    >
                      <Badge tone="error" className="mr-2">
                        {item.wrong_count}× {isHi ? 'गलत' : 'wrong'}
                      </Badge>
                      {item.topic && (
                        <Badge tone="neutral" className="mr-2">
                          {item.topic}
                        </Badge>
                      )}
                      <span>{item.question_preview}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* 7. Recent Practice Sessions */}
            <Card panel className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'हाल के अभ्यास सत्र / Recent Practice' : 'Recent Practice Sessions'}
                </h2>
                <Link to="/student/practice" className="text-xs font-semibold hover:underline" style={{ color: 'var(--pd-primary)' }}>
                  {isHi ? 'सभी सत्र' : 'All Sessions →'}
                </Link>
              </div>
              {practiceSessions.length === 0 && data.practice_summary.recent_practice_sessions.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? 'अभी तक कोई अभ्यास सत्र पूरा नहीं हुआ है।' : 'No practice sessions recorded yet.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {(practiceSessions.length > 0
                    ? practiceSessions.slice(0, 4).map((s) => ({
                        id: s.session_id,
                        title: s.paper_title,
                        subtitle: `${s.selected_count}/${s.total_paper_questions} ${isHi ? 'प्रश्न' : 'Qs'} · ${s.selection_mode}`,
                        status: s.status,
                        score: s.score,
                        correct: s.correct_count,
                        wrong: s.wrong_count,
                      }))
                    : data.practice_summary.recent_practice_sessions.slice(0, 4).map((s) => ({
                        id: s.attempt_id,
                        title: s.title,
                        subtitle: s.submitted_at ? new Date(s.submitted_at).toLocaleDateString() : 'Practice',
                        status: 'submitted',
                        score: s.score,
                        correct: s.correct_count,
                        wrong: s.wrong_count,
                      }))
                  ).map((item) => (
                    <Link
                      key={item.id}
                      to={`/student/practice/${item.id}`}
                      className="pd-surface-2 flex items-center justify-between gap-3 p-3 transition-colors hover:opacity-95"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                          {item.title}
                        </p>
                        <p className="text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                          {item.subtitle}
                          {item.status === 'submitted' && ` · Score ${item.score ?? 0} (${item.correct ?? 0}✓/${item.wrong ?? 0}✗)`}
                        </p>
                      </div>
                      <Badge tone={item.status === 'submitted' ? 'success' : 'warning'}>
                        {item.status === 'submitted' ? (isHi ? 'परिणाम' : 'Results') : isHi ? 'जारी' : 'Resume'}
                      </Badge>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </section>
  )
}
