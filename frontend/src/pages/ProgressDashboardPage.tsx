import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { listDocuments } from '../api/documents.ts'
import type { DocumentSummary } from '../api/documents.ts'
import { getStudentProgressDashboard, listExamAttempts } from '../api/exams.ts'
import type { ExamAttemptListItem, StudentProgressDashboard } from '../api/exams.ts'
import { listPracticeSessions } from '../api/practice.ts'
import type { PracticeSessionListItem } from '../api/practice.ts'
import { useAuth } from '../auth/context.ts'
import { StudyAnalysisCard } from '../components/dashboard/StudyAnalysisCard.tsx'
import type { DailyActivityBucket, WeeklyActivitySummary } from '../components/dashboard/StudyAnalysisCard.tsx'
import { UserAvatar } from '../components/profile/UserAvatar.tsx'
import {
  BookPracticeIcon,
  ChevronRightIcon,
  DocumentStackIcon,
  SparkleIcon,
  TimerExamIcon,
} from '../components/ui/Icons.tsx'
import {
  AlertBanner,
  Badge,
  InfoTooltip,
  LoadingState,
  ProgressBar,
} from '../components/ui/Primitives.tsx'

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
): WeeklyActivitySummary {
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

export function ProgressDashboardPage() {
  const { user, language } = useAuth()
  const isHi = language === 'hi'

  const [data, setData] = useState<StudentProgressDashboard | null>(null)
  const [docs, setDocs] = useState<DocumentSummary[]>([])
  const [examAttempts, setExamAttempts] = useState<ExamAttemptListItem[]>([])
  const [practiceSessions, setPracticeSessions] = useState<PracticeSessionListItem[]>([])
  const [sessionTab, setSessionTab] = useState<'exams' | 'practice'>('exams')
  const [topicTab, setTopicTab] = useState<'weak' | 'strong'>('weak')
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
        if (
          dash.exam_summary.recent_exams.length === 0 &&
          (prRes.items.length > 0 || dash.practice_summary.recent_practice_sessions.length > 0)
        ) {
          setSessionTab('practice')
        }
        if (dash.topic_weaknesses.length === 0 && dash.topic_strengths.length > 0) {
          setTopicTab('strong')
        }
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
    return (
      <LoadingState
        message={isHi ? 'प्रगति व विश्लेषण लोड हो रहा है...' : 'Loading your learning dashboard...'}
        rows={4}
      />
    )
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

  const recentPracticeItems =
    practiceSessions.length > 0
      ? practiceSessions.slice(0, 4).map((s) => ({
          id: s.session_id,
          title: s.paper_title,
          subtitle: `${s.selected_count}/${s.total_paper_questions} ${isHi ? 'प्रश्न' : 'Qs'} · ${s.selection_mode}`,
          status: s.status,
          score: s.score,
          correct: s.correct_count,
          wrong: s.wrong_count,
        }))
      : (data?.practice_summary.recent_practice_sessions ?? []).slice(0, 4).map((s) => ({
          id: s.attempt_id,
          title: s.title,
          subtitle: s.submitted_at ? new Date(s.submitted_at).toLocaleDateString() : 'Practice',
          status: 'submitted',
          score: s.score,
          correct: s.correct_count,
          wrong: s.wrong_count,
        }))

  return (
    <section className="mx-auto max-w-6xl space-y-5 px-3.5 py-4 sm:space-y-6 sm:p-6">
      {/* 1. Open Editorial Canvas Greeting & Quick-Launch Capsule Toolbar */}
      <div className="flex flex-col gap-3.5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/profile"
            aria-label={isHi ? 'प्रोफ़ाइल खोलें' : 'Open profile'}
            className="hidden shrink-0 rounded-full border p-0.5 sm:inline-flex"
            style={{ borderColor: 'var(--pd-border)', backgroundColor: 'var(--pd-surface)' }}
          >
            <UserAvatar
              profilePictureUrl={user?.profile_picture_url}
              userId={user?.id}
              fullName={user?.full_name}
              size={44}
            />
          </Link>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="text-xs font-semibold tracking-tight"
                style={{ color: 'var(--pd-primary)' }}
              >
                {isHi ? 'लर्निंग हब' : 'Student Dashboard'}
              </span>
              {user?.target_examination && <Badge tone="violet">{user.target_examination}</Badge>}
            </div>
            <h1 className="truncate text-2xl font-bold tracking-tight sm:text-[28px]" style={{ color: 'var(--pd-text)' }}>
              {isHi ? `स्वागत है, ${firstName}` : `Welcome back, ${firstName}`}
            </h1>
            <p className="hidden text-xs sm:block sm:text-sm" style={{ color: 'var(--pd-text-muted)' }}>
              {isHi
                ? 'आपकी परीक्षा तैयारी, साप्ताहिक निरंतरता और सत्यापित विषय पकड़।'
                : 'Study activity, verified topic mastery, and timed exam performance at a glance.'}
            </p>
          </div>
        </div>

        {/* Capsule Shortcut Pills */}
        <div className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:flex-wrap lg:shrink-0">
          <Link
            to="/student/papers"
            style={{ borderRadius: '9999px' }}
            className="pd-btn pd-btn-secondary pd-ios-interactive min-h-[40px] px-2.5 py-1.5 text-xs sm:px-3.5"
          >
            <DocumentStackIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate sm:hidden">{isHi ? 'पेपर' : 'Papers'}</span>
            <span className="hidden sm:inline">{isHi ? 'मेरे पेपर' : 'My Papers'}</span>
          </Link>
          <Link
            to="/student/practice"
            style={{ borderRadius: '9999px' }}
            className="pd-btn pd-btn-subtle pd-ios-interactive min-h-[40px] px-2.5 py-1.5 text-xs sm:px-3.5"
          >
            <BookPracticeIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate sm:hidden">{isHi ? 'अभ्यास' : 'Practice'}</span>
            <span className="hidden sm:inline">{isHi ? 'अभ्यास मोड' : 'Practice Mode'}</span>
          </Link>
          <Link
            to="/student/exams"
            style={{ borderRadius: '9999px' }}
            className="pd-btn pd-btn-primary pd-ios-interactive min-h-[40px] px-2.5 py-1.5 text-xs sm:px-4"
          >
            <TimerExamIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate sm:hidden">{isHi ? 'परीक्षा' : 'Exams'}</span>
            <span className="hidden sm:inline">{isHi ? 'परीक्षा मोड' : 'Exam Mode'}</span>
          </Link>
        </div>
      </div>

      {/* 2. Unified iOS Inset Grouped Performance Matrix (zero bulky mini boxes) */}
      {data && (
        <div
          className="pd-ios-surface overflow-hidden"
          role="region"
          aria-label={isHi ? 'प्रदर्शन सारांश' : 'Performance Summary'}
        >
          <div
            className="grid grid-cols-2 gap-px sm:grid-cols-3 lg:grid-cols-5"
            style={{ backgroundColor: 'var(--pd-border)' }}
          >
            <div className="p-3.5 sm:p-4" style={{ backgroundColor: 'var(--pd-surface)' }}>
              <div className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--pd-primary)' }} />
                <span className="truncate text-[11px] font-medium sm:text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? 'पूर्ण परीक्षाएं' : 'Completed Exams'}
                </span>
              </div>
              <p className="mt-1.5 text-2xl font-bold tracking-tight tabular-nums" style={{ color: 'var(--pd-text)' }}>
                {data.exam_summary.total_completed_exams}
              </p>
            </div>

            <div className="p-3.5 sm:p-4" style={{ backgroundColor: 'var(--pd-surface)' }}>
              <div className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--pd-info)' }} />
                <span className="truncate text-[11px] font-medium sm:text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? 'औसत स्कोर' : 'Avg Exam Score'}
                </span>
              </div>
              <p className="mt-1.5 text-2xl font-bold tracking-tight tabular-nums" style={{ color: 'var(--pd-text)' }}>
                {data.exam_summary.average_percentage != null ? `${data.exam_summary.average_percentage}%` : '—'}
              </p>
            </div>

            <div className="p-3.5 sm:p-4" style={{ backgroundColor: 'var(--pd-surface)' }}>
              <div className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--pd-success)' }} />
                <span className="truncate text-[11px] font-medium sm:text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? 'सर्वश्रेष्ठ स्कोर' : 'Best Exam Score'}
                </span>
              </div>
              <p className="mt-1.5 text-2xl font-bold tracking-tight tabular-nums" style={{ color: 'var(--pd-text)' }}>
                {data.exam_summary.best_percentage != null ? `${data.exam_summary.best_percentage}%` : '—'}
              </p>
            </div>

            <div className="p-3.5 sm:p-4" style={{ backgroundColor: 'var(--pd-surface)' }}>
              <div className="flex items-center justify-between gap-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--pd-accent)' }} />
                  <span className="truncate text-[11px] font-medium sm:text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                    {isHi ? 'औसत सटीकता' : 'Avg Exam Accuracy'}
                  </span>
                </div>
                <InfoTooltip
                  content={
                    isHi
                      ? 'सही उत्तर / कुल मूल्यांकित प्रयासों का प्रतिशत'
                      : 'Calculated as correct answers divided by scored attempts across completed exams.'
                  }
                />
              </div>
              <p className="mt-1.5 text-2xl font-bold tracking-tight tabular-nums" style={{ color: 'var(--pd-text)' }}>
                {data.exam_summary.average_accuracy_pct != null ? `${data.exam_summary.average_accuracy_pct}%` : '—'}
              </p>
            </div>

            <div
              className="col-span-2 flex items-center justify-between gap-3 p-3.5 sm:col-span-2 sm:p-4 lg:col-span-1 lg:flex-col lg:items-stretch lg:justify-between"
              style={{ backgroundColor: 'var(--pd-surface)' }}
            >
              <span className="truncate text-[11px] font-medium sm:text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                {isHi ? 'अभ्यास सत्र' : 'Practice Sessions'}
              </span>
              <div className="flex items-baseline justify-between gap-2 lg:mt-1.5">
                <span className="text-xl font-bold tracking-tight tabular-nums sm:text-2xl" style={{ color: 'var(--pd-text)' }}>
                  {data.practice_summary.total_completed_practice_sessions}
                </span>
                <span className="text-[11px] font-medium sm:text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {docs.length} {isHi ? 'पेपर' : 'papers'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {error && (
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
      )}

      {data && (
        <>
          {/* 3. Recommended Next Action (AI Spotlight) & Continue Learning (Inset List Rows) */}
          <div className="grid gap-4 sm:gap-5 lg:grid-cols-12">
            <section className="pd-ios-spotlight lg:col-span-5 flex flex-col justify-between p-4 sm:p-6 space-y-4">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                    style={{ backgroundColor: 'var(--pd-primary-soft)', color: 'var(--pd-primary)' }}
                  >
                    <SparkleIcon className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-semibold tracking-tight" style={{ color: 'var(--pd-primary-ink)' }}>
                    {isHi ? 'अनुशंसित अगला कदम' : 'Recommended Next Action'}
                  </span>
                </div>

                {primaryRec ? (
                  <div className="space-y-1.5">
                    <h2 className="text-base font-bold sm:text-lg" style={{ color: 'var(--pd-text)' }}>
                      {primaryRec.title}
                    </h2>
                    <p className="text-xs leading-relaxed sm:text-sm" style={{ color: 'var(--pd-text-muted)' }}>
                      {primaryRec.reason}
                    </p>
                  </div>
                ) : inProgressExam ? (
                  <div className="space-y-1.5">
                    <h2 className="text-base font-bold sm:text-lg" style={{ color: 'var(--pd-text)' }}>
                      {isHi ? 'अधूरी परीक्षा जारी रखें' : `Resume ${inProgressExam.exam_title}`}
                    </h2>
                    <p className="text-xs leading-relaxed sm:text-sm" style={{ color: 'var(--pd-text-muted)' }}>
                      {isHi
                        ? 'आपकी समयबद्ध परीक्षा अभी प्रगति में है।'
                        : 'You have an active timed examination waiting in Exam Mode.'}
                    </p>
                  </div>
                ) : readyPapers.length > 0 ? (
                  <div className="space-y-1.5">
                    <h2 className="text-base font-bold sm:text-lg" style={{ color: 'var(--pd-text)' }}>
                      {isHi
                        ? `"${readyPapers[0].title}" पर समयबद्ध परीक्षा दें`
                        : `Attempt Timed Exam: ${readyPapers[0].title}`}
                    </h2>
                    <p className="text-xs leading-relaxed sm:text-sm" style={{ color: 'var(--pd-text-muted)' }}>
                      {isHi
                        ? `${readyPapers[0].verified_answers_count} सत्यापित उत्तरों के साथ वास्तविक परीक्षा विश्लेषण प्राप्त करें।`
                        : `${readyPapers[0].questions_count} questions (${readyPapers[0].verified_answers_count} verified keys) ready for simulation.`}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <h2 className="text-base font-bold sm:text-lg" style={{ color: 'var(--pd-text)' }}>
                      {isHi ? 'अपना पहला प्रश्न पत्र अपलोड करें' : 'Upload Your First Question Paper'}
                    </h2>
                    <p className="text-xs leading-relaxed sm:text-sm" style={{ color: 'var(--pd-text-muted)' }}>
                      {isHi
                        ? 'PDF अपलोड करें ताकि Prepdesk प्रश्न निकालकर व्यक्तिगत अभ्यास और परीक्षा तैयार कर सके।'
                        : 'Upload a competitive exam PDF to extract structured questions and unlock topic intelligence.'}
                    </p>
                  </div>
                )}
              </div>

              <div>
                {primaryRec ? (
                  <Link
                    to={primaryRec.type === 'practice_repeated_incorrect' ? '/student/practice' : '/student/exams'}
                    style={{ borderRadius: '9999px' }}
                    className="pd-btn pd-btn-primary pd-ios-interactive min-h-[44px] w-full px-4 py-2 text-xs sm:text-sm"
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
                    style={{ borderRadius: '9999px' }}
                    className="pd-btn pd-btn-primary pd-ios-interactive min-h-[44px] w-full px-4 py-2 text-xs sm:text-sm"
                  >
                    {isHi ? 'सक्रिय परीक्षा जारी रखें →' : 'Resume Active Exam →'}
                  </Link>
                ) : readyPapers.length > 0 ? (
                  <Link
                    to={`/student/exams/paper/${readyPapers[0].id}`}
                    style={{ borderRadius: '9999px' }}
                    className="pd-btn pd-btn-primary pd-ios-interactive min-h-[44px] w-full px-4 py-2 text-xs sm:text-sm"
                  >
                    {isHi ? 'परीक्षा सेटअप खोलें →' : 'Configure Timed Exam →'}
                  </Link>
                ) : (
                  <Link
                    to="/student/papers"
                    style={{ borderRadius: '9999px' }}
                    className="pd-btn pd-btn-primary pd-ios-interactive min-h-[44px] w-full px-4 py-2 text-xs sm:text-sm"
                  >
                    {isHi ? 'PDF अपलोड करें →' : 'Upload PDF Paper →'}
                  </Link>
                )}
              </div>
            </section>

            {/* Continue Learning — iOS Inset Grouped Disclosure Rows */}
            <section className="pd-ios-surface lg:col-span-7 flex flex-col justify-between p-4 sm:p-6 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'सीखना जारी रखें' : 'Continue Learning'}
                </h2>
                <Link
                  to="/student/papers"
                  className="inline-flex items-center gap-0.5 text-xs font-semibold hover:underline"
                  style={{ color: 'var(--pd-primary)' }}
                >
                  <span>{isHi ? 'सभी पेपर' : 'All Papers'}</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              </div>

              {!inProgressExam && !inProgressPractice && papersNeedingReview.length === 0 && readyPapers.length === 0 ? (
                <Link
                  to="/student/papers"
                  className="pd-ios-inset-group pd-ios-interactive flex min-h-[60px] items-center justify-between gap-3 p-3.5 sm:p-4"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold sm:text-sm" style={{ color: 'var(--pd-text)' }}>
                      {isHi ? 'अभी कोई सक्रिय मॉड्यूल नहीं' : 'No active study modules yet'}
                    </p>
                    <p className="mt-0.5 text-[11px] sm:text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                      {isHi
                        ? 'शुरू करने के लिए प्रश्न पत्र PDF अपलोड करें।'
                        : 'Upload a PDF paper to resume practice or exam prep.'}
                    </p>
                  </div>
                  <span
                    className="inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold"
                    style={{ backgroundColor: 'var(--pd-primary)', color: 'var(--pd-on-primary)' }}
                  >
                    <span>{isHi ? 'अपलोड' : 'Upload'}</span>
                    <ChevronRightIcon className="h-3.5 w-3.5" />
                  </span>
                </Link>
              ) : (
                <div className="pd-ios-inset-group divide-y overflow-hidden" style={{ borderColor: 'var(--pd-border)' }}>
                  {inProgressExam && (
                    <Link
                      to={`/student/exams/run/${inProgressExam.attempt_id}`}
                      className="flex min-h-[54px] items-center justify-between gap-3 p-3.5 transition-opacity hover:opacity-85"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <Badge tone="warning">{isHi ? 'सक्रिय परीक्षा' : 'Active Exam'}</Badge>
                          <span className="truncate text-xs font-semibold sm:text-sm" style={{ color: 'var(--pd-text)' }}>
                            {inProgressExam.exam_title}
                          </span>
                        </div>
                        <p className="text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                          {inProgressExam.total_questions} {isHi ? 'प्रश्न · चल रहा प्रयास' : 'questions · In progress'}
                        </p>
                      </div>
                      <ChevronRightIcon className="h-4 w-4 shrink-0" />
                    </Link>
                  )}

                  {inProgressPractice && (
                    <Link
                      to={`/student/practice/${inProgressPractice.session_id}`}
                      className="flex min-h-[54px] items-center justify-between gap-3 p-3.5 transition-opacity hover:opacity-85"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <Badge tone="info">{isHi ? 'अभ्यास प्रगति में' : 'Practice Active'}</Badge>
                          <span className="truncate text-xs font-semibold sm:text-sm" style={{ color: 'var(--pd-text)' }}>
                            {inProgressPractice.paper_title}
                          </span>
                        </div>
                        <p className="text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                          {inProgressPractice.selected_count} {isHi ? 'चयनित प्रश्न' : 'selected Qs'} · {inProgressPractice.selection_mode}
                        </p>
                      </div>
                      <ChevronRightIcon className="h-4 w-4 shrink-0" />
                    </Link>
                  )}

                  {papersNeedingReview.slice(0, 2).map((doc) => {
                    const verifiedCount = doc.verified_answers_count
                    const totalQ = Math.max(1, doc.questions_count)
                    return (
                      <Link
                        key={doc.id}
                        to={`/student/papers/${doc.id}`}
                        className="flex min-h-[54px] items-center justify-between gap-3 p-3.5 transition-opacity hover:opacity-85"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center gap-2">
                            <Badge tone="warning">{isHi ? 'समीक्षा बाकी' : 'Review'}</Badge>
                            <span className="truncate text-xs font-semibold sm:text-sm" style={{ color: 'var(--pd-text)' }}>
                              {doc.title}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5">
                            <div className="w-28 sm:w-36">
                              <ProgressBar value={verifiedCount} max={totalQ} tone="warning" height="5px" />
                            </div>
                            <span className="text-[11px] tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                              {verifiedCount}/{doc.questions_count}
                            </span>
                          </div>
                        </div>
                        <ChevronRightIcon className="h-4 w-4 shrink-0" />
                      </Link>
                    )
                  })}

                  {!inProgressExam &&
                    !inProgressPractice &&
                    papersNeedingReview.length === 0 &&
                    readyPapers.slice(0, 2).map((doc) => (
                      <div key={doc.id} className="flex min-h-[54px] flex-wrap items-center justify-between gap-2.5 p-3.5">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <Badge tone="success">{isHi ? 'तैयार' : 'Ready'}</Badge>
                            <span className="truncate text-xs font-semibold sm:text-sm" style={{ color: 'var(--pd-text)' }}>
                              {doc.title}
                            </span>
                          </div>
                          <p className="text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                            {doc.questions_count} {isHi ? 'प्रश्न' : 'Qs'} · {doc.verified_answers_count}{' '}
                            {isHi ? 'सत्यापित' : 'verified'}
                          </p>
                        </div>
                        <div className="flex shrink-0 gap-1.5">
                          <Link
                            to="/student/practice"
                            style={{ borderRadius: '9999px' }}
                            className="pd-btn pd-btn-secondary px-3 py-1.5 text-xs"
                          >
                            {isHi ? 'अभ्यास' : 'Practice'}
                          </Link>
                          <Link
                            to={`/student/exams/paper/${doc.id}`}
                            style={{ borderRadius: '9999px' }}
                            className="pd-btn pd-btn-primary px-3 py-1.5 text-xs"
                          >
                            {isHi ? 'परीक्षा' : 'Exam'}
                          </Link>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </section>
          </div>

          {/* 4. Study & Performance Analysis Chart + Tabbed Recent Sessions */}
          <div className="grid gap-4 sm:gap-5 lg:grid-cols-12">
            <StudyAnalysisCard
              weekly={weekly}
              recentExams={data.exam_summary.recent_exams}
              topicWeaknesses={data.topic_weaknesses}
              topicStrengths={data.topic_strengths}
              averagePercentage={data.exam_summary.average_percentage}
              bestPercentage={data.exam_summary.best_percentage}
              isHi={isHi}
            />

            {/* Recent Sessions — iOS Grouped List Card */}
            <section className="pd-ios-surface lg:col-span-5 min-w-0 p-4 sm:p-6 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'हाल के सत्र' : 'Recent Sessions'}
                </h2>
                <Link
                  to={sessionTab === 'exams' ? '/student/exams' : '/student/practice'}
                  className="inline-flex items-center gap-0.5 text-xs font-semibold hover:underline"
                  style={{ color: 'var(--pd-primary)' }}
                >
                  <span>{sessionTab === 'exams' ? (isHi ? 'सभी परीक्षाएं' : 'View Exams') : isHi ? 'सभी सत्र' : 'All Sessions'}</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div
                role="tablist"
                aria-label={isHi ? 'सत्र प्रकार' : 'Session history tabs'}
                className="pd-ios-pill-track grid grid-cols-2 p-1"
              >
                {[
                  { value: 'exams' as const, label: `${isHi ? 'परीक्षा' : 'Exams'} (${data.exam_summary.recent_exams.length})` },
                  { value: 'practice' as const, label: `${isHi ? 'अभ्यास' : 'Practice'} (${recentPracticeItems.length})` },
                ].map((opt) => {
                  const active = sessionTab === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSessionTab(opt.value)}
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--pd-surface)',
                              color: 'var(--pd-text)',
                              boxShadow: 'var(--pd-shadow-sm)',
                            }
                          : { color: 'var(--pd-text-muted)' }
                      }
                      className="pd-ios-tab-item min-h-[34px] cursor-pointer rounded-full px-3 py-1 text-xs font-semibold"
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>

              {sessionTab === 'exams' ? (
                data.exam_summary.recent_exams.length === 0 ? (
                  <div className="pd-ios-inset-group flex items-center justify-between gap-3 p-3.5">
                    <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                      {isHi ? 'अभी कोई पूर्ण परीक्षा नहीं।' : 'No completed timed exams yet.'}
                    </p>
                    <Link
                      to="/student/exams"
                      style={{ borderRadius: '9999px' }}
                      className="pd-btn pd-btn-primary shrink-0 px-3 py-1.5 text-xs"
                    >
                      {isHi ? 'शुरू करें' : 'Start Exam'}
                    </Link>
                  </div>
                ) : (
                  <div className="pd-ios-inset-group divide-y overflow-hidden" style={{ borderColor: 'var(--pd-border)' }}>
                    {data.exam_summary.recent_exams.slice(0, 4).map((ex) => {
                      const pct = ex.percentage ?? 0
                      const tone = pct >= 75 ? 'success' : pct >= 50 ? 'primary' : 'error'
                      return (
                        <Link
                          key={ex.attempt_id}
                          to={`/student/exams/report/${ex.attempt_id}`}
                          className="block space-y-2 p-3.5 transition-opacity hover:opacity-85"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold sm:text-sm" style={{ color: 'var(--pd-text)' }}>
                                {ex.title}
                              </p>
                              <p className="mt-0.5 text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                                <span style={{ color: 'var(--pd-success-ink)' }}>{ex.correct_count}✓</span>{' '}
                                <span style={{ color: 'var(--pd-error-ink)' }}>{ex.wrong_count}✗</span>{' '}
                                <span>{ex.skipped_count}–</span> ·{' '}
                                {Math.round(ex.avg_time_per_question_ms / 1000)}s/Q
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <Badge tone={tone}>
                                {ex.percentage != null ? `${ex.percentage}%` : `${ex.score}`}
                              </Badge>
                              <ChevronRightIcon className="h-4 w-4" />
                            </div>
                          </div>
                          <ProgressBar value={pct} max={100} tone={tone} height="5px" label={ex.title} />
                        </Link>
                      )
                    })}
                  </div>
                )
              ) : recentPracticeItems.length === 0 ? (
                <div className="pd-ios-inset-group flex items-center justify-between gap-3 p-3.5">
                  <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                    {isHi ? 'अभी कोई अभ्यास सत्र नहीं।' : 'No practice sessions recorded yet.'}
                  </p>
                  <Link
                    to="/student/practice"
                    style={{ borderRadius: '9999px' }}
                    className="pd-btn pd-btn-subtle shrink-0 px-3 py-1.5 text-xs"
                  >
                    {isHi ? 'अभ्यास करें' : 'Practice'}
                  </Link>
                </div>
              ) : (
                <div className="pd-ios-inset-group divide-y overflow-hidden" style={{ borderColor: 'var(--pd-border)' }}>
                  {recentPracticeItems.map((item) => (
                    <Link
                      key={item.id}
                      to={`/student/practice/${item.id}`}
                      className="flex min-h-[52px] items-center justify-between gap-2.5 p-3.5 transition-opacity hover:opacity-85"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold sm:text-sm" style={{ color: 'var(--pd-text)' }}>
                          {item.title}
                        </p>
                        <p className="text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                          {item.subtitle}
                          {item.status === 'submitted' && ` · ${item.correct ?? 0}✓/${item.wrong ?? 0}✗`}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge tone={item.status === 'submitted' ? 'success' : 'warning'}>
                          {item.status === 'submitted' ? (isHi ? 'परिणाम' : 'Results') : isHi ? 'जारी' : 'Resume'}
                        </Badge>
                        <ChevronRightIcon className="h-4 w-4" />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* 5. Compatible Paper Comparison Trends */}
          {data.cross_paper_comparison_note && (
            <AlertBanner tone="warning">{data.cross_paper_comparison_note}</AlertBanner>
          )}

          {data.compatible_trend_groups.length > 0 && (
            <section className="pd-ios-surface p-4 sm:p-6 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'संगत परीक्षा तुलना' : 'Compatible Assessment Trends'}
                </h2>
                <span className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? 'समान पेपर के प्रयासों की तुलना' : 'Repeat attempts on identical papers'}
                </span>
              </div>
              <div className="grid gap-3.5 md:grid-cols-2">
                {data.compatible_trend_groups.map((grp, idx) => (
                  <div key={grp.paper_id ?? idx} className="pd-ios-inset-group p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-bold sm:text-sm" style={{ color: 'var(--pd-text)' }}>
                        {grp.paper_title}
                      </span>
                      {grp.is_trend_comparable && grp.latest_accuracy_delta != null ? (
                        <Badge tone={grp.latest_accuracy_delta >= 0 ? 'success' : 'error'}>
                          {grp.latest_accuracy_delta >= 0 ? '+' : ''}
                          {grp.latest_accuracy_delta}% acc
                        </Badge>
                      ) : (
                        <Badge tone="neutral">{grp.attempt_count} attempt</Badge>
                      )}
                    </div>
                    <div className="divide-y rounded-xl overflow-hidden" style={{ backgroundColor: 'var(--pd-surface)', borderColor: 'var(--pd-border)' }}>
                      {grp.accuracy_series.map((pt, i) => {
                        const pctVal = Math.max(0, Math.min(100, pt.percentage ?? 0))
                        return (
                          <Link
                            key={pt.attempt_id}
                            to={`/student/exams/report/${pt.attempt_id}`}
                            className="block p-2.5 transition-opacity hover:opacity-85"
                          >
                            <div className="flex items-center justify-between text-[11px] font-medium">
                              <span style={{ color: 'var(--pd-text)' }}>Attempt #{i + 1}</span>
                              <span className="tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                                {pt.percentage != null ? `${pt.percentage}%` : 'Unscored'} ·{' '}
                                {pt.accuracy_pct != null ? `${pt.accuracy_pct}% acc` : 'No Qs'}
                              </span>
                            </div>
                            <div className="mt-1">
                              <ProgressBar value={pctVal} max={100} tone="primary" height="5px" />
                            </div>
                          </Link>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 6. Topic Mastery (Weak, Strong & Threshold Context) & Repeatedly Incorrect Questions */}
          <div className="grid gap-4 sm:gap-5 md:grid-cols-2">
            <section className="pd-ios-surface min-w-0 p-4 sm:p-6 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'विषयवार पकड़' : 'Topic Mastery'}
                </h2>
                <div
                  role="tablist"
                  aria-label={isHi ? 'विषय श्रेणियां' : 'Topic mastery categories'}
                  className="pd-ios-pill-track inline-flex p-1"
                >
                  {[
                    { value: 'weak' as const, label: `${isHi ? 'कमजोर' : 'Weak <55%'} (${data.topic_weaknesses.length})` },
                    { value: 'strong' as const, label: `${isHi ? 'मजबूत' : 'Strong ≥75%'} (${data.topic_strengths.length})` },
                  ].map((opt) => {
                    const active = topicTab === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setTopicTab(opt.value)}
                        style={
                          active
                            ? {
                                backgroundColor: 'var(--pd-surface)',
                                color: 'var(--pd-text)',
                                boxShadow: 'var(--pd-shadow-sm)',
                              }
                            : { color: 'var(--pd-text-muted)' }
                        }
                        className="pd-ios-tab-item cursor-pointer rounded-full px-3 py-1 text-xs font-semibold"
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {topicTab === 'weak' ? (
                data.topic_weaknesses.length === 0 ? (
                  <div className="pd-ios-inset-group p-3.5 text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                    {isHi
                      ? 'अभी कोई कमजोर सत्यापित विषय चिह्नित नहीं हुआ है (न्यूनतम 3 सत्यापित प्रश्न आवश्यक)। अवर्गीकृत प्रश्न व्यक्तिगत परीक्षा रिपोर्ट में दिखते हैं।'
                      : 'No weak verified topics below 55% accuracy yet. Requires ≥3 verified topic questions per topic; unclassified questions appear in individual reports.'}
                  </div>
                ) : (
                  <div className="pd-ios-inset-group divide-y overflow-hidden" style={{ borderColor: 'var(--pd-border)' }}>
                    {data.topic_weaknesses.map((t) => (
                      <div key={t.topic_id} className="space-y-1.5 p-3.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-semibold" style={{ color: 'var(--pd-text)' }}>
                            {t.subject} → {t.topic}
                          </span>
                          <span className="shrink-0 font-bold tabular-nums" style={{ color: 'var(--pd-error-ink)' }}>
                            {t.accuracy_pct ?? 0}% ({t.correct_count}/{t.sample_count})
                          </span>
                        </div>
                        <ProgressBar value={t.accuracy_pct ?? 0} max={100} tone="error" height="5px" />
                      </div>
                    ))}
                  </div>
                )
              ) : data.topic_strengths.length === 0 ? (
                <div className="pd-ios-inset-group p-3.5 text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi
                    ? 'अभी पर्याप्त सत्यापित डेटा नहीं है (न्यूनतम 3 प्रश्न और ≥75% सटीकता आवश्यक)। अवर्गीकृत प्रश्न व्यक्तिगत परीक्षा रिपोर्ट में दिखते हैं।'
                    : 'No verified strong topics yet. Requires ≥3 verified topic questions and ≥75% accuracy; unclassified questions appear in individual reports.'}
                </div>
              ) : (
                <div className="pd-ios-inset-group divide-y overflow-hidden" style={{ borderColor: 'var(--pd-border)' }}>
                  {data.topic_strengths.map((t) => (
                    <div key={t.topic_id} className="space-y-1.5 p-3.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-semibold" style={{ color: 'var(--pd-text)' }}>
                          {t.subject} → {t.topic}
                        </span>
                        <span className="shrink-0 font-bold tabular-nums" style={{ color: 'var(--pd-success-ink)' }}>
                          {t.accuracy_pct ?? 0}% ({t.correct_count}/{t.sample_count})
                        </span>
                      </div>
                      <ProgressBar value={t.accuracy_pct ?? 0} max={100} tone="success" height="5px" />
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="pd-ios-surface min-w-0 p-4 sm:p-6 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                    {isHi ? 'बार-बार गलत होने वाले प्रश्न' : 'Repeatedly Incorrect Questions'}
                  </h2>
                  <Badge tone={data.repeatedly_incorrect_questions.length > 0 ? 'error' : 'neutral'}>
                    {data.repeatedly_incorrect_questions.length}
                  </Badge>
                </div>
                {data.repeatedly_incorrect_questions.length > 0 && (
                  <Link
                    to="/student/practice"
                    className="inline-flex items-center gap-0.5 text-xs font-semibold hover:underline"
                    style={{ color: 'var(--pd-primary)' }}
                  >
                    <span>{isHi ? 'अभ्यास' : 'Drill'}</span>
                    <ChevronRightIcon className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>

              {data.repeatedly_incorrect_questions.length === 0 ? (
                <div className="pd-ios-inset-group p-3.5 text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? 'अभी तक कोई प्रश्न बार-बार गलत नहीं हुआ है।' : 'No repeatedly missed questions recorded yet.'}
                </div>
              ) : (
                <ul className="pd-ios-inset-group divide-y overflow-hidden text-xs" style={{ borderColor: 'var(--pd-border)' }}>
                  {data.repeatedly_incorrect_questions.map((item) => (
                    <li key={item.question_id} className="space-y-1.5 p-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="error">
                          {item.wrong_count}× {isHi ? 'गलत' : 'wrong'}
                        </Badge>
                        {item.topic && <Badge tone="neutral">{item.topic}</Badge>}
                      </div>
                      <p className="leading-relaxed" style={{ color: 'var(--pd-text)' }}>
                        {item.question_preview}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  )
}
