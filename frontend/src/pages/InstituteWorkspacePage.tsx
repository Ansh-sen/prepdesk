import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getInstituteContext, getInstituteExamResults, listInstituteExams } from '../api/institute.ts'
import type {
  InstituteExamItem,
  InstituteExamResultsResponse,
  InstituteInfo,
} from '../api/institute.ts'
import { useAuth } from '../auth/context.ts'
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  LoadingState,
  SegmentedTabs,
  StatCard,
} from '../components/ui/Primitives.tsx'
import { ArrowLeftIcon, BuildingDeskIcon, SearchIcon, UsersIcon } from '../components/ui/Icons.tsx'
import { DocumentsDashboardPage } from './DocumentsDashboardPage.tsx'

export function InstituteWorkspacePage() {
  const { language } = useAuth()
  const isHi = language === 'hi'

  const [institutions, setInstitutions] = useState<InstituteInfo[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [exams, setExams] = useState<InstituteExamItem[]>([])
  const [examSearch, setExamSearch] = useState('')
  const [selectedResults, setSelectedResults] = useState<InstituteExamResultsResponse | null>(null)
  const [resultStatusFilter, setResultStatusFilter] = useState<'all' | 'submitted' | 'in_progress' | 'expired'>('all')
  const [loadingResultsFor, setLoadingResultsFor] = useState<string | null>(null)
  const [resultsError, setResultsError] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [activeTab, setActiveTab] = useState<'all' | 'documents' | 'exams'>('all')

  useEffect(() => {
    let active = true
    getInstituteContext()
      .then((ctx) => {
        if (!active) return
        setInstitutions(ctx.institutions)
        const firstId = ctx.institutions[0]?.id ?? null
        setSelectedId(firstId)
        setError('')
        if (firstId) {
          return listInstituteExams(firstId).then((res) => {
            if (active) setExams(res.items)
          })
        }
      })
      .catch((issue: unknown) => {
        if (!active) return
        setError(issue instanceof Error ? issue.message : 'Unable to load institute workspace.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  function handleSelectInstitution(nextId: string) {
    setSelectedId(nextId)
    setSelectedResults(null)
    setResultsError('')
    listInstituteExams(nextId)
      .then((res) => setExams(res.items))
      .catch(() => setExams([]))
  }

  async function handleViewResults(testId: string) {
    if (!activeInst || loadingResultsFor) return
    setLoadingResultsFor(testId)
    setResultsError('')
    setResultStatusFilter('all')
    try {
      const res = await getInstituteExamResults(testId, activeInst.id)
      setSelectedResults(res)
    } catch (issue) {
      setResultsError(issue instanceof Error ? issue.message : 'Unable to load exam results.')
    } finally {
      setLoadingResultsFor(null)
    }
  }

  const activeInst = institutions.find((i) => i.id === selectedId) ?? institutions[0] ?? null

  if (loading) {
    return <LoadingState message={isHi ? 'संस्थान कार्यक्षेत्र लोड हो रहा है...' : 'Loading institute workspace...'} rows={4} />
  }

  if (error || !activeInst) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 p-6">
        <AlertBanner tone="warning" role="alert">
          {error ||
            (isHi
              ? 'आपके खाते से अभी कोई सक्रिय संस्थान जुड़ा नहीं है। व्यवस्थापक से संस्थान भूमिका असाइन करने को कहें।'
              : 'No active institution membership is currently assigned to your account.')}
        </AlertBanner>
        <Link to="/student/papers" className="pd-btn pd-btn-secondary inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 py-1.5 text-xs">
          <ArrowLeftIcon className="h-3.5 w-3.5" />
          <span>{isHi ? 'छात्र कार्यक्षेत्र पर जाएं' : 'Switch to Student Papers'}</span>
        </Link>
      </div>
    )
  }

  const filteredExams = exams.filter((e) =>
    examSearch.trim() ? e.title.toLowerCase().includes(examSearch.trim().toLowerCase()) : true,
  )

  const filteredResults = selectedResults
    ? selectedResults.results.filter((row) =>
        resultStatusFilter === 'all' ? true : row.status === resultStatusFilter,
      )
    : []

  const scoredResults = selectedResults
    ? selectedResults.results.filter((r) => r.score != null)
    : []
  const avgResultScore =
    scoredResults.length > 0
      ? Math.round((scoredResults.reduce((acc, r) => acc + (r.score ?? 0), 0) / scoredResults.length) * 100) / 100
      : null

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-3.5 sm:space-y-6 sm:p-6">
      {/* Structured Institute Workspace Header */}
      <div className="pd-ios-spotlight p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="primary">
                <BuildingDeskIcon className="h-3.5 w-3.5" />
                <span>{isHi ? 'शिक्षक / संस्थान कार्यक्षेत्र' : 'Teacher & Institute Workspace'}</span>
              </Badge>
              <Badge tone="violet">{activeInst.role}</Badge>
            </div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--pd-text)' }}>
              {activeInst.name}
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed sm:text-sm" style={{ color: 'var(--pd-text-muted)' }}>
              {isHi
                ? 'संस्थान-विशिष्ट प्रश्न पत्र अपलोड, बल्क सत्यापन, समयबद्ध परीक्षा सेट और छात्र परिणाम प्रबंधन।'
                : 'Isolated institution repository for question papers, bulk teacher verification, timed exams, and student results.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {institutions.length > 1 && (
              <select
                value={activeInst.id}
                onChange={(e) => handleSelectInstitution(e.target.value)}
                aria-label="Select institution"
                className="pd-select min-h-[40px] rounded-full px-3.5 py-1.5 text-xs font-semibold"
              >
                {institutions.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name} ({inst.role})
                  </option>
                ))}
              </select>
            )}
            <SegmentedTabs
              ariaLabel="Workspace sections"
              value={activeTab}
              onChange={setActiveTab}
              options={[
                { value: 'all', label: isHi ? 'सभी अनुभाग' : 'All Sections' },
                { value: 'documents', label: isHi ? 'पेपर अपलोड' : 'Papers & Upload' },
                { value: 'exams', label: isHi ? 'परीक्षा सेट' : 'Exam Sets', count: exams.length },
              ]}
            />
          </div>
        </div>
      </div>

      {activeTab !== 'exams' && (
        <div className="-mx-3.5 sm:-mx-6">
          <DocumentsDashboardPage
            key={activeInst.id}
            workspace="institute"
            institutionId={activeInst.id}
            institutionName={activeInst.name}
          />
        </div>
      )}

      {activeTab !== 'documents' && (
        <div className="pd-ios-surface p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'तैयार संस्थान परीक्षाएं' : 'Institute Exam Sets & Student Performance'}
              </h2>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                {isHi
                  ? 'किसी भी सत्यापित संस्थान पेपर को खोलकर "परीक्षा सेट बनाएं" से नई परीक्षा तैयार करें।'
                  : 'Open any verified institute paper to publish a new timed exam set or inspect student attempts.'}
              </p>
            </div>
            <div className="relative w-full sm:w-60">
              <SearchIcon
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--pd-text-muted)' }}
              />
              <input
                type="search"
                value={examSearch}
                onChange={(e) => setExamSearch(e.target.value)}
                placeholder={isHi ? 'परीक्षा खोजें...' : 'Filter exam sets...'}
                aria-label="Filter institute exam sets"
                className="pd-input min-h-[40px] w-full rounded-full py-1.5 pl-9 pr-3.5 text-xs"
              />
            </div>
          </div>

          {filteredExams.length === 0 ? (
            <EmptyState
              icon={<BuildingDeskIcon className="h-5 w-5" />}
              title={isHi ? 'कोई संस्थान परीक्षा सेट नहीं मिला' : 'No institute exam sets match'}
              description={
                exams.length === 0
                  ? isHi
                    ? 'पहले किसी संस्थान प्रश्न पत्र की समीक्षा व पुष्टि करें, फिर उससे परीक्षा सेट बनाएं।'
                    : 'Verify and confirm a question paper above, then create an institute exam set from its review page.'
                  : isHi
                    ? 'फ़िल्टर बदलकर देखें।'
                    : 'Try clearing the search query to see all institute exams.'
              }
            />
          ) : (
            <>
              {/* Mobile Cards for Exam Sets */}
              <div className="pd-ios-inset-group divide-y md:hidden" style={{ borderColor: 'var(--pd-border)' }}>
                {filteredExams.map((exam) => (
                  <div
                    key={`${exam.id}-m`}
                    className="pd-ios-inset-row p-4 space-y-3"
                    style={{ borderColor: 'var(--pd-border)' }}
                  >
                    <div>
                      <p className="font-semibold" style={{ color: 'var(--pd-text)' }}>
                        {exam.title}
                      </p>
                      <p className="mt-1 text-xs tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                        {exam.questions_count} {isHi ? 'प्रश्न' : 'Qs'} ·{' '}
                        {exam.duration_seconds ? `${Math.round(exam.duration_seconds / 60)} min` : '—'} · +
                        {exam.correct_marks} / -{exam.wrong_penalty}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="subtle"
                        size="sm"
                        pill
                        onClick={() => handleViewResults(exam.id)}
                        disabled={loadingResultsFor === exam.id}
                      >
                        {loadingResultsFor === exam.id
                          ? isHi
                            ? 'लोड हो रहा...'
                            : 'Loading...'
                          : isHi
                            ? 'परिणाम देखें'
                            : 'View Results'}
                      </Button>
                      {exam.question_paper_id && (
                        <Link
                          to={`/institute/documents/${exam.question_paper_id}`}
                          className="pd-btn pd-btn-secondary min-h-[38px] rounded-full px-3.5 py-1.5 text-xs"
                        >
                          {isHi ? 'स्रोत पेपर देखें' : 'View Source Paper'}
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table for Exam Sets */}
              <div className="hidden overflow-x-auto rounded-2xl border md:block" style={{ borderColor: 'var(--pd-border)' }}>
                <table className="w-full text-left text-xs">
                  <thead style={{ backgroundColor: 'var(--pd-surface-2)', color: 'var(--pd-text-muted)' }}>
                    <tr>
                      <th className="px-4 py-3">{isHi ? 'परीक्षा का नाम' : 'Exam Title'}</th>
                      <th className="px-4 py-3 text-right">{isHi ? 'प्रश्न' : 'Questions'}</th>
                      <th className="px-4 py-3 text-right">{isHi ? 'अवधि' : 'Duration'}</th>
                      <th className="px-4 py-3 text-right">{isHi ? 'अंकन' : 'Marking'}</th>
                      <th className="px-4 py-3 text-right">{isHi ? 'कार्रवाई' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--pd-border)' }}>
                    {filteredExams.map((exam) => (
                      <tr key={exam.id} style={{ borderColor: 'var(--pd-border)' }}>
                        <td className="px-4 py-3 font-semibold" style={{ color: 'var(--pd-text)' }}>
                          {exam.title}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums" style={{ color: 'var(--pd-text)' }}>
                          {exam.questions_count}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                          {exam.duration_seconds ? `${Math.round(exam.duration_seconds / 60)} min` : '—'}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                          +{exam.correct_marks} / -{exam.wrong_penalty}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-2">
                            <Button
                              type="button"
                              variant="subtle"
                              size="sm"
                              pill
                              onClick={() => handleViewResults(exam.id)}
                              disabled={loadingResultsFor === exam.id}
                            >
                              {loadingResultsFor === exam.id
                                ? isHi
                                  ? 'लोड हो रहा...'
                                  : 'Loading...'
                                : isHi
                                  ? 'परिणाम देखें'
                                  : 'View Results'}
                            </Button>
                            {exam.question_paper_id && (
                              <Link
                                to={`/institute/documents/${exam.question_paper_id}`}
                                className="pd-btn pd-btn-secondary min-h-[38px] rounded-full px-3.5 py-1.5 text-xs"
                              >
                                {isHi ? 'स्रोत पेपर देखें' : 'View Source Paper'}
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {resultsError && (
            <AlertBanner tone="error" role="alert">
              {resultsError}
            </AlertBanner>
          )}

          {selectedResults && (
            <div className="pd-surface-2 rounded-2xl space-y-4 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border"
                    style={{
                      backgroundColor: 'var(--pd-surface)',
                      borderColor: 'var(--pd-border)',
                      color: 'var(--pd-primary-ink)',
                    }}
                  >
                    <UsersIcon className="h-4 w-4" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                      {selectedResults.title} — {isHi ? 'छात्र परिणाम' : 'Student Results'} ({selectedResults.attempts_count})
                    </h3>
                    <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                      {isHi ? 'सभी छात्र प्रयासों का वास्तविक मूल्यांकन विवरण' : 'Verified attempt telemetry for this institute exam set'}
                    </p>
                  </div>
                </div>
                <Button type="button" variant="secondary" size="sm" pill onClick={() => setSelectedResults(null)}>
                  {isHi ? 'बंद करें' : 'Close'}
                </Button>
              </div>

              {selectedResults.attempts_count > 0 && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <StatCard label={isHi ? 'कुल प्रयास' : 'Total Attempts'} value={selectedResults.attempts_count} tone="primary" />
                  <StatCard
                    label={isHi ? 'औसत स्कोर' : 'Average Score'}
                    value={avgResultScore != null ? avgResultScore : '—'}
                    tone="info"
                  />
                  <StatCard
                    label={isHi ? 'जमा किए गए' : 'Submitted'}
                    value={selectedResults.results.filter((r) => r.status === 'submitted').length}
                    tone="success"
                    className="col-span-2 sm:col-span-1"
                  />
                </div>
              )}

              <SegmentedTabs
                ariaLabel="Filter results by status"
                value={resultStatusFilter}
                onChange={setResultStatusFilter}
                options={[
                  { value: 'all', label: isHi ? 'सभी' : 'All', count: selectedResults.results.length },
                  {
                    value: 'submitted',
                    label: isHi ? 'जमा' : 'Submitted',
                    count: selectedResults.results.filter((r) => r.status === 'submitted').length,
                  },
                  {
                    value: 'in_progress',
                    label: isHi ? 'प्रगति में' : 'In Progress',
                    count: selectedResults.results.filter((r) => r.status === 'in_progress').length,
                  },
                  {
                    value: 'expired',
                    label: isHi ? 'समय समाप्त' : 'Expired',
                    count: selectedResults.results.filter((r) => r.status === 'expired').length,
                  },
                ]}
              />

              {filteredResults.length === 0 ? (
                <EmptyState
                  title={isHi ? 'कोई छात्र परिणाम नहीं' : 'No student attempts match'}
                  description={
                    selectedResults.results.length === 0
                      ? isHi
                        ? 'अभी तक किसी छात्र ने यह परीक्षा जमा नहीं की है।'
                        : 'No student attempts have been submitted for this exam yet.'
                      : isHi
                        ? 'अन्य प्रयास देखने के लिए "सभी" चुनें।'
                        : 'Switch filter to All to view other attempt statuses.'
                  }
                />
              ) : (
                <>
                  {/* Mobile Student Result Cards */}
                  <div className="pd-ios-inset-group divide-y md:hidden" style={{ borderColor: 'var(--pd-border)' }}>
                    {filteredResults.map((row) => (
                      <div key={`${row.attempt_id}-m`} className="p-3.5 text-xs space-y-2" style={{ borderColor: 'var(--pd-border)' }}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold" style={{ color: 'var(--pd-text)' }}>
                            {row.student_name || row.student_id.slice(0, 8)}
                          </span>
                          <Badge tone={row.status === 'submitted' ? 'success' : row.status === 'expired' ? 'error' : 'warning'}>
                            {row.status}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                          <span>
                            Score: <strong style={{ color: 'var(--pd-text)' }}>{row.score ?? '—'}</strong> ({row.correct_count}✓ / {row.wrong_count}✗ / {row.skipped_count}–)
                          </span>
                          <span>{row.submitted_at ? new Date(row.submitted_at).toLocaleDateString() : row.submission_reason || '—'}</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop Student Result Table */}
                  <div className="hidden overflow-x-auto rounded-2xl border md:block" style={{ borderColor: 'var(--pd-border)', backgroundColor: 'var(--pd-surface)' }}>
                    <table className="min-w-full text-left text-xs">
                      <thead style={{ backgroundColor: 'var(--pd-surface-2)', color: 'var(--pd-text-muted)' }}>
                        <tr>
                          <th className="px-3.5 py-2.5">{isHi ? 'छात्र' : 'Student'}</th>
                          <th className="px-3.5 py-2.5">{isHi ? 'स्थिति' : 'Status'}</th>
                          <th className="px-3.5 py-2.5">{isHi ? 'कारण' : 'Reason'}</th>
                          <th className="px-3.5 py-2.5 text-right">{isHi ? 'स्कोर' : 'Score'}</th>
                          <th className="px-3.5 py-2.5 text-right">C / W / S</th>
                          <th className="px-3.5 py-2.5 text-right">{isHi ? 'सबमिट समय' : 'Submitted'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y" style={{ borderColor: 'var(--pd-border)' }}>
                        {filteredResults.map((row) => (
                          <tr key={row.attempt_id} style={{ borderColor: 'var(--pd-border)' }}>
                            <td className="px-3.5 py-2.5 font-semibold" style={{ color: 'var(--pd-text)' }}>
                              {row.student_name || row.student_id.slice(0, 8)}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <Badge tone={row.status === 'submitted' ? 'success' : row.status === 'expired' ? 'error' : 'warning'}>
                                {row.status}
                              </Badge>
                            </td>
                            <td className="px-3.5 py-2.5" style={{ color: 'var(--pd-text-muted)' }}>
                              {row.submission_reason || '—'}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-bold tabular-nums" style={{ color: 'var(--pd-text)' }}>
                              {row.score ?? '—'}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums">
                              <span style={{ color: 'var(--pd-success-ink)' }}>{row.correct_count}</span> /{' '}
                              <span style={{ color: 'var(--pd-error-ink)' }}>{row.wrong_count}</span> /{' '}
                              <span style={{ color: 'var(--pd-text-muted)' }}>{row.skipped_count}</span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right" style={{ color: 'var(--pd-text-muted)' }}>
                              {row.submitted_at ? new Date(row.submitted_at).toLocaleString() : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
