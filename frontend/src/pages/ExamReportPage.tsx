import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { getExamReport } from '../api/exams.ts'
import type { ExamPerformanceReport } from '../api/exams.ts'
import { startPracticeSession } from '../api/practice.ts'
import { useAuth } from '../auth/context.ts'
import { AuthenticatedImage } from '../components/AuthenticatedImage.tsx'
import { ArrowLeftIcon, ArrowRightIcon, ClockIcon, ShieldCheckIcon, SparkleIcon } from '../components/ui/Icons.tsx'
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  LoadingState,
  ProgressBar,
  SegmentedTabs,
  StatCard,
} from '../components/ui/Primitives.tsx'

export function ExamReportPage() {
  const { attemptId = '' } = useParams()
  const { language } = useAuth()
  const navigate = useNavigate()
  const isHi = language === 'hi'

  const [report, setReport] = useState<ExamPerformanceReport | null>(null)
  const [filter, setFilter] = useState<'all' | 'incorrect' | 'unanswered' | 'unscored'>('all')
  const [topicSort, setTopicSort] = useState<'lowest_accuracy' | 'highest_accuracy' | 'most_questions' | 'highest_time'>('lowest_accuracy')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [launchingPractice, setLaunchingPractice] = useState(false)

  useEffect(() => {
    if (!attemptId) return
    let active = true
    getExamReport(attemptId)
      .then((data) => {
        if (!active) return
        setReport(data)
        setError('')
      })
      .catch((issue: unknown) => {
        if (!active) return
        setError(issue instanceof Error ? issue.message : 'Unable to load performance report.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [attemptId])

  async function launchPracticeIncorrect(paperId: string, count: number | null) {
    if (launchingPractice) return
    setLaunchingPractice(true)
    try {
      const sess = await startPracticeSession(paperId, {
        question_count: count && count > 0 ? count : 10,
        selection_mode: 'incorrect',
      })
      navigate(`/student/practice/${sess.session_id}`)
    } catch {
      navigate('/student/practice')
    } finally {
      setLaunchingPractice(false)
    }
  }

  if (loading) {
    return <LoadingState message={isHi ? 'रिपोर्ट तैयार हो रही है...' : 'Loading performance report...'} rows={4} />
  }

  if (error && !report) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-6 text-center">
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
        <Link to="/student/exams" className="pd-btn pd-btn-secondary inline-flex px-4 py-2 text-xs">
          {isHi ? '← परीक्षा केंद्र पर वापस जाएं' : '← Back to Exam Mode'}
        </Link>
      </div>
    )
  }

  if (!report) return null

  const { overall, topic_breakdown, strengths, weaknesses, insufficient_sample_topics, topic_coverage, time_management, recommendations, integrity } = report
  const filteredReview = report.question_review.filter((q) => (filter === 'all' ? true : q.eval_status === filter))
  const sortedTopics = [...topic_breakdown].sort((a, b) => {
    if (topicSort === 'lowest_accuracy') {
      return (a.accuracy_pct ?? -1) - (b.accuracy_pct ?? -1)
    }
    if (topicSort === 'highest_accuracy') {
      return (b.accuracy_pct ?? -1) - (a.accuracy_pct ?? -1)
    }
    if (topicSort === 'most_questions') {
      return b.total_questions - a.total_questions
    }
    return b.time_spent_ms - a.time_spent_ms
  })

  return (
    <section className="mx-auto max-w-6xl space-y-5 p-3.5 sm:space-y-6 sm:p-6">
      {/* Header & Overall Summary (Section A) */}
      <div className="pd-ios-spotlight p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <Link
              to="/student/exams"
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors hover:opacity-85"
              style={{
                backgroundColor: 'var(--pd-surface)',
                borderColor: 'var(--pd-border)',
                color: 'var(--pd-primary-ink)',
              }}
            >
              <ArrowLeftIcon className="h-3.5 w-3.5" />
              <span>{isHi ? 'परीक्षा केंद्र' : 'Exam Mode'}</span>
            </Link>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--pd-text)' }}>
              {report.exam_title}
            </h1>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
              {report.submitted_at ? new Date(report.submitted_at).toLocaleString() : ''} · Submission:{' '}
              <strong style={{ color: 'var(--pd-text)' }}>{overall.submission_reason}</strong> · Duration:{' '}
              <strong style={{ color: 'var(--pd-text)' }}>
                {Math.round(overall.attempt_duration_seconds / 60)}m {overall.attempt_duration_seconds % 60}s
              </strong>
            </p>
          </div>
          <Link to="/student/progress" className="pd-btn pd-btn-subtle min-h-[38px] rounded-full px-4 py-1.5 text-xs">
            <span>{isHi ? 'छात्र प्रगति डैशबोर्ड' : 'Progress Dashboard'}</span>
            <ArrowRightIcon className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <StatCard
            label={isHi ? 'कुल स्कोर' : 'Total Score'}
            value={`${overall.awarded_score} / ${overall.max_possible_score}`}
            sublabel={overall.percentage != null ? `${overall.percentage}%` : undefined}
            tone="primary"
          />
          <StatCard
            label={isHi ? 'सटीकता' : 'Accuracy'}
            value={overall.accuracy_pct != null ? `${overall.accuracy_pct}%` : '—'}
            sublabel={`${overall.correct_count}/${overall.accuracy_denominator} scored`}
            tooltip={overall.accuracy_definition}
            tone="info"
          />
          <StatCard label={isHi ? 'सही' : 'Correct'} value={overall.correct_count} tone="success" />
          <StatCard label={isHi ? 'गलत' : 'Incorrect'} value={overall.incorrect_count} tone="error" />
          <StatCard label={isHi ? 'अनउत्तरित' : 'Unanswered'} value={overall.unanswered_count} tone="neutral" />
          <StatCard label={isHi ? 'अनमूल्यांकित' : 'Unscored'} value={overall.unscored_count} tone="warning" />
        </div>

        <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
          <strong style={{ color: 'var(--pd-text)' }}>{isHi ? 'सटीकता परिभाषा:' : 'Accuracy basis:'}</strong> {overall.accuracy_definition}.
        </p>
      </div>

      {/* Section B: Riiid Topic-Wise Visual Breakdown & Responsive Table/Cards */}
      <div className="pd-ios-surface p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'विषयवार प्रदर्शन' : 'Topic-Wise Performance'}
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--pd-text-muted)' }}>
              Total: <strong>{topic_coverage.total_questions}</strong> · Classified:{' '}
              <strong>{topic_coverage.classified_questions}</strong> · Verified:{' '}
              <strong>{topic_coverage.verified_topic_questions}</strong> · Unclassified:{' '}
              <strong>{topic_coverage.unclassified_count}</strong>
              {topic_coverage.topic_snapshot_policy === 'attempt_snapshot' && ' · Preserved from attempt snapshot'}
            </p>
          </div>
          {topic_breakdown.length > 0 && (
            <label className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--pd-text)' }}>
              <span>{isHi ? 'क्रम:' : 'Sort:'}</span>
              <select
                value={topicSort}
                onChange={(e) => setTopicSort(e.target.value as typeof topicSort)}
                className="pd-select rounded-full px-3.5 py-1.5 text-xs"
              >
                <option value="lowest_accuracy">{isHi ? 'न्यूनतम सटीकता' : 'Lowest accuracy'}</option>
                <option value="highest_accuracy">{isHi ? 'उच्चतम सटीकता' : 'Highest accuracy'}</option>
                <option value="most_questions">{isHi ? 'अधिकतम प्रश्न' : 'Most questions'}</option>
                <option value="highest_time">{isHi ? 'सर्वाधिक समय' : 'Highest time spent'}</option>
              </select>
            </label>
          )}
        </div>

        {topic_coverage.limitation_note && <AlertBanner tone="warning">{topic_coverage.limitation_note}</AlertBanner>}

        {sortedTopics.length === 0 ? (
          <EmptyState
            title={isHi ? 'विश्वसनीय विषय वर्गीकरण उपलब्ध नहीं' : 'No reliable topic breakdowns available yet'}
            description={
              isHi
                ? 'पेपर समीक्षा में प्रश्नों का विषय वर्गीकृत व सत्यापित करें ताकि विषयवार सटीकता दिखाई जा सके।'
                : 'Verify topic classifications on this paper before attempting to unlock topic-by-topic accuracy charts.'
            }
          />
        ) : (
          <>
            {/* Riiid Horizontal Topic Comparison Chart */}
            <div className="pd-surface-2 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'विषयवार सटीकता तुलना चार्ट' : 'Topic Accuracy & Time Share Overview'}
                </span>
                <div className="flex flex-wrap gap-3 text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                  <span className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: 'var(--pd-success)' }} /> ≥75%
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: 'var(--pd-primary)' }} /> 55–74%
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: 'var(--pd-error)' }} /> &lt;55%
                  </span>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {sortedTopics.slice(0, 8).map((row) => {
                  const acc = row.accuracy_pct
                  const barTone = acc == null ? 'neutral' : acc >= 75 ? 'success' : acc >= 55 ? 'primary' : 'error'
                  return (
                    <div
                      key={`${row.subject}-${row.topic}-bar`}
                      className="rounded-2xl border p-3.5 space-y-1.5"
                      style={{ backgroundColor: 'var(--pd-surface)', borderColor: 'var(--pd-border)' }}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-semibold" style={{ color: 'var(--pd-text)' }}>
                          {row.topic}
                        </span>
                        <span className="shrink-0 font-bold tabular-nums" style={{ color: 'var(--pd-text)' }}>
                          {acc != null ? `${acc}%` : 'Insufficient scored Qs'}
                        </span>
                      </div>
                      <ProgressBar value={acc ?? 0} max={100} tone={barTone} height="7px" label={row.topic} />
                      <div className="flex justify-between text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                        <span className="truncate">
                          {row.subject}
                          {row.subtopic ? ` → ${row.subtopic}` : ''}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {row.correct}✓ / {row.incorrect}✗ · {row.time_share_pct}% time
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Mobile Card Stack (hidden on md+) */}
            <div className="space-y-2.5 md:hidden">
              {sortedTopics.map((row) => (
                <div
                  key={`${row.subject}-${row.topic}-m`}
                  className="pd-surface-2 rounded-2xl p-3.5 text-xs space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold" style={{ color: 'var(--pd-text)' }}>{row.topic}</p>
                      <p className="text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                        {row.subject}{row.subtopic ? ` → ${row.subtopic}` : ''}
                      </p>
                    </div>
                    <Badge tone={row.accuracy_pct != null && row.accuracy_pct >= 75 ? 'success' : row.accuracy_pct != null && row.accuracy_pct >= 55 ? 'primary' : 'neutral'}>
                      {row.accuracy_pct != null ? `${row.accuracy_pct}%` : 'Insufficient Qs'}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                    <span>{row.correct}✓ / {row.incorrect}✗</span>
                    <span>Marks: {row.marks_earned}/{row.max_possible_marks}</span>
                    <span className="text-right">{Math.round(row.avg_time_ms / 1000)}s avg</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Detailed Breakdown Table */}
            <div className="hidden overflow-x-auto rounded-2xl border md:block" style={{ borderColor: 'var(--pd-border)' }}>
              <table className="w-full text-left text-xs">
                <thead style={{ backgroundColor: 'var(--pd-surface-2)', color: 'var(--pd-text-muted)' }}>
                  <tr>
                    <th className="px-3.5 py-2.5">{isHi ? 'विषय / टॉपिक' : 'Subject → Topic'}</th>
                    <th className="px-3.5 py-2.5 text-right">{isHi ? 'प्रश्न (मूल्यांकित)' : 'Questions (Scored)'}</th>
                    <th className="px-3.5 py-2.5 text-right">{isHi ? 'सही' : 'Correct'}</th>
                    <th className="px-3.5 py-2.5 text-right">{isHi ? 'गलत' : 'Incorrect'}</th>
                    <th className="px-3.5 py-2.5 text-right">{isHi ? 'अस्पष्ट/छोड़े' : 'Skipped / Unscored'}</th>
                    <th className="px-3.5 py-2.5 text-right">{isHi ? 'सटीकता' : 'Accuracy'}</th>
                    <th className="px-3.5 py-2.5 text-right">{isHi ? 'अंक / अधिकतम' : 'Marks / Max'}</th>
                    <th className="px-3.5 py-2.5 text-right">{isHi ? 'औसत (कुल समय)' : 'Avg (Total) Time'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--pd-border)' }}>
                  {sortedTopics.map((row) => (
                    <tr key={`${row.subject}-${row.topic}`} style={{ borderColor: 'var(--pd-border)' }}>
                      <td className="px-3.5 py-2.5">
                        <span className="font-semibold" style={{ color: 'var(--pd-text)' }}>
                          {row.topic}
                        </span>
                        <span className="block text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                          {row.subject}
                          {row.subtopic ? ` → ${row.subtopic}` : ''}
                          {row.verified_topic_count === row.total_questions
                            ? ' · verified'
                            : row.verified_topic_count > 0
                              ? ` · ${row.verified_topic_count}/${row.total_questions} verified`
                              : ' · auto-classified'}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        {row.total_questions} ({row.scored_questions})
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums" style={{ color: 'var(--pd-success-ink)' }}>
                        {row.correct}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums" style={{ color: 'var(--pd-error-ink)' }}>
                        {row.incorrect}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                        {row.unanswered} / {row.unscored}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums" style={{ color: 'var(--pd-text)' }}>
                        {row.accuracy_pct != null ? `${row.accuracy_pct}%` : 'Insufficient scored questions'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        {row.marks_earned} / {row.max_possible_marks}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        {Math.round(row.avg_time_ms / 1000)}s ({Math.round(row.time_spent_ms / 1000)}s)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Sections C & D: Strengths & Weaknesses */}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="pd-ios-surface p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold" style={{ color: 'var(--pd-success-ink)' }}>
              {isHi ? 'मजबूत क्षेत्र' : 'Verified Strengths'}
            </h2>
            <Badge tone="success">≥75%</Badge>
          </div>
          {strengths.length === 0 ? (
            <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
              {isHi
                ? `मजबूती पहचानने के लिए प्रत्येक विषय में कम से कम ${topic_coverage.min_sample_threshold} प्रश्न और ≥75% सटीकता आवश्यक है।`
                : `No topic met the threshold yet (minimum ${topic_coverage.min_sample_threshold} scored questions at >=75% accuracy).`}
            </p>
          ) : (
            <ul className="space-y-2 text-xs">
              {strengths.map((s) => (
                <li
                  key={s.topic}
                  className="rounded-2xl border p-3.5"
                  style={{
                    borderColor: 'var(--pd-success-border)',
                    backgroundColor: 'var(--pd-success-soft)',
                    color: 'var(--pd-text)',
                  }}
                >
                  <strong>{s.topic}</strong> ({s.subject}) — {s.accuracy_pct}% ({s.correct}/{s.scored_attempted})
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="pd-ios-surface p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold" style={{ color: 'var(--pd-error-ink)' }}>
              {isHi ? 'सुधार आवश्यक क्षेत्र' : 'Areas Needing Improvement'}
            </h2>
            <Badge tone="error">Focus</Badge>
          </div>
          {weaknesses.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
              {isHi ? 'कोई बड़ा कमजोर विषय चिह्नित नहीं हुआ।' : 'No weak topics flagged above minimum sample threshold.'}
            </p>
          ) : (
            <ul className="space-y-2 text-xs">
              {weaknesses.map((w) => (
                <li
                  key={w.topic}
                  className="rounded-2xl border p-3.5"
                  style={{
                    borderColor: 'var(--pd-error-border)',
                    backgroundColor: 'var(--pd-error-soft)',
                    color: 'var(--pd-text)',
                  }}
                >
                  <strong>{w.topic}</strong> — {w.accuracy_pct != null ? `${w.accuracy_pct}%` : '—'} ({w.incorrect}{' '}
                  incorrect, {w.unanswered} skipped) · {w.reasons.join(', ')}
                </li>
              ))}
            </ul>
          )}
          {insufficient_sample_topics.length > 0 && (
            <p className="text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
              {isHi ? 'अपर्याप्त नमूना (<3 प्रश्न): ' : 'Insufficient data (<3 scored): '}
              {insufficient_sample_topics.map((t) => `${t.topic} (${t.scored_attempted})`).join(', ')}
            </p>
          )}
        </div>
      </div>

      {/* Sections E & F: Time Management & Personalized Recommendations */}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="pd-ios-surface p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ClockIcon className="h-4 w-4" style={{ color: 'var(--pd-primary)' }} />
            <h2 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'समय प्रबंधन' : 'Time Management'}
            </h2>
          </div>
          <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
            {isHi ? 'प्रति प्रश्न औसत समय:' : 'Avg time per attempted question:'}{' '}
            <strong className="tabular-nums" style={{ color: 'var(--pd-text)' }}>
              {Math.round(time_management.average_time_per_attempted_ms / 1000)}s
            </strong>
          </p>
          {time_management.slowest_questions.length > 0 && (
            <div className="space-y-1 text-xs">
              <p className="font-semibold" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'सबसे अधिक समय लेने वाले (जटिलता-समायोजित):' : 'Slowest Questions (complexity-aware):'}
              </p>
              {time_management.slowest_questions.slice(0, 3).map((q) => (
                <p key={q.question_id} className="truncate" style={{ color: 'var(--pd-text-muted)' }}>
                  Q{q.source_question_number ?? q.position} ({Math.round(q.time_spent_ms / 1000)}s, {q.complexity}): {q.question_preview}
                </p>
              ))}
            </div>
          )}
          {time_management.wasted_time_incorrect_questions.length > 0 && (
            <div className="space-y-1 text-xs">
              <p className="font-semibold" style={{ color: 'var(--pd-error-ink)' }}>
                {isHi ? 'अधिक समय + गलत उत्तर:' : 'High-Time Incorrect Questions:'}
              </p>
              {time_management.wasted_time_incorrect_questions.slice(0, 3).map((q) => (
                <p key={q.question_id} className="truncate" style={{ color: 'var(--pd-error-ink)' }}>
                  Q{q.source_question_number ?? q.position} ({Math.round(q.time_spent_ms / 1000)}s): {q.question_preview}
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="pd-ios-surface p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'व्यक्तिगत सुझाव' : 'Personalized Recommendations'}
            </h2>
            <Badge tone="violet">
              <SparkleIcon className="h-3.5 w-3.5" />
              Adaptive
            </Badge>
          </div>
          {recommendations.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
              {isHi ? 'कोई अतिरिक्त सुझाव नहीं।' : 'No recommendations yet.'}
            </p>
          ) : (
            <div className="space-y-2.5">
              {recommendations.map((rec, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl border p-3.5 text-xs space-y-2"
                  style={{
                    borderColor: 'var(--pd-accent-border)',
                    backgroundColor: 'var(--pd-accent-soft)',
                    color: 'var(--pd-text)',
                  }}
                >
                  <p className="font-bold">{rec.title}</p>
                  <p style={{ color: 'var(--pd-text-muted)' }}>{rec.reason}</p>
                  {rec.type === 'practice_incorrect' && rec.paper_id && (
                    <Button
                      type="button"
                      size="sm"
                      pill
                      disabled={launchingPractice}
                      onClick={() => void launchPracticeIncorrect(rec.paper_id as string, rec.recommended_question_count)}
                    >
                      {rec.action_label}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Integrity Audit Summary */}
      <div className="pd-ios-surface p-5 text-xs space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheckIcon className="h-4 w-4" style={{ color: 'var(--pd-primary)' }} />
            <h2 className="text-sm font-bold" style={{ color: 'var(--pd-text)' }}>
              {isHi ? `अखंडता लॉग (${integrity.total_events})` : `Integrity Audit Log (${integrity.total_events} recorded events)`}
            </h2>
          </div>
          <Badge tone={integrity.total_events === 0 ? 'success' : 'warning'}>{integrity.total_events} events</Badge>
        </div>
        {integrity.audit_log && integrity.audit_log.length > 0 && (
          <div
            className="max-h-36 overflow-auto rounded-2xl border p-3 font-mono text-[11px] space-y-0.5"
            style={{
              backgroundColor: 'var(--pd-surface-2)',
              borderColor: 'var(--pd-border)',
              color: 'var(--pd-text-muted)',
            }}
          >
            {integrity.audit_log.map((ev) => (
              <div key={ev.id}>
                {ev.occurred_at ? new Date(ev.occurred_at).toLocaleTimeString() : ''} · {ev.event_type}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section G: Detailed Question-by-Question Review */}
      <div className="pd-ios-surface p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
            {isHi ? 'प्रश्नवार समीक्षा व व्याख्या' : 'Question-by-Question Review'}
          </h2>
          <SegmentedTabs
            ariaLabel={isHi ? 'समीक्षा फ़िल्टर' : 'Review filter'}
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: isHi ? 'सभी' : 'All', count: report.question_review.length },
              {
                value: 'incorrect',
                label: isHi ? 'गलत' : 'Incorrect',
                count: report.question_review.filter((q) => q.eval_status === 'incorrect').length,
              },
              {
                value: 'unanswered',
                label: isHi ? 'अनउत्तरित' : 'Unanswered',
                count: report.question_review.filter((q) => q.eval_status === 'unanswered').length,
              },
              {
                value: 'unscored',
                label: isHi ? 'अनमूल्यांकित' : 'Unscored',
                count: report.question_review.filter((q) => q.eval_status === 'unscored').length,
              },
            ]}
          />
        </div>

        <div className="space-y-4">
          {filteredReview.map((item) => (
            <article key={item.question_id} className="pd-surface-2 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="primary">Q{item.position}</Badge>
                  <Badge
                    tone={
                      item.eval_status === 'correct'
                        ? 'success'
                        : item.eval_status === 'incorrect'
                          ? 'error'
                          : item.eval_status === 'unscored'
                            ? 'warning'
                            : 'neutral'
                    }
                  >
                    {item.eval_status} ({item.awarded_marks >= 0 ? `+${item.awarded_marks}` : item.awarded_marks})
                  </Badge>
                  {item.topic_metadata?.review_status === 'verified' && item.topic_metadata.topic && (
                    <Badge tone="violet">
                      {[item.topic_metadata.subject, item.topic_metadata.topic].filter(Boolean).join(' → ')}
                    </Badge>
                  )}
                </div>
                <span className="font-medium tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                  {Math.round(item.time_spent_ms / 1000)}s
                </span>
              </div>

              <p className="max-w-3xl text-sm font-medium leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--pd-text)' }}>
                {item.question_hi || item.question_en}
              </p>

              {item.source_images.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {item.source_images.map((img) => (
                    <AuthenticatedImage key={img.asset_id} src={img.url} alt="Diagram" className="max-h-48 rounded-2xl border" />
                  ))}
                </div>
              )}

              <div className="grid gap-2 sm:grid-cols-2">
                {item.options.map((opt) => {
                  const isYours = item.selected_option_number === opt.option_number
                  const isRight = item.has_verified_key && item.correct_option_number === opt.option_number
                  let style = {
                    borderColor: 'var(--pd-border)',
                    backgroundColor: 'var(--pd-surface)',
                    color: 'var(--pd-text)',
                  }
                  if (isRight) {
                    style = {
                      borderColor: 'var(--pd-success)',
                      backgroundColor: 'var(--pd-success-soft)',
                      color: 'var(--pd-text)',
                    }
                  } else if (isYours && !isRight && item.has_verified_key) {
                    style = {
                      borderColor: 'var(--pd-error)',
                      backgroundColor: 'var(--pd-error-soft)',
                      color: 'var(--pd-text)',
                    }
                  } else if (isYours) {
                    style = {
                      borderColor: 'var(--pd-primary)',
                      backgroundColor: 'var(--pd-primary-soft)',
                      color: 'var(--pd-text)',
                    }
                  }
                  return (
                    <div key={opt.option_number} style={style} className="rounded-xl border p-3 text-xs leading-relaxed">
                      <strong>({opt.option_label || String.fromCharCode(65 + opt.option_number)})</strong>{' '}
                      {opt.text_hi || opt.text_en || opt.raw_text}
                      {isRight && ' ✓'}
                      {isYours && ` (${isHi ? 'आपका उत्तर' : 'Your answer'})`}
                    </div>
                  )
                })}
              </div>

              {(item.explanation_hi || item.explanation_en) && (
                <div
                  className="rounded-2xl border p-3 text-xs leading-relaxed whitespace-pre-wrap"
                  style={{
                    borderColor: 'var(--pd-info-border)',
                    backgroundColor: 'var(--pd-info-soft)',
                    color: 'var(--pd-text)',
                  }}
                >
                  <strong>{isHi ? 'व्याख्या:' : 'Explanation:'}</strong> {item.explanation_hi || item.explanation_en}
                </div>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
