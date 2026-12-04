import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { listDocuments } from '../api/documents.ts'
import type { DocumentSummary } from '../api/documents.ts'
import { listPracticeSessions } from '../api/practice.ts'
import type { PracticeSessionsResponse } from '../api/practice.ts'
import { useAuth } from '../auth/context.ts'
import { PracticeSetupModal } from '../components/PracticeSetupModal.tsx'
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  LoadingState,
  ProgressBar,
  StatCard,
} from '../components/ui/Primitives.tsx'
import { BookPracticeIcon, DocumentStackIcon } from '../components/ui/Icons.tsx'

export function PracticeHistoryPage() {
  const { language } = useAuth()
  const isHi = language === 'hi'
  const [searchParams] = useSearchParams()
  const requestedPaperId = searchParams.get('paperId')

  const [sessionsData, setSessionsData] = useState<PracticeSessionsResponse | null>(null)
  const [papers, setPapers] = useState<DocumentSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [practicePaperId, setPracticePaperId] = useState<string | null>(() => requestedPaperId)

  useEffect(() => {
    let active = true
    Promise.all([listPracticeSessions(), listDocuments()])
      .then(([sess, docs]) => {
        if (!active) return
        setSessionsData(sess)
        setPapers(
          docs.items.filter(
            (d) =>
              !['uploaded', 'processing', 'queued', 'failed', 'archived'].includes(d.status) &&
              d.questions_count > 0,
          ),
        )
        setError('')
      })
      .catch((issue: unknown) => {
        if (!active) return
        setError(issue instanceof Error ? issue.message : 'Unable to load practice workspace.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <section className="mx-auto max-w-6xl space-y-5 p-3.5 sm:space-y-6 sm:p-6">
      <div className="pd-ios-spotlight p-5 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <Badge tone="primary">
              <BookPracticeIcon className="h-3.5 w-3.5" />
              <span>{isHi ? 'मोड 1: निर्देशित अभ्यास' : 'Mode 1: Guided Concept Practice'}</span>
            </Badge>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'मेरा अभ्यास और इतिहास' : 'Practice Mode & History'}
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed sm:text-sm" style={{ color: 'var(--pd-text-muted)' }}>
              {isHi
                ? 'अपने सत्यापित पेपरों से पूरे या चुने हुए प्रश्नों (जैसे 100, 50, 25) का अभ्यास करें और तुरंत व्याख्या देखें।'
                : 'Practice full papers or focused subsets (25, 50, 100, unattempted, or previously incorrect) with instant feedback.'}
            </p>
          </div>
          <Link to="/student/papers" className="pd-btn pd-btn-secondary min-h-[38px] rounded-full px-4 py-1.5 text-xs">
            {isHi ? 'मेरे पेपर खोलें' : 'Manage Papers'}
          </Link>
        </div>

        {sessionsData && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label={isHi ? 'कुल सत्र' : 'Sessions'} value={sessionsData.summary.total_sessions} tone="primary" />
            <StatCard label={isHi ? 'कुल सही' : 'Total Correct'} value={sessionsData.summary.total_correct} tone="success" />
            <StatCard label={isHi ? 'कुल गलत' : 'Total Wrong'} value={sessionsData.summary.total_wrong} tone="error" />
            <StatCard
              label={isHi ? 'समग्र सटीकता' : 'Overall Accuracy'}
              value={sessionsData.summary.overall_accuracy_pct != null ? `${sessionsData.summary.overall_accuracy_pct}%` : '—'}
              tone="info"
            />
          </div>
        )}
      </div>

      {error && (
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
      )}

      {loading ? (
        <LoadingState message={isHi ? 'अभ्यास सत्र लोड हो रहे हैं...' : 'Loading practice workspace...'} rows={3} />
      ) : (
        <>
          <div className="pd-ios-surface p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'अभ्यास के लिए उपलब्ध पेपर' : 'Available Papers for Practice'}
              </h2>
              <Badge tone="neutral">{papers.length} {isHi ? 'पेपर' : 'papers'}</Badge>
            </div>

            {papers.length === 0 ? (
              <EmptyState
                icon={<DocumentStackIcon className="h-5 w-5" />}
                title={isHi ? 'अभी कोई पेपर उपलब्ध नहीं' : 'No processed papers ready yet'}
                description={
                  isHi
                    ? '"मेरे पेपर" में PDF अपलोड करें। प्रश्न निकलते ही यहाँ अभ्यास विकल्प दिखने लगेगा।'
                    : 'Upload a PDF in My Papers. As soon as questions are extracted, you can launch Practice Mode here.'
                }
                action={
                  <Link to="/student/papers" className="pd-btn pd-btn-primary rounded-full px-5 py-2 text-xs">
                    {isHi ? 'मेरे पेपर पर जाएं' : 'Go to My Papers'}
                  </Link>
                }
              />
            ) : (
              <div className="pd-ios-inset-group divide-y" style={{ borderColor: 'var(--pd-border)' }}>
                {papers.map((paper) => {
                  const isVerifiedPaper = ['published', 'verified', 'ready'].includes(paper.status)
                  return (
                    <div
                      key={paper.id}
                      className="pd-ios-inset-row flex flex-col justify-between gap-3.5 p-4 sm:flex-row sm:items-center"
                      style={{ borderColor: 'var(--pd-border)' }}
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-semibold" style={{ color: 'var(--pd-text)' }}>
                            {paper.title}
                          </p>
                          <Badge tone={isVerifiedPaper ? 'success' : 'neutral'}>
                            {isVerifiedPaper ? (isHi ? 'सत्यापित' : 'Verified') : isHi ? 'समीक्षाधीन' : 'Extracted · Draft'}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                          <span>
                            {paper.questions_count} {isHi ? 'प्रश्न' : 'questions'} · {paper.verified_answers_count}{' '}
                            {isHi ? 'सत्यापित उत्तर' : 'verified answers'}
                          </span>
                          <div className="w-28">
                            <ProgressBar
                              value={paper.verified_answers_count}
                              max={Math.max(1, paper.questions_count)}
                              tone="success"
                              height="6px"
                            />
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/student/exams/paper/${paper.id}`}
                          className="pd-btn pd-btn-subtle min-h-[38px] rounded-full px-4 py-1.5 text-xs"
                        >
                          {isHi ? 'परीक्षा मोड' : 'Exam Mode'}
                        </Link>
                        <Button type="button" size="sm" pill onClick={() => setPracticePaperId(paper.id)}>
                          {isHi ? 'अभ्यास शुरू करें' : 'Start Practice'}
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="pd-ios-surface p-5 sm:p-6 space-y-4">
            <h2 className="text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'पिछले अभ्यास सत्र' : 'Practice History'}
            </h2>
            {!sessionsData || sessionsData.items.length === 0 ? (
              <EmptyState
                icon={<BookPracticeIcon className="h-5 w-5" />}
                title={isHi ? 'अभी तक कोई अभ्यास सत्र नहीं' : 'No practice sessions yet'}
                description={
                  isHi
                    ? 'ऊपर किसी सत्यापित पेपर पर "अभ्यास शुरू करें" चुनकर अपना पहला सत्र शुरू करें।'
                    : 'Choose "Start Practice" on any verified paper above to log your first practice session.'
                }
              />
            ) : (
              <div className="pd-ios-inset-group divide-y" style={{ borderColor: 'var(--pd-border)' }}>
                {sessionsData.items.map((item) => (
                  <div
                    key={item.session_id}
                    className="pd-ios-inset-row flex flex-wrap items-center justify-between gap-3 p-4"
                    style={{ borderColor: 'var(--pd-border)' }}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/student/practice/${item.session_id}`}
                          className="truncate font-semibold hover:underline"
                          style={{ color: 'var(--pd-primary-ink)' }}
                        >
                          {item.paper_title}
                        </Link>
                        <Badge tone={item.status === 'submitted' ? 'success' : 'warning'}>{item.status}</Badge>
                        <Badge tone="neutral">{item.selection_mode}</Badge>
                      </div>
                      <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                        {item.selected_count}/{item.total_paper_questions} {isHi ? 'प्रश्न' : 'questions'}
                        {item.status === 'submitted' &&
                          ` · Score ${item.score ?? 0} (${item.correct_count ?? 0}✓ / ${item.wrong_count ?? 0}✗)`}
                        {item.submitted_at && ` · ${new Date(item.submitted_at).toLocaleDateString()}`}
                      </p>
                    </div>
                    <Link
                      to={`/student/practice/${item.session_id}`}
                      className={`pd-btn min-h-[38px] rounded-full px-4 py-1.5 text-xs ${
                        item.status === 'submitted' ? 'pd-btn-secondary' : 'pd-btn-subtle'
                      }`}
                    >
                      {item.status === 'submitted' ? (isHi ? 'परिणाम देखें' : 'View Results') : isHi ? 'जारी रखें' : 'Resume'}
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {practicePaperId && (
        <PracticeSetupModal
          paperId={practicePaperId}
          isHi={isHi}
          onClose={() => setPracticePaperId(null)}
        />
      )}
    </section>
  )
}
