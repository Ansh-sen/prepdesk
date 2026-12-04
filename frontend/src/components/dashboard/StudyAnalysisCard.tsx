import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { StudentProgressDashboard } from '../../api/exams.ts'
import { ChevronRightIcon, TrendLineIcon } from '../ui/Icons.tsx'
import { Badge, ProgressBar } from '../ui/Primitives.tsx'

export type DailyActivityBucket = {
  dayKey: string
  weekdayLabel: string
  dateLabel: string
  examCount: number
  practiceCount: number
  totalCount: number
}

export type WeeklyActivitySummary = {
  days: DailyActivityBucket[]
  activeDaysCount: number
  totalActivities7d: number
  examDurationSeconds7d: number
  maxDayCount: number
}

type AnalysisViewMode = 'activity' | 'trend' | 'topics'

function formatSecondsShort(totalSec: number): string {
  if (totalSec <= 0) return '0m'
  const mins = Math.floor(totalSec / 60)
  const hrs = Math.floor(mins / 60)
  const remMins = mins % 60
  if (hrs > 0) return `${hrs}h ${remMins}m`
  if (mins > 0) return `${mins}m ${totalSec % 60}s`
  return `${totalSec}s`
}

export function StudyAnalysisCard({
  weekly,
  recentExams,
  topicWeaknesses,
  topicStrengths,
  averagePercentage,
  bestPercentage,
  isHi,
}: {
  weekly: WeeklyActivitySummary
  recentExams: StudentProgressDashboard['exam_summary']['recent_exams']
  topicWeaknesses: StudentProgressDashboard['topic_weaknesses']
  topicStrengths: StudentProgressDashboard['topic_strengths']
  averagePercentage: number | null
  bestPercentage: number | null
  isHi: boolean
}) {
  const [viewMode, setViewMode] = useState<AnalysisViewMode>('activity')

  const defaultActiveDay =
    [...weekly.days].reverse().find((d) => d.totalCount > 0)?.dayKey ??
    weekly.days[weekly.days.length - 1]?.dayKey ??
    ''
  const [selectedDayKey, setSelectedDayKey] = useState<string>(defaultActiveDay)

  const selectedDay = weekly.days.find((d) => d.dayKey === selectedDayKey) ?? weekly.days[weekly.days.length - 1]
  const trendPoints = [...recentExams]
    .filter((ex) => ex.percentage != null)
    .slice(0, 7)
    .reverse()

  const [selectedTrendId, setSelectedTrendId] = useState<string>(
    trendPoints[trendPoints.length - 1]?.attempt_id ?? '',
  )
  const activeTrendPoint =
    trendPoints.find((pt) => pt.attempt_id === selectedTrendId) ??
    trendPoints[trendPoints.length - 1] ??
    null

  const chartMax = Math.max(2, weekly.maxDayCount)
  const midTick = Math.max(1, Math.ceil(chartMax / 2))

  const viewOptions: Array<{ value: AnalysisViewMode; label: string }> = [
    { value: 'activity', label: isHi ? 'गतिविधि' : 'Activity' },
    { value: 'trend', label: isHi ? 'स्कोर' : 'Score' },
    { value: 'topics', label: isHi ? 'विषय' : 'Topics' },
  ]

  return (
    <section className="pd-ios-surface lg:col-span-7 min-w-0 p-4 sm:p-6 space-y-4">
      {/* Header + iOS Capsule Segmented Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
              style={{ backgroundColor: 'var(--pd-primary-soft)', color: 'var(--pd-primary)' }}
            >
              <TrendLineIcon className="h-3.5 w-3.5" />
            </span>
            <h2 className="truncate text-base font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'अध्ययन व प्रदर्शन विश्लेषण' : 'Study & Performance Analysis'}
            </h2>
            <Badge tone={weekly.activeDaysCount > 0 ? 'success' : 'neutral'} className="shrink-0">
              {weekly.activeDaysCount}/7 {isHi ? 'दिन' : 'd'}
            </Badge>
          </div>
          <p className="mt-1 pl-9 text-xs" style={{ color: 'var(--pd-text-muted)' }}>
            {isHi ? 'साप्ताहिक गतिविधि, स्कोर ट्रेंड और विषय पकड़' : '7-day session rhythm, exam score trajectory & topic mastery'}
          </p>
        </div>

        {/* iOS Segmented Capsule Control */}
        <div
          role="tablist"
          aria-label={isHi ? 'विश्लेषण दृश्य' : 'Analysis views'}
          className="pd-ios-pill-track inline-flex w-full shrink-0 p-1 sm:w-auto"
        >
          {viewOptions.map((opt) => {
            const active = viewMode === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setViewMode(opt.value)}
                style={
                  active
                    ? {
                        backgroundColor: 'var(--pd-surface)',
                        color: 'var(--pd-text)',
                        boxShadow: 'var(--pd-shadow-sm)',
                      }
                    : { color: 'var(--pd-text-muted)' }
                }
                className="pd-ios-tab-item min-h-[34px] flex-1 cursor-pointer rounded-full px-3 py-1 text-xs font-semibold sm:flex-none"
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* VIEW 1: 7-Day Activity Stacked SVG Chart */}
      {viewMode === 'activity' && (
        <div className="space-y-3">
          {/* Open clean 3-stat strip — zero extra bordered boxes */}
          <div className="grid grid-cols-3 gap-2 px-1">
            <div>
              <p className="text-[11px] font-medium" style={{ color: 'var(--pd-text-muted)' }}>
                {isHi ? 'सत्र (7 दिन)' : 'Sessions (7d)'}
              </p>
              <p className="mt-0.5 text-lg font-bold tracking-tight tabular-nums" style={{ color: 'var(--pd-text)' }}>
                {weekly.totalActivities7d}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium" style={{ color: 'var(--pd-text-muted)' }}>
                {isHi ? 'सक्रिय दिन' : 'Active Days'}
              </p>
              <p className="mt-0.5 text-lg font-bold tracking-tight tabular-nums" style={{ color: 'var(--pd-success)' }}>
                {weekly.activeDaysCount}/7
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium" style={{ color: 'var(--pd-text-muted)' }}>
                {isHi ? 'परीक्षा समय' : 'Exam Time'}
              </p>
              <p className="mt-0.5 text-lg font-bold tracking-tight tabular-nums" style={{ color: 'var(--pd-primary)' }}>
                {formatSecondsShort(weekly.examDurationSeconds7d)}
              </p>
            </div>
          </div>

          {/* Plot Canvas */}
          <div className="pd-ios-inset-group p-3 sm:p-4">
            <svg viewBox="0 0 364 148" className="h-auto w-full select-none" role="img" aria-label="Weekly study sessions bar chart">
              {[
                { val: chartMax, y: 20 },
                { val: midTick, y: 64 },
                { val: 0, y: 108 },
              ].map((tick) => (
                <g key={`${tick.val}-${tick.y}`}>
                  <line
                    x1="28"
                    x2="356"
                    y1={tick.y}
                    y2={tick.y}
                    stroke="var(--pd-border)"
                    strokeWidth="1"
                    strokeDasharray={tick.val === 0 ? undefined : '3 4'}
                  />
                  <text x="22" y={tick.y + 3.5} textAnchor="end" fontSize="9.5" fill="var(--pd-text-muted)">
                    {tick.val}
                  </text>
                </g>
              ))}

              {weekly.days.map((day, idx) => {
                const slotWidth = 46
                const cx = 34 + idx * slotWidth + slotWidth / 2
                const isSelected = selectedDay?.dayKey === day.dayKey
                const maxPlotHeight = 88
                const examH = day.examCount > 0 ? Math.max(8, Math.round((day.examCount / chartMax) * maxPlotHeight)) : 0
                const pracH = day.practiceCount > 0 ? Math.max(8, Math.round((day.practiceCount / chartMax) * maxPlotHeight)) : 0
                const totalBarH = Math.min(maxPlotHeight, examH + pracH)
                const scaledExamH = day.totalCount > 0 ? Math.round((day.examCount / day.totalCount) * totalBarH) : 0
                const scaledPracH = totalBarH - scaledExamH
                const barWidth = 18

                return (
                  <g
                    key={day.dayKey}
                    className="cursor-pointer"
                    onClick={() => setSelectedDayKey(day.dayKey)}
                    onMouseEnter={() => setSelectedDayKey(day.dayKey)}
                  >
                    <rect
                      x={cx - 21}
                      y="8"
                      width="42"
                      height="132"
                      rx="10"
                      fill={isSelected ? 'var(--pd-primary-soft)' : 'transparent'}
                    />

                    {day.totalCount === 0 ? (
                      <rect x={cx - barWidth / 2} y="102" width={barWidth} height="6" rx="3" fill="var(--pd-border)" />
                    ) : (
                      <>
                        {scaledExamH > 0 && (
                          <rect
                            x={cx - barWidth / 2}
                            y={108 - scaledExamH}
                            width={barWidth}
                            height={scaledExamH}
                            rx={scaledPracH === 0 ? 7 : 3}
                            fill="var(--pd-primary)"
                          />
                        )}
                        {scaledPracH > 0 && (
                          <rect
                            x={cx - barWidth / 2}
                            y={108 - scaledExamH - scaledPracH}
                            width={barWidth}
                            height={scaledPracH}
                            rx="7"
                            fill="var(--pd-accent)"
                          />
                        )}
                        <text
                          x={cx}
                          y={101 - totalBarH}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="700"
                          fill="var(--pd-text)"
                        >
                          {day.totalCount}
                        </text>
                      </>
                    )}

                    <text
                      x={cx}
                      y="128"
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight={isSelected ? '700' : '500'}
                      fill={isSelected ? 'var(--pd-primary)' : 'var(--pd-text-muted)'}
                    >
                      {day.weekdayLabel}
                    </text>
                  </g>
                )
              })}
            </svg>

            <div
              className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs"
              style={{ borderColor: 'var(--pd-border)' }}
            >
              <span className="font-medium" style={{ color: 'var(--pd-text)' }}>
                {selectedDay ? (
                  <>
                    <strong style={{ color: 'var(--pd-primary)' }}>{selectedDay.dateLabel}</strong>
                    {' · '}
                    {selectedDay.examCount} {isHi ? 'परीक्षा' : 'exam'}
                    {' · '}
                    {selectedDay.practiceCount} {isHi ? 'अभ्यास' : 'practice'}
                  </>
                ) : null}
              </span>
              <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--pd-primary)' }} />
                  {isHi ? 'परीक्षा' : 'Exams'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--pd-accent)' }} />
                  {isHi ? 'अभ्यास' : 'Practice'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: Exam Score & Accuracy Curve with Interactive Node Inspection */}
      {viewMode === 'trend' && (
        <div className="space-y-3">
          {trendPoints.length === 0 ? (
            <div className="pd-ios-inset-group flex flex-col items-center justify-center gap-2.5 p-6 text-center">
              <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
                {isHi
                  ? 'स्कोर ट्रेंड चार्ट देखने के लिए परीक्षा मोड में कम से कम 1 परीक्षा पूरी करें।'
                  : 'Complete a timed exam in Exam Mode to unlock your score and accuracy curve.'}
              </p>
              <Link
                to="/student/exams"
                style={{ borderRadius: '9999px' }}
                className="pd-btn pd-btn-primary px-4 py-1.5 text-xs"
              >
                {isHi ? 'परीक्षा मोड खोलें →' : 'Open Exam Mode →'}
              </Link>
            </div>
          ) : trendPoints.length === 1 ? (
            <div className="pd-ios-inset-group p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-bold sm:text-sm" style={{ color: 'var(--pd-text)' }}>
                  {trendPoints[0].title}
                </span>
                <Badge tone="primary">{trendPoints[0].percentage}%</Badge>
              </div>
              <ProgressBar value={trendPoints[0].percentage ?? 0} max={100} tone="primary" height="7px" />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                <span>
                  {isHi
                    ? 'प्रगति वक्र बनाने के लिए 1 और परीक्षा पूरी करें।'
                    : 'Complete 1 more timed exam to plot your multi-attempt curve.'}
                </span>
                <Link
                  to={`/student/exams/report/${trendPoints[0].attempt_id}`}
                  className="inline-flex items-center gap-0.5 font-semibold"
                  style={{ color: 'var(--pd-primary)' }}
                >
                  <span>{isHi ? 'रिपोर्ट' : 'Report'}</span>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ) : (
            <div className="pd-ios-inset-group p-3 sm:p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? 'औसत' : 'Avg'}: <strong style={{ color: 'var(--pd-text)' }}>{averagePercentage ?? '—'}%</strong>
                  {' · '}
                  {isHi ? 'सर्वश्रेष्ठ' : 'Best'}: <strong style={{ color: 'var(--pd-success)' }}>{bestPercentage ?? '—'}%</strong>
                </span>
                <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-3 rounded-full" style={{ backgroundColor: 'var(--pd-primary)' }} />
                    {isHi ? 'स्कोर %' : 'Score %'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-0.5 w-3 border-t-2 border-dashed" style={{ borderColor: 'var(--pd-accent)' }} />
                    {isHi ? 'सटीकता %' : 'Accuracy %'}
                  </span>
                </div>
              </div>

              <svg viewBox="0 0 364 136" className="h-auto w-full select-none" role="img" aria-label="Exam score trend chart">
                {[100, 50, 0].map((val) => {
                  const y = 18 + ((100 - val) / 100) * 86
                  return (
                    <g key={val}>
                      <line x1="30" x2="354" y1={y} y2={y} stroke="var(--pd-border)" strokeDasharray={val === 0 ? undefined : '3 4'} />
                      <text x="25" y={y + 3} textAnchor="end" fontSize="9" fill="var(--pd-text-muted)">
                        {val}%
                      </text>
                    </g>
                  )
                })}
                {(() => {
                  const coords = trendPoints.map((pt, idx) => {
                    const x = 44 + (idx / Math.max(1, trendPoints.length - 1)) * 296
                    const pct = Math.max(0, Math.min(100, pt.percentage ?? 0))
                    const y = 18 + ((100 - pct) / 100) * 86
                    const acc = pt.accuracy_pct != null ? Math.max(0, Math.min(100, pt.accuracy_pct)) : null
                    const ay = acc != null ? 18 + ((100 - acc) / 100) * 86 : null
                    return { x, y, pct, acc, ay, pt }
                  })
                  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x},${c.y}`).join(' ')
                  const areaPath = `${linePath} L${coords[coords.length - 1].x},104 L${coords[0].x},104 Z`
                  const accCoords = coords.filter((c) => c.ay != null)
                  const accPath = accCoords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x},${c.ay}`).join(' ')
                  return (
                    <>
                      <path d={areaPath} fill="var(--pd-primary)" fillOpacity="0.14" />
                      <path d={linePath} fill="none" stroke="var(--pd-primary)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                      {accCoords.length >= 2 && (
                        <path
                          d={accPath}
                          fill="none"
                          stroke="var(--pd-accent)"
                          strokeWidth="1.8"
                          strokeDasharray="4 4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}
                      {coords.map((c, i) => {
                        const isNodeSelected = activeTrendPoint?.attempt_id === c.pt.attempt_id
                        return (
                          <g
                            key={c.pt.attempt_id}
                            className="cursor-pointer"
                            onClick={() => setSelectedTrendId(c.pt.attempt_id)}
                            onMouseEnter={() => setSelectedTrendId(c.pt.attempt_id)}
                          >
                            {isNodeSelected && (
                              <circle cx={c.x} cy={c.y} r="8" fill="var(--pd-primary)" fillOpacity="0.18" />
                            )}
                            <circle
                              cx={c.x}
                              cy={c.y}
                              r={isNodeSelected ? '5' : '4'}
                              fill="var(--pd-surface)"
                              stroke="var(--pd-primary)"
                              strokeWidth="2.4"
                            />
                            <text
                              x={c.x}
                              y={Math.max(12, c.y - 9)}
                              textAnchor="middle"
                              fontSize="8.5"
                              fontWeight="700"
                              fill={isNodeSelected ? 'var(--pd-primary)' : 'var(--pd-text)'}
                            >
                              {Math.round(c.pct)}%
                            </text>
                            <text
                              x={c.x}
                              y="124"
                              textAnchor="middle"
                              fontSize="9"
                              fontWeight={isNodeSelected ? '700' : '500'}
                              fill={isNodeSelected ? 'var(--pd-primary)' : 'var(--pd-text-muted)'}
                            >
                              #{i + 1}
                            </text>
                          </g>
                        )
                      })}
                    </>
                  )
                })()}
              </svg>

              {activeTrendPoint && (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs"
                  style={{ borderColor: 'var(--pd-border)' }}
                >
                  <div className="min-w-0 flex-1">
                    <span className="truncate font-semibold" style={{ color: 'var(--pd-text)' }}>
                      {activeTrendPoint.title}
                    </span>
                    <span className="ml-2 text-[11px] tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                      {activeTrendPoint.accuracy_pct != null ? `${activeTrendPoint.accuracy_pct}% acc` : ''}
                      {' · '}
                      {Math.round(activeTrendPoint.avg_time_per_question_ms / 1000)}s/Q
                    </span>
                  </div>
                  <Link
                    to={`/student/exams/report/${activeTrendPoint.attempt_id}`}
                    className="inline-flex items-center gap-0.5 text-xs font-semibold"
                    style={{ color: 'var(--pd-primary)' }}
                  >
                    <span>{isHi ? 'रिपोर्ट' : 'Report'}</span>
                    <ChevronRightIcon className="h-3.5 w-3.5" />
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: Topic Mastery & Verification Threshold Guidance */}
      {viewMode === 'topics' && (
        <div className="pd-ios-inset-group p-3.5 sm:p-4 space-y-3">
          {topicWeaknesses.length === 0 && topicStrengths.length === 0 ? (
            <p className="py-3 text-center text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
              {isHi
                ? 'विषयवार पकड़ देखने के लिए सत्यापित प्रश्नों वाली परीक्षा पूरी करें (न्यूनतम 3 प्रश्न प्रति विषय)।'
                : 'Complete exams with verified topics (min 3 verified questions per topic) to unlock mastery bars.'}
            </p>
          ) : (
            <div className="space-y-2.5">
              {topicWeaknesses.slice(0, 3).map((t) => (
                <div key={`w-${t.topic_id}`} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold" style={{ color: 'var(--pd-text)' }}>
                      {t.subject} → {t.topic}
                    </span>
                    <span className="shrink-0 font-bold tabular-nums" style={{ color: 'var(--pd-error-ink)' }}>
                      {t.accuracy_pct ?? 0}% ({t.correct_count}/{t.sample_count})
                    </span>
                  </div>
                  <ProgressBar value={t.accuracy_pct ?? 0} max={100} tone="error" height="6px" />
                </div>
              ))}
              {topicStrengths.slice(0, 3).map((t) => (
                <div key={`s-${t.topic_id}`} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold" style={{ color: 'var(--pd-text)' }}>
                      {t.subject} → {t.topic}
                    </span>
                    <span className="shrink-0 font-bold tabular-nums" style={{ color: 'var(--pd-success-ink)' }}>
                      {t.accuracy_pct ?? 0}% ({t.correct_count}/{t.sample_count})
                    </span>
                  </div>
                  <ProgressBar value={t.accuracy_pct ?? 0} max={100} tone="success" height="6px" />
                </div>
              ))}
            </div>
          )}
          <p className="border-t pt-2.5 text-[11px] leading-relaxed" style={{ borderColor: 'var(--pd-border)', color: 'var(--pd-text-muted)' }}>
            {isHi
              ? 'नोट: 3 से कम सत्यापित प्रश्न या अवर्गीकृत प्रश्न विषय रैंकिंग में नहीं जोड़े जाते ताकि विश्लेषण सटीक रहे।'
              : 'Note: Topics below 3 verified questions or unclassified paper questions are omitted from mastery rankings.'}
          </p>
        </div>
      )}
    </section>
  )
}
