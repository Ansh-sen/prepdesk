import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  bulkVerifyPaperTopics,
  bulkVerifyQuestions,
  classifyPaperTopics,
  completeDocumentReview,
  fetchPdfObjectUrl,
  getDocument,
  getProcessingStatus,
  listDocumentQuestions,
  retryDocumentProcessing,
  updateDocumentAnswerKey,
  updateDocumentQuestion,
  updateQuestionTopic,
} from '../api/documents.ts'
import type {
  BulkVerifyResponse,
  DocumentQuestion,
  DocumentSummary,
  ProcessingJob,
} from '../api/documents.ts'
import { createInstituteExam } from '../api/institute.ts'
import { useAuth } from '../auth/context.ts'
import { AuthenticatedImage } from '../components/AuthenticatedImage.tsx'
import { PracticeSetupModal } from '../components/PracticeSetupModal.tsx'
import { ArrowLeftIcon, SparkleIcon } from '../components/ui/Icons.tsx'
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  LoadingState,
  ModalShell,
  SegmentedTabs,
  StatCard,
} from '../components/ui/Primitives.tsx'

const STAGE_SEQUENCE = [
  { key: 'reading_pdf', hi: 'PDF पढ़ा जा रहा है', en: 'Reading PDF' },
  { key: 'extracting_text', hi: 'टेक्स्ट निकाला जा रहा है', en: 'Extracting text' },
  { key: 'ocr_scanned_pages', hi: 'स्कैन पृष्ठों का OCR चल रहा है', en: 'Processing scanned pages (OCR)' },
  { key: 'detecting_questions', hi: 'प्रश्न और विकल्प पहचाने जा रहे हैं', en: 'Detecting questions & options' },
  { key: 'extracting_answer_key', hi: 'उत्तर कुंजी निकाली जा रही है', en: 'Extracting answer key' },
  { key: 'matching_answers', hi: 'उत्तरों का मिलान हो रहा है', en: 'Matching answers' },
  { key: 'preparing_review', hi: 'समीक्षा के लिए पेपर तैयार हो रहा है', en: 'Preparing review' },
]

function optionBadgeLabel(optIndex: number | null, optLabel?: string | null): string {
  if (optIndex == null) return optLabel || '—'
  const letter = String.fromCharCode(65 + optIndex)
  return optLabel && optLabel !== letter ? `${letter} (${optLabel})` : letter
}

function QuestionReviewCard({
  documentId,
  apiPrefix,
  institutionId,
  question,
  isHi,
  selected,
  onToggleSelect,
  onUpdated,
}: {
  documentId: string
  apiPrefix: string
  institutionId: string | null
  question: DocumentQuestion
  isHi: boolean
  selected: boolean
  onToggleSelect: (questionId: string) => void
  onUpdated: (updated: DocumentQuestion) => void
}) {
  const initialText = question.question_hi || question.question_en || ''
  const initialExplanation = question.explanation_hi || question.explanation_en || ''

  const [editing, setEditing] = useState(
    question.verification_status === 'needs_review' && question.warnings.includes('missing_question_text'),
  )
  const [qNumber, setQNumber] = useState(question.source_question_number?.toString() ?? '')
  const [sectionName, setSectionName] = useState(question.section_name ?? '')
  const [qText, setQText] = useState(initialText)
  const [passageText, setPassageText] = useState(question.passage_text ?? '')
  const [explanationText, setExplanationText] = useState(initialExplanation)
  const [options, setOptions] = useState(() =>
    question.options.length > 0
      ? question.options.map((opt) => ({
          option_number: opt.option_number,
          option_label: opt.option_label || String.fromCharCode(65 + opt.option_number),
          text: opt.text_hi || opt.text_en || '',
        }))
      : [0, 1, 2, 3].map((idx) => ({
          option_number: idx,
          option_label: String.fromCharCode(65 + idx),
          text: '',
        })),
  )
  const [selectedAnswer, setSelectedAnswer] = useState<string>(() => {
    if (question.verified_option_number != null) return String(question.verified_option_number)
    if (question.answer_status === 'no_key') return 'no_key'
    if (question.candidate_option_number != null) return String(question.candidate_option_number)
    return 'no_key'
  })
  const [showRaw, setShowRaw] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')

  const topicMeta = question.topic_metadata
  const [topicEditing, setTopicEditing] = useState(false)
  const [topicSubject, setTopicSubject] = useState(topicMeta?.subject ?? question.subject_name ?? '')
  const [topicName, setTopicName] = useState(topicMeta?.topic ?? '')
  const [topicSubtopic, setTopicSubtopic] = useState(topicMeta?.subtopic ?? '')
  const [topicDifficulty, setTopicDifficulty] = useState(topicMeta?.difficulty ?? question.difficulty ?? '')
  const [topicSaving, setTopicSaving] = useState(false)

  async function saveTopicReview(reviewStatus: 'verified' | 'needs_review' | 'unclassified') {
    if (topicSaving) return
    setTopicSaving(true)
    setError('')
    try {
      const updated = await updateQuestionTopic(
        documentId,
        question.id,
        {
          subject: topicSubject.trim() || null,
          topic: topicName.trim() || null,
          subtopic: topicSubtopic.trim() || null,
          difficulty: topicDifficulty.trim() || null,
          review_status: reviewStatus,
        },
        apiPrefix,
        institutionId,
      )
      onUpdated(updated)
      setTopicEditing(false)
      setSavedMsg(isHi ? 'विषय सहेजा गया' : 'Topic saved')
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to save topic.')
    } finally {
      setTopicSaving(false)
    }
  }

  async function saveChanges(explicitAnswerStatus?: 'verified' | 'no_key') {
    if (saving) return
    setSaving(true)
    setError('')
    setSavedMsg('')
    try {
      const cleanedOptions = options
        .map((opt, idx) => ({
          option_number: idx,
          option_label: opt.option_label || String.fromCharCode(65 + idx),
          text: opt.text.trim(),
        }))
        .filter((opt) => opt.text.length > 0)
        .map((opt) => ({
          option_number: opt.option_number,
          option_label: opt.option_label,
          text_hi: question.language === 'en' ? null : opt.text,
          text_en: question.language === 'en' ? opt.text : null,
        }))

      const answerChoice = explicitAnswerStatus ?? (selectedAnswer === 'no_key' ? 'no_key' : 'verified')
      const verifiedOpt = answerChoice === 'verified' ? Number(selectedAnswer) : null

      const updated = await updateDocumentQuestion(
        documentId,
        question.id,
        {
          source_question_number: qNumber.trim() ? Number(qNumber.trim()) : null,
          section_name: sectionName.trim() || null,
          question_hi: question.language === 'en' ? null : qText.trim() || null,
          question_en: question.language === 'en' ? qText.trim() || null : null,
          explanation_hi: question.language === 'en' ? null : explanationText.trim() || null,
          explanation_en: question.language === 'en' ? explanationText.trim() || null : null,
          passage_text: passageText.trim() || null,
          options: cleanedOptions,
          answer_status: answerChoice,
          verified_option_number: verifiedOpt,
          verification_status: 'verified',
        },
        apiPrefix,
        institutionId,
      )
      onUpdated(updated)
      setEditing(false)
      setSavedMsg(isHi ? 'सहेजा गया' : 'Saved')
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to save question.')
    } finally {
      setSaving(false)
    }
  }

  const displayAnswerIdx = question.verified_option_number ?? question.candidate_option_number
  const needsAttention = question.verification_status === 'needs_review' || question.verification_status === 'failed'

  return (
    <article
      className="pd-ios-surface p-4 sm:p-5 space-y-3.5"
      style={{
        borderColor: needsAttention ? 'var(--pd-warning-border)' : 'var(--pd-border)',
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(question.id)}
            aria-label={`Select Q${question.source_question_number ?? question.order_index + 1}`}
            className="h-5 w-5 cursor-pointer rounded-md accent-[#635BFF]"
          />
          <Badge tone="primary">Q{question.source_question_number ?? question.order_index + 1}</Badge>
          {question.section_name && <Badge tone="neutral">{question.section_name}</Badge>}
          <Badge tone="neutral">
            {isHi ? `पृष्ठ ${question.page_start}` : `Page ${question.page_start}`}
            {question.page_end && question.page_end !== question.page_start ? `–${question.page_end}` : ''}
          </Badge>
          <Badge tone="neutral">{question.language}</Badge>
          {question.ocr_used && <Badge tone="violet">OCR</Badge>}
          <Badge
            tone={
              question.verification_status === 'published' || question.verification_status === 'verified'
                ? 'success'
                : needsAttention
                  ? 'warning'
                  : 'info'
            }
          >
            {question.verification_status}
          </Badge>
          {(topicMeta?.subject || topicMeta?.topic) && (
            <Badge tone={topicMeta.review_status === 'verified' ? 'success' : 'warning'}>
              {[topicMeta.subject, topicMeta.topic].filter(Boolean).join(' → ')}
              {topicMeta.confidence != null ? ` (${Math.round(topicMeta.confidence * 100)}%)` : ''}
            </Badge>
          )}
          {(topicMeta?.difficulty || question.difficulty) && (
            <Badge tone="neutral">{topicMeta?.difficulty || question.difficulty}</Badge>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs">
          {question.extraction_confidence != null && (
            <span className="font-medium tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
              {isHi ? 'विश्वास:' : 'Conf:'} {Math.round(question.extraction_confidence * 100)}%
            </span>
          )}
          <Button type="button" variant="secondary" size="sm" pill onClick={() => setEditing((prev) => !prev)}>
            {editing ? (isHi ? 'रद्द करें' : 'Cancel') : isHi ? 'संपादित करें' : 'Edit'}
          </Button>
        </div>
      </div>

      {question.warnings.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {question.warnings.map((w) => (
            <Badge key={w} tone="warning">
              {w}
            </Badge>
          ))}
        </div>
      )}

      {!editing ? (
        <div className="space-y-3.5">
          {question.passage_text && (
            <div className="pd-surface-2 rounded-2xl p-3.5 text-xs leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--pd-text)' }}>
              <strong>{isHi ? 'गद्यांश:' : 'Passage:'}</strong> {question.passage_text}
            </div>
          )}

          <p className="max-w-3xl whitespace-pre-wrap text-sm font-medium leading-relaxed sm:text-[15px]" style={{ color: 'var(--pd-text)' }}>
            {initialText || (
              <span className="italic" style={{ color: 'var(--pd-error-ink)' }}>
                {isHi ? '(प्रश्न पाठ उपलब्ध नहीं — संपादित करके जोड़ें)' : '(Question text missing — click Edit to fill)'}
              </span>
            )}
          </p>

          {question.source_images.length > 0 && (
            <div className="flex flex-wrap gap-3">
              {question.source_images.map((img) => (
                <AuthenticatedImage
                  key={img.asset_id}
                  src={img.url}
                  alt={`Diagram on page ${img.page ?? question.page_start}`}
                  className="max-h-60 rounded-2xl border object-contain"
                />
              ))}
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            {question.options.map((opt) => {
              const isSelected = displayAnswerIdx === opt.option_number
              const labelText = opt.option_label || String.fromCharCode(65 + opt.option_number)
              return (
                <div
                  key={opt.id}
                  style={
                    isSelected
                      ? {
                          borderColor: 'var(--pd-success)',
                          backgroundColor: 'var(--pd-success-soft)',
                          color: 'var(--pd-text)',
                        }
                      : {
                          borderColor: 'var(--pd-border)',
                          backgroundColor: 'var(--pd-surface-2)',
                          color: 'var(--pd-text)',
                        }
                  }
                  className="flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-sm"
                >
                  <span
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold"
                    style={
                      isSelected
                        ? {
                            borderColor: 'var(--pd-success)',
                            backgroundColor: 'var(--pd-success)',
                            color: '#FFFFFF',
                          }
                        : {
                            borderColor: 'var(--pd-border)',
                            backgroundColor: 'var(--pd-surface)',
                            color: 'var(--pd-text-muted)',
                          }
                    }
                  >
                    {labelText}
                  </span>
                  <span className="leading-relaxed">{opt.text_hi || opt.text_en}</span>
                </div>
              )
            })}
          </div>

          <div
            className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs"
            style={{ borderColor: 'var(--pd-border)', color: 'var(--pd-text-muted)' }}
          >
            <div>
              <strong>{isHi ? 'उत्तर:' : 'Answer:'}</strong>{' '}
              {question.answer_status === 'verified' ? (
                <span className="font-semibold" style={{ color: 'var(--pd-success-ink)' }}>
                  {optionBadgeLabel(question.verified_option_number)} ({isHi ? 'सत्यापित' : 'Verified'})
                </span>
              ) : question.candidate_option_number != null ? (
                <span className="font-semibold" style={{ color: 'var(--pd-info-ink)' }}>
                  {optionBadgeLabel(question.candidate_option_number, question.candidate_answer_label)} (
                  {isHi ? 'प्रस्तावित / अनसत्यापित' : 'Candidate / unverified'})
                </span>
              ) : (
                <span className="font-semibold" style={{ color: 'var(--pd-warning-ink)' }}>
                  {isHi ? 'उपलब्ध नहीं' : 'Unavailable / missing'}
                </span>
              )}
              {' · '}
              <span>
                {isHi ? 'स्रोत:' : 'Source:'} {question.answer_source}
                {question.answer_source_page ? ` (p.${question.answer_source_page})` : ''}
              </span>
            </div>

            {question.raw_extracted && (
              <button
                type="button"
                onClick={() => setShowRaw((p) => !p)}
                className="cursor-pointer rounded-full px-2.5 py-1 font-semibold hover:underline"
                style={{ color: 'var(--pd-primary-ink)' }}
              >
                {showRaw ? (isHi ? 'मूल अंश छिपाएं' : 'Hide raw extract') : isHi ? 'मूल निकाला गया अंश देखें' : 'View original extract'}
              </button>
            )}
          </div>

          {/* Topic Tag Strip */}
          <div className="pd-surface-2 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs">
            <div>
              <strong style={{ color: 'var(--pd-text)' }}>{isHi ? 'विषय वर्गीकरण:' : 'Topic path:'}</strong>{' '}
              {topicMeta?.topic || topicMeta?.subject ? (
                <>
                  <span style={{ color: 'var(--pd-text)' }}>
                    {[topicMeta.subject, topicMeta.topic, topicMeta.subtopic].filter(Boolean).join(' → ')}
                  </span>{' '}
                  <span style={{ color: 'var(--pd-text-muted)' }}>
                    [{topicMeta.review_status || 'needs_review'}
                    {topicMeta.confidence != null ? `, ${Math.round(topicMeta.confidence * 100)}%` : ''}]
                  </span>
                </>
              ) : (
                <span className="italic" style={{ color: 'var(--pd-text-muted)' }}>
                  {isHi ? 'अवर्गीकृत' : 'Unclassified'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {topicMeta?.topic && topicMeta.review_status !== 'verified' && (
                <Button
                  type="button"
                  variant="subtle"
                  size="sm"
                  pill
                  disabled={topicSaving}
                  onClick={() => saveTopicReview('verified')}
                >
                  {isHi ? 'विषय सत्यापित करें' : 'Verify topic'}
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                pill
                onClick={() => {
                  setTopicSubject(topicMeta?.subject ?? question.subject_name ?? '')
                  setTopicName(topicMeta?.topic ?? '')
                  setTopicSubtopic(topicMeta?.subtopic ?? '')
                  setTopicDifficulty(topicMeta?.difficulty ?? question.difficulty ?? '')
                  setTopicEditing((prev) => !prev)
                }}
              >
                {topicEditing ? (isHi ? 'बंद करें' : 'Close') : isHi ? 'विषय संपादित करें' : 'Edit topic'}
              </Button>
            </div>
          </div>

          {topicEditing && (
            <div className="pd-surface grid gap-2 p-3 text-xs sm:grid-cols-4">
              <input
                value={topicSubject}
                onChange={(e) => setTopicSubject(e.target.value)}
                placeholder={isHi ? 'विषय (जैसे Polity)' : 'Subject (e.g. Polity)'}
                className="pd-input px-2.5 py-1.5"
              />
              <input
                value={topicName}
                onChange={(e) => setTopicName(e.target.value)}
                placeholder={isHi ? 'अध्याय / Topic' : 'Topic'}
                className="pd-input px-2.5 py-1.5"
              />
              <input
                value={topicSubtopic}
                onChange={(e) => setTopicSubtopic(e.target.value)}
                placeholder={isHi ? 'उप-विषय (वैकल्पिक)' : 'Subtopic (optional)'}
                className="pd-input px-2.5 py-1.5"
              />
              <div className="flex gap-1.5">
                <select
                  value={topicDifficulty}
                  onChange={(e) => setTopicDifficulty(e.target.value)}
                  className="pd-select w-full px-2 py-1.5"
                >
                  <option value="">{isHi ? 'कठिनाई' : 'Difficulty'}</option>
                  <option value="easy">easy</option>
                  <option value="medium">medium</option>
                  <option value="hard">hard</option>
                </select>
                <Button
                  type="button"
                  size="sm"
                  disabled={topicSaving}
                  onClick={() => saveTopicReview('verified')}
                >
                  {isHi ? 'सहेजें' : 'Save'}
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={topicSaving}
                  onClick={() => saveTopicReview('unclassified')}
                  title={isHi ? 'वर्गीकरण हटाएं' : 'Remove incorrect classification'}
                >
                  {isHi ? 'हटाएं' : 'Clear'}
                </Button>
              </div>
            </div>
          )}

          {initialExplanation && (
            <div
              className="rounded-lg border p-3 text-xs leading-relaxed whitespace-pre-wrap"
              style={{
                borderColor: 'var(--pd-info-border)',
                backgroundColor: 'var(--pd-info-soft)',
                color: 'var(--pd-text)',
              }}
            >
              <strong>{isHi ? 'व्याख्या:' : 'Explanation:'}</strong> {initialExplanation}
            </div>
          )}

          {showRaw && question.raw_extracted && (
            <pre
              className="max-h-48 overflow-auto rounded-lg border p-3 text-xs"
              style={{
                backgroundColor: '#0B1220',
                borderColor: '#2B3950',
                color: '#F1F5F9',
              }}
            >
              {JSON.stringify(question.raw_extracted, null, 2)}
            </pre>
          )}
        </div>
      ) : (
        <div className="space-y-3 border-t pt-3" style={{ borderColor: 'var(--pd-border)' }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'प्रश्न संख्या' : 'Question number'}
              <input
                type="number"
                min={1}
                value={qNumber}
                onChange={(e) => setQNumber(e.target.value)}
                className="pd-input mt-1 w-full px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'अनुभाग / विषय' : 'Section / Subject'}
              <input
                value={sectionName}
                onChange={(e) => setSectionName(e.target.value)}
                className="pd-input mt-1 w-full px-3 py-2 text-sm font-normal"
              />
            </label>
          </div>

          <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
            {isHi ? 'गद्यांश (यदि लागू हो)' : 'Shared passage (optional)'}
            <textarea
              rows={2}
              value={passageText}
              onChange={(e) => setPassageText(e.target.value)}
              className="pd-textarea mt-1 w-full p-2.5 text-sm font-normal"
            />
          </label>

          <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
            {isHi ? 'प्रश्न पाठ' : 'Question text'}
            <textarea
              rows={3}
              value={qText}
              onChange={(e) => setQText(e.target.value)}
              className="pd-textarea mt-1 w-full p-2.5 text-sm font-normal"
            />
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'विकल्प' : 'Options'}
              </span>
              {options.length < 10 && (
                <button
                  type="button"
                  onClick={() =>
                    setOptions((prev) => [
                      ...prev,
                      {
                        option_number: prev.length,
                        option_label: String.fromCharCode(65 + prev.length),
                        text: '',
                      },
                    ])
                  }
                  className="cursor-pointer text-xs font-semibold hover:underline"
                  style={{ color: 'var(--pd-primary)' }}
                >
                  + {isHi ? 'विकल्प जोड़ें' : 'Add option'}
                </button>
              )}
            </div>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="w-8 text-center text-xs font-bold" style={{ color: 'var(--pd-text-muted)' }}>
                  {String.fromCharCode(65 + idx)}
                </span>
                <input
                  value={opt.text}
                  onChange={(e) =>
                    setOptions((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, text: e.target.value } : item)),
                    )
                  }
                  className="pd-input w-full px-3 py-2 text-sm"
                />
              </div>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'सही उत्तर चुनें' : 'Correct answer'}
              <select
                value={selectedAnswer}
                onChange={(e) => setSelectedAnswer(e.target.value)}
                className="pd-select mt-1 w-full px-3 py-2 text-sm font-normal"
              >
                <option value="no_key">
                  {isHi ? 'उत्तर उपलब्ध नहीं (अचिह्नित / No key)' : 'Answer unavailable (No key)'}
                </option>
                {options.map((opt, idx) => (
                  <option key={idx} value={String(idx)}>
                    {String.fromCharCode(65 + idx)} — {opt.text.slice(0, 40) || `Option ${idx + 1}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold" style={{ color: 'var(--pd-text)' }}>
              {isHi ? 'व्याख्या (वैकल्पिक)' : 'Explanation (optional)'}
              <input
                value={explanationText}
                onChange={(e) => setExplanationText(e.target.value)}
                className="pd-input mt-1 w-full px-3 py-2 text-sm font-normal"
              />
            </label>
          </div>

          {error && (
            <AlertBanner tone="error" role="alert">
              {error}
            </AlertBanner>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={saving} onClick={() => saveChanges()}>
              {saving ? (isHi ? 'सहेजा जा रहा है...' : 'Saving...') : isHi ? 'सहेजें और सत्यापित करें' : 'Save & Verify'}
            </Button>
            <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={() => saveChanges('no_key')}>
              {isHi ? 'उत्तर अनुपलब्ध चिह्नित करें' : 'Mark answer unavailable'}
            </Button>
          </div>
        </div>
      )}

      {savedMsg && (
        <p className="text-xs font-semibold" style={{ color: 'var(--pd-success-ink)' }}>
          {savedMsg}
        </p>
      )}
    </article>
  )
}

export function DocumentDetailPage({
  workspace = 'student',
}: {
  workspace?: 'student' | 'institute'
} = {}) {
  const { documentId = '' } = useParams()
  return <DocumentDetailPageInner key={documentId} documentId={documentId} workspace={workspace} />
}

function DocumentDetailPageInner({
  documentId,
  workspace,
}: {
  documentId: string
  workspace: 'student' | 'institute'
}) {
  const { language, user } = useAuth()
  const isHi = language === 'hi'

  const apiPrefix = workspace === 'institute' ? '/api/v1/institute/documents' : '/api/v1/documents'
  const institutionId = workspace === 'institute' ? (user?.institutions?.[0]?.institution_id ?? null) : null
  const backPath = workspace === 'institute' ? '/institute/documents' : '/student/papers'

  const [doc, setDoc] = useState<DocumentSummary | null>(null)
  const [job, setJob] = useState<ProcessingJob | null>(null)
  const [questions, setQuestions] = useState<DocumentQuestion[]>([])
  const [filter, setFilter] = useState<'all' | 'needs_review' | 'missing_key'>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [banner, setBanner] = useState('')
  const [finalizing, setFinalizing] = useState(false)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [bulkLoading, setBulkLoading] = useState(false)
  const [bulkResult, setBulkResult] = useState<BulkVerifyResponse | null>(null)
  const [showKeyReview, setShowKeyReview] = useState(true)
  const [showPracticeModal, setShowPracticeModal] = useState(false)

  const [showExamForm, setShowExamForm] = useState(false)
  const [examTitle, setExamTitle] = useState('')
  const [examQCount, setExamQCount] = useState('')
  const [examDurationMin, setExamDurationMin] = useState('60')
  const [examSaving, setExamSaving] = useState(false)
  const [classifyingTopics, setClassifyingTopics] = useState(false)
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null)
  const [loadingPdf, setLoadingPdf] = useState(false)

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl)
    }
  }, [pdfPreviewUrl])

  async function handleOpenOriginalPdf() {
    if (!documentId || loadingPdf) return
    setLoadingPdf(true)
    setError('')
    try {
      const nextUrl = await fetchPdfObjectUrl(documentId, apiPrefix, institutionId)
      setPdfPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return nextUrl
      })
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to load original PDF.')
    } finally {
      setLoadingPdf(false)
    }
  }

  const loadFullData = useCallback(async () => {
    if (!documentId) return
    try {
      const [summary, qResp] = await Promise.all([
        getDocument(documentId, apiPrefix, institutionId),
        listDocumentQuestions(documentId, apiPrefix, institutionId),
      ])
      setDoc(summary)
      setJob(summary.latest_job)
      setQuestions(qResp.items)
      setError('')
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to load document.')
    } finally {
      setLoading(false)
    }
  }, [documentId, apiPrefix, institutionId])

  useEffect(() => {
    if (!documentId) return
    let active = true
    Promise.all([
      getDocument(documentId, apiPrefix, institutionId),
      listDocumentQuestions(documentId, apiPrefix, institutionId),
    ])
      .then(([summary, qResp]) => {
        if (!active) return
        setDoc(summary)
        setJob(summary.latest_job)
        setQuestions(qResp.items)
        setError('')
      })
      .catch((issue: unknown) => {
        if (!active) return
        setError(issue instanceof Error ? issue.message : 'Unable to load document.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [documentId, apiPrefix, institutionId])

  const isRunning =
    doc !== null && ['uploaded', 'processing', 'queued'].includes(job?.status || doc.status)

  useEffect(() => {
    if (!documentId || !isRunning) return
    const timer = window.setInterval(async () => {
      try {
        const statusResp = await getProcessingStatus(documentId, apiPrefix, institutionId)
        setJob(statusResp.job)
        if (!['queued', 'processing'].includes(statusResp.job?.status || statusResp.document_status)) {
          await loadFullData()
        }
      } catch {
        // Keep polling transiently
      }
    }, 1200)
    return () => window.clearInterval(timer)
  }, [documentId, isRunning, loadFullData, apiPrefix, institutionId])

  async function handleRetry() {
    setError('')
    setBanner('')
    try {
      const updated = await retryDocumentProcessing(documentId, apiPrefix, institutionId)
      setDoc(updated)
      setJob(updated.latest_job)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to retry processing.')
    }
  }

  async function handleClassifyTopics() {
    if (!documentId || classifyingTopics) return
    setClassifyingTopics(true)
    setError('')
    setBanner('')
    try {
      const res = await classifyPaperTopics(documentId, apiPrefix, institutionId)
      await loadFullData()
      setBanner(
        isHi
          ? `विषय वर्गीकरण पूर्ण: ${res.verified_count} सत्यापित, ${res.needs_review_count} समीक्षा हेतु, ${res.unclassified_count} अवर्गीकृत।`
          : `Topic classification complete: ${res.verified_count} preserved verified, ${res.needs_review_count} needs review, ${res.unclassified_count} unclassified.`,
      )
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to classify topics.')
    } finally {
      setClassifyingTopics(false)
    }
  }

  async function handleBulkVerifyTopics() {
    if (!documentId || classifyingTopics) return
    setClassifyingTopics(true)
    setError('')
    setBanner('')
    try {
      const res = await bulkVerifyPaperTopics(documentId, 0.72, apiPrefix, institutionId)
      await loadFullData()
      setBanner(
        isHi
          ? `${res.verified_now} उच्च-विश्वास विषय सत्यापित किए गए (${res.skipped} छोड़े गए)।`
          : `Verified ${res.verified_now} high-confidence suggested topics (${res.skipped} skipped for manual review).`,
      )
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to bulk verify topics.')
    } finally {
      setClassifyingTopics(false)
    }
  }

  async function handleAcceptAllMatched() {
    const entries = questions
      .filter((q) => q.candidate_option_number != null && q.answer_status !== 'verified' && q.answer_source !== 'ambiguous')
      .map((q) => ({
        question_id: q.id,
        option_index: q.candidate_option_number,
        answer_status: 'verified' as const,
      }))
    if (entries.length === 0) return
    setError('')
    setBanner('')
    try {
      await updateDocumentAnswerKey(documentId, entries, apiPrefix, institutionId)
      await loadFullData()
      setBanner(
        isHi
          ? `${entries.length} मिलान किए गए उत्तर सत्यापित किए गए।`
          : `Verified ${entries.length} matched candidate answers.`,
      )
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to apply answer key.')
    }
  }

  function toggleQuestionSelection(questionId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(questionId)) next.delete(questionId)
      else next.add(questionId)
      return next
    })
  }

  function selectByPreset(preset: 'all' | 'clear' | 'valid_matched' | 'high_conf' | 'zero_warnings') {
    if (preset === 'clear') {
      setSelectedIds(new Set())
      return
    }
    const chosen = questions
      .filter((q) => {
        if (preset === 'all') return true
        if (preset === 'valid_matched') {
          return (
            q.candidate_option_number != null &&
            q.answer_source !== 'missing' &&
            q.answer_source !== 'ambiguous' &&
            !q.warnings.includes('suspicious_hindi_ocr') &&
            !q.warnings.includes('ocr_low_confidence') &&
            q.options.length >= 2
          )
        }
        if (preset === 'high_conf') {
          const conf = q.extraction_confidence ?? 0
          return conf >= 0.8 && q.options.length >= 2
        }
        if (preset === 'zero_warnings') {
          return q.warnings.length === 0 && q.options.length >= 2
        }
        return false
      })
      .map((q) => q.id)
    setSelectedIds(new Set(chosen))
  }

  async function handleBulkVerify(action: 'verify_matched' | 'mark_no_key') {
    if (bulkLoading || !documentId) return
    setBulkLoading(true)
    setError('')
    setBanner('')
    setBulkResult(null)
    try {
      const targetIds = selectedIds.size > 0 ? Array.from(selectedIds) : questions.map((q) => q.id)
      const res = await bulkVerifyQuestions(
        documentId,
        { action, question_ids: targetIds },
        apiPrefix,
        institutionId,
      )
      setBulkResult(res)
      await loadFullData()
      setBanner(
        isHi
          ? `थोक सत्यापन पूर्ण: ${res.verified_count} सत्यापित, ${res.skipped_count} छोड़े गए।`
          : `Bulk verification complete: ${res.verified_count} verified, ${res.skipped_count} skipped.`,
      )
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Bulk verification failed.')
    } finally {
      setBulkLoading(false)
    }
  }

  async function handleCompleteReview() {
    if (finalizing) return
    setFinalizing(true)
    setError('')
    setBanner('')
    try {
      const updated = await completeDocumentReview(
        documentId,
        { accept_matched_candidates: true },
        apiPrefix,
        institutionId,
      )
      setDoc(updated)
      await loadFullData()
      setBanner(
        isHi
          ? 'पेपर सफलतापूर्वक सत्यापित और सहेजा गया है।'
          : 'Paper verified and saved successfully.',
      )
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to complete review.')
    } finally {
      setFinalizing(false)
    }
  }

  async function handleCreateInstituteExam(event: FormEvent) {
    event.preventDefault()
    if (!doc || examSaving) return
    setExamSaving(true)
    setError('')
    try {
      const created = await createInstituteExam(
        {
          question_paper_id: doc.id,
          title: examTitle.trim() || `${doc.title} Exam`,
          question_count: examQCount.trim() ? Number(examQCount.trim()) : null,
          duration_minutes: examDurationMin.trim() ? Number(examDurationMin.trim()) : null,
        },
        institutionId,
      )
      setShowExamForm(false)
      setBanner(
        isHi
          ? `संस्थान परीक्षा "${created.title}" (${created.questions_count} प्रश्न) तैयार की गई।`
          : `Created institute exam "${created.title}" (${created.questions_count} questions).`,
      )
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to create exam.')
    } finally {
      setExamSaving(false)
    }
  }

  if (loading) {
    return <LoadingState message={isHi ? 'पेपर लोड हो रहा है...' : 'Loading paper review...'} rows={4} />
  }

  if (error && !doc) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-6 text-center">
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
        <Link to={backPath} className="pd-btn pd-btn-secondary inline-flex px-4 py-2 text-xs">
          {isHi ? '← डैशबोर्ड पर वापस जाएं' : '← Back to documents'}
        </Link>
      </div>
    )
  }

  if (!doc) return null

  const activeStageIndex = STAGE_SEQUENCE.findIndex((s) => s.key === job?.current_stage)
  const filteredQuestions = questions.filter((q) => {
    if (filter === 'needs_review') {
      return q.verification_status === 'needs_review' || q.verification_status === 'failed'
    }
    if (filter === 'missing_key') {
      return q.verified_option_number == null && q.candidate_option_number == null
    }
    return true
  })

  const keyEntries = doc.metadata?.answer_key_entries ?? []
  const hasAnyKeyInfo =
    keyEntries.length > 0 || questions.some((q) => q.candidate_option_number != null || q.verified_option_number != null)
  const playableQuestionsCount = questions.filter((q) => q.options.length >= 2).length

  return (
    <section className="mx-auto max-w-6xl space-y-5 p-3.5 sm:space-y-6 sm:p-6">
      {/* Header & Action Bar */}
      <div className="pd-ios-spotlight p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <Link
              to={backPath}
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors hover:opacity-85"
              style={{
                backgroundColor: 'var(--pd-surface)',
                borderColor: 'var(--pd-border)',
                color: 'var(--pd-primary-ink)',
              }}
            >
              <ArrowLeftIcon className="h-3.5 w-3.5" />
              <span>
                {workspace === 'institute'
                  ? isHi
                    ? 'संस्थान पेपर'
                    : 'Institute Documents'
                  : isHi
                    ? 'मेरे पेपर'
                    : 'My Papers'}
              </span>
            </Link>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--pd-text)' }}>
                {doc.title}
              </h1>
              <Badge tone={['published', 'verified', 'ready'].includes(doc.status) ? 'success' : 'warning'}>
                {doc.status}
              </Badge>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--pd-text-muted)' }}>
              {doc.original_filename} · {doc.page_count} {isHi ? 'पृष्ठ' : 'pages'}
              {doc.exam_name ? ` · ${doc.exam_name}` : ''}
              {doc.exam_year ? ` (${doc.exam_year})` : ''}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" pill onClick={handleOpenOriginalPdf} disabled={loadingPdf}>
              {loadingPdf ? (isHi ? 'PDF खुल रहा है...' : 'Opening PDF...') : isHi ? 'मूल PDF देखें' : 'View PDF'}
            </Button>
            <Button type="button" variant="secondary" size="sm" pill onClick={handleRetry} disabled={isRunning}>
              {isHi ? 'पुनः प्रोसेस करें' : 'Re-run extraction'}
            </Button>
            {!isRunning && questions.length > 0 && (
              <>
                <Button type="button" variant="violet" size="sm" pill onClick={handleClassifyTopics} disabled={classifyingTopics}>
                  <SparkleIcon className="h-3.5 w-3.5" />
                  <span>
                    {classifyingTopics
                      ? isHi
                        ? 'वर्गीकरण हो रहा...'
                        : 'Classifying...'
                      : isHi
                        ? 'विषय स्वतः वर्गीकृत करें'
                        : 'Auto-Classify Topics'}
                  </span>
                </Button>
                {questions.some((q) => q.topic_metadata?.review_status === 'needs_review' && (q.topic_metadata?.confidence ?? 0) >= 0.72) && (
                  <Button type="button" variant="subtle" size="sm" pill onClick={handleBulkVerifyTopics} disabled={classifyingTopics}>
                    {isHi ? 'सुझाए गए विषय सत्यापित करें' : 'Verify Suggested Topics (≥72%)'}
                  </Button>
                )}
              </>
            )}
            {workspace === 'student' && !isRunning && playableQuestionsCount > 0 && (
              <>
                <Button type="button" size="sm" pill onClick={() => setShowPracticeModal(true)}>
                  {isHi ? 'अभ्यास शुरू करें' : 'Start Practice'}
                </Button>
                <Link to={`/student/exams/paper/${doc.id}`} className="pd-btn pd-btn-subtle min-h-[38px] rounded-full px-4 py-1.5 text-xs">
                  {isHi ? 'परीक्षा मोड' : 'Exam Mode'}
                </Link>
              </>
            )}
            {workspace === 'institute' && !isRunning && ['published', 'verified', 'ready'].includes(doc.status) && (
              <Button
                type="button"
                size="sm"
                pill
                onClick={() => {
                  setExamTitle(`${doc.title} Test`)
                  setExamQCount(String(questions.length))
                  setShowExamForm((p) => !p)
                }}
              >
                {isHi ? 'परीक्षा सेट बनाएं' : 'Create Institute Exam'}
              </Button>
            )}
            {!isRunning && questions.length > 0 && doc.status !== 'published' && (
              <>
                <Button type="button" variant="subtle" size="sm" pill onClick={handleAcceptAllMatched}>
                  {isHi ? 'मिलान उत्तर स्वीकारें' : 'Verify matched keys'}
                </Button>
                <Button type="button" size="sm" pill disabled={finalizing} onClick={handleCompleteReview}>
                  {finalizing
                    ? isHi
                      ? 'पुष्टि हो रही है...'
                      : 'Confirming...'
                    : isHi
                      ? 'पेपर की पुष्टि करें'
                      : 'Confirm Paper'}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {error && (
        <AlertBanner tone="error" role="alert">
          {error}
        </AlertBanner>
      )}
      {banner && <AlertBanner tone="success">{banner}</AlertBanner>}

      {isRunning && (
        <div className="pd-ios-surface p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold tracking-tight" style={{ color: 'var(--pd-text)' }}>
                {isHi ? 'दस्तावेज़ प्रोसेस हो रहा है...' : 'Processing Document...'}
              </h2>
              <p className="mt-1 text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                {isHi ? 'पृष्ठ:' : 'Pages:'} {job?.processed_pages ?? 0} / {job?.total_pages ?? doc.page_count}
                {job?.ocr_pages_count ? ` · OCR pages: ${job.ocr_pages_count}` : ''}
              </p>
            </div>
            <Badge tone="info">{isHi ? 'लाइव प्रगति' : 'Live Progress'}</Badge>
          </div>
          <ol className="grid gap-2.5 sm:grid-cols-2">
            {STAGE_SEQUENCE.map((stage, idx) => {
              const isCurrent = stage.key === job?.current_stage
              const isDone = activeStageIndex > idx
              const style = isCurrent
                ? {
                    borderColor: 'var(--pd-primary)',
                    backgroundColor: 'var(--pd-primary-soft)',
                    color: 'var(--pd-primary-ink)',
                  }
                : isDone
                  ? {
                      borderColor: 'var(--pd-success-border)',
                      backgroundColor: 'var(--pd-success-soft)',
                      color: 'var(--pd-success-ink)',
                    }
                  : {
                      borderColor: 'var(--pd-border)',
                      backgroundColor: 'var(--pd-surface-2)',
                      color: 'var(--pd-text-muted)',
                    }
              return (
                <li
                  key={stage.key}
                  style={style}
                  className="flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold sm:text-sm"
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-[11px]">
                    {isDone ? '✓' : isCurrent ? '●' : idx + 1}
                  </span>
                  <span>{isHi ? stage.hi : stage.en}</span>
                </li>
              )
            })}
          </ol>
        </div>
      )}

      {doc.status === 'failed' && job?.safe_error_message && (
        <AlertBanner tone="error" role="alert">
          <p className="font-semibold">{isHi ? 'प्रोसेसिंग विफल रही:' : 'Processing failed:'}</p>
          <p className="mt-1">{job.safe_error_message}</p>
        </AlertBanner>
      )}

      {!isRunning && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label={isHi ? 'कुल प्रश्न' : 'Total questions'} value={questions.length} tone="primary" />
            <StatCard
              label={isHi ? 'समीक्षा आवश्यक' : 'Needs review'}
              value={questions.filter((q) => q.verification_status === 'needs_review' || q.verification_status === 'failed').length}
              tone="warning"
            />
            <StatCard
              label={isHi ? 'सत्यापित उत्तर' : 'Verified answers'}
              value={questions.filter((q) => q.answer_status === 'verified').length}
              tone="success"
            />
            <StatCard label={isHi ? 'OCR पृष्ठ' : 'OCR pages'} value={job?.ocr_pages_count ?? 0} tone="violet" />
          </div>

          {doc.metadata?.warnings && doc.metadata.warnings.length > 0 && (
            <AlertBanner tone="warning">
              <strong>{isHi ? 'दस्तावेज़ चेतावनी:' : 'Document warnings:'}</strong> {doc.metadata.warnings.join(', ')}
            </AlertBanner>
          )}

          {showExamForm && workspace === 'institute' && (
            <div className="pd-ios-surface p-5">
              <form onSubmit={handleCreateInstituteExam} className="space-y-3.5">
                <h2 className="text-sm font-bold" style={{ color: 'var(--pd-text)' }}>
                  {isHi ? 'नया संस्थान परीक्षा सेट बनाएं' : 'Create Institute Exam Set'}
                </h2>
                <div className="grid gap-3 sm:grid-cols-3">
                  <input
                    required
                    value={examTitle}
                    onChange={(e) => setExamTitle(e.target.value)}
                    placeholder={isHi ? 'परीक्षा का नाम' : 'Exam title'}
                    className="pd-input px-3.5 py-2 text-sm"
                  />
                  <input
                    type="number"
                    min={1}
                    max={questions.length}
                    value={examQCount}
                    onChange={(e) => setExamQCount(e.target.value)}
                    placeholder={isHi ? 'प्रश्न संख्या' : 'Question count'}
                    className="pd-input px-3.5 py-2 text-sm"
                  />
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={examDurationMin}
                    onChange={(e) => setExamDurationMin(e.target.value)}
                    placeholder={isHi ? 'अवधि (मिनट)' : 'Duration (minutes)'}
                    className="pd-input px-3.5 py-2 text-sm"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" size="sm" pill disabled={examSaving}>
                    {examSaving ? (isHi ? 'सहेजा जा रहा है...' : 'Creating...') : isHi ? 'परीक्षा बनाएं' : 'Create Exam'}
                  </Button>
                  <Button type="button" variant="secondary" size="sm" pill onClick={() => setShowExamForm(false)}>
                    {isHi ? 'रद्द करें' : 'Cancel'}
                  </Button>
                </div>
              </form>
            </div>
          )}

          {/* Answer-Key Review Section */}
          <div className="pd-ios-surface p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold sm:text-base" style={{ color: 'var(--pd-text)' }}>
                  {isHi
                    ? `उत्तर कुंजी समीक्षा (${keyEntries.length})`
                    : `Answer-Key Review (${keyEntries.length})`}
                </h2>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                pill
                onClick={() => setShowKeyReview((p) => !p)}
              >
                {showKeyReview ? (isHi ? 'छिपाएं' : 'Collapse') : isHi ? 'विवरण देखें' : 'Show'}
              </Button>
            </div>
            {showKeyReview && (
              <div>
                {!hasAnyKeyInfo ? (
                  <AlertBanner tone="warning">
                    {isHi ? 'उत्तर कुंजी नहीं मिली (Answer key not detected).' : 'Answer key not detected in this PDF.'}
                  </AlertBanner>
                ) : keyEntries.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--pd-text-muted)' }}>
                    {isHi
                      ? 'प्रश्नों के साथ उत्तर जानकारी नीचे सूचीबद्ध है।'
                      : 'Matched answers are shown on individual question cards below.'}
                  </p>
                ) : (
                  <>
                    <div className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto md:hidden">
                      {keyEntries.map((entry, idx) => (
                        <div
                          key={`${entry.question_number}-${entry.source_page}-${idx}-m`}
                          className="rounded-xl border p-2.5 text-xs"
                          style={{ borderColor: 'var(--pd-border)', backgroundColor: 'var(--pd-surface-2)' }}
                        >
                          <div className="flex items-center justify-between font-bold" style={{ color: 'var(--pd-text)' }}>
                            <span>Q{entry.question_number}</span>
                            <span style={{ color: 'var(--pd-primary-ink)' }}>
                              {entry.option_index != null
                                ? optionBadgeLabel(entry.option_index, entry.option_label)
                                : entry.option_label}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-[11px]" style={{ color: 'var(--pd-text-muted)' }}>
                            p.{entry.source_page} · {Math.round((entry.confidence ?? 0) * 100)}%
                          </p>
                        </div>
                      ))}
                    </div>
                    <div className="hidden max-h-56 overflow-auto rounded-2xl border md:block" style={{ borderColor: 'var(--pd-border)' }}>
                      <table className="w-full text-left text-xs">
                        <thead style={{ backgroundColor: 'var(--pd-surface-2)', color: 'var(--pd-text-muted)' }}>
                          <tr>
                            <th className="px-3.5 py-2.5">Q#</th>
                            <th className="px-3.5 py-2.5">{isHi ? 'निकाला गया उत्तर' : 'Extracted Key'}</th>
                            <th className="px-3.5 py-2.5">{isHi ? 'मूल पाठ' : 'Raw Key Text'}</th>
                            <th className="px-3.5 py-2.5">{isHi ? 'पृष्ठ / स्रोत' : 'Page / Source'}</th>
                            <th className="px-3.5 py-2.5">{isHi ? 'विश्वास' : 'Conf'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y" style={{ borderColor: 'var(--pd-border)' }}>
                          {keyEntries.map((entry, idx) => (
                            <tr key={`${entry.question_number}-${entry.source_page}-${idx}`} style={{ borderColor: 'var(--pd-border)' }}>
                              <td className="px-3.5 py-2 font-semibold" style={{ color: 'var(--pd-text)' }}>
                                Q{entry.question_number}
                              </td>
                              <td className="px-3.5 py-2" style={{ color: 'var(--pd-text)' }}>
                                {entry.option_index != null
                                  ? optionBadgeLabel(entry.option_index, entry.option_label)
                                  : `Invalid (${entry.option_label})`}
                              </td>
                              <td className="max-w-xs truncate px-3.5 py-2" style={{ color: 'var(--pd-text-muted)' }} title={entry.raw_line || ''}>
                                {entry.raw_line || entry.option_label}
                              </td>
                              <td className="px-3.5 py-2" style={{ color: 'var(--pd-text-muted)' }}>
                                p.{entry.source_page} · {entry.source_kind}
                              </td>
                              <td className="px-3.5 py-2 tabular-nums" style={{ color: 'var(--pd-text-muted)' }}>
                                {Math.round((entry.confidence ?? 0) * 100)}%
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

          {/* Bulk Verification Controls */}
          {questions.length > 0 && (
            <div className="pd-ios-surface p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="mr-1 font-semibold" style={{ color: 'var(--pd-text)' }}>
                    {isHi ? `चयनित (${selectedIds.size}):` : `Selected (${selectedIds.size}):`}
                  </span>
                  <Button type="button" variant="secondary" size="sm" pill onClick={() => selectByPreset('all')}>
                    {isHi ? 'सभी चुनें' : 'Select All'}
                  </Button>
                  <Button type="button" variant="secondary" size="sm" pill onClick={() => selectByPreset('valid_matched')}>
                    {isHi ? 'मान्य उत्तर मिलान' : 'Valid Matched'}
                  </Button>
                  <Button type="button" variant="secondary" size="sm" pill onClick={() => selectByPreset('high_conf')}>
                    {isHi ? 'उच्च विश्वास ≥80%' : 'High Conf ≥80%'}
                  </Button>
                  <Button type="button" variant="secondary" size="sm" pill onClick={() => selectByPreset('zero_warnings')}>
                    {isHi ? 'बिना चेतावनी' : 'Zero Warnings'}
                  </Button>
                  {selectedIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => selectByPreset('clear')}
                      className="cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium hover:underline"
                      style={{ color: 'var(--pd-text-muted)' }}
                    >
                      {isHi ? 'साफ़ करें' : 'Clear'}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    pill
                    disabled={bulkLoading}
                    onClick={() => handleBulkVerify('verify_matched')}
                  >
                    {bulkLoading
                      ? isHi
                        ? 'सत्यापित हो रहा है...'
                        : 'Verifying...'
                      : isHi
                        ? 'पात्र प्रश्न थोक सत्यापित करें'
                        : 'Bulk Verify Eligible'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    pill
                    disabled={bulkLoading}
                    onClick={() => handleBulkVerify('mark_no_key')}
                  >
                    {isHi ? 'थोक में बिना कुंजी चिह्नित करें' : 'Bulk Mark No Key'}
                  </Button>
                </div>
              </div>

              {bulkResult && bulkResult.skipped_items.length > 0 && (
                <AlertBanner tone="warning">
                  <p className="font-semibold">
                    {isHi
                      ? `${bulkResult.skipped_count} प्रश्न सुरक्षा कारणों से छोड़े गए:`
                      : `${bulkResult.skipped_count} questions skipped by safety checks:`}
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {bulkResult.skipped_items.slice(0, 10).map((item) => (
                      <li key={item.question_id}>
                        Q{item.source_question_number ?? item.order_index + 1}: {item.reasons.join(', ')}
                      </li>
                    ))}
                  </ul>
                </AlertBanner>
              )}
            </div>
          )}

          {/* Unified iOS Segmented Filter Control */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedTabs
              ariaLabel={isHi ? 'प्रश्न फ़िल्टर' : 'Question filters'}
              value={filter}
              onChange={setFilter}
              options={[
                {
                  value: 'all',
                  label: isHi ? 'सभी' : 'All',
                  count: questions.length,
                },
                {
                  value: 'needs_review',
                  label: isHi ? 'समीक्षा आवश्यक' : 'Needs Review',
                  count: questions.filter(
                    (q) => q.verification_status === 'needs_review' || q.verification_status === 'failed',
                  ).length,
                },
                {
                  value: 'missing_key',
                  label: isHi ? 'बिना उत्तर' : 'Missing Answer',
                  count: questions.filter(
                    (q) => q.verified_option_number == null && q.candidate_option_number == null,
                  ).length,
                },
              ]}
            />
          </div>

          {filteredQuestions.length === 0 ? (
            <EmptyState
              title={
                questions.length === 0
                  ? isHi
                    ? 'कोई प्रश्न नहीं निकाला जा सका'
                    : 'No questions were detected from this PDF'
                  : isHi
                    ? 'इस फ़िल्टर में कोई प्रश्न नहीं'
                    : 'No questions match this filter'
              }
              description={
                questions.length === 0
                  ? isHi
                    ? 'पृष्ठ लेआउट या OCR जांचें और पुनः प्रोसेस करने का प्रयास करें।'
                    : 'Inspect the PDF layout or retry extraction.'
                  : isHi
                    ? 'अन्य प्रश्न देखने के लिए "सभी" फ़िल्टर चुनें।'
                    : 'Switch filter to All to inspect every extracted question.'
              }
            />
          ) : (
            <div className="space-y-4">
              {filteredQuestions.map((question) => (
                <QuestionReviewCard
                  key={question.id}
                  documentId={doc.id}
                  apiPrefix={apiPrefix}
                  institutionId={institutionId}
                  question={question}
                  isHi={isHi}
                  selected={selectedIds.has(question.id)}
                  onToggleSelect={toggleQuestionSelection}
                  onUpdated={(updated) =>
                    setQuestions((prev) => prev.map((q) => (q.id === updated.id ? updated : q)))
                  }
                />
              ))}
            </div>
          )}
        </>
      )}

      {showPracticeModal && doc && (
        <PracticeSetupModal
          paperId={doc.id}
          isHi={isHi}
          onClose={() => setShowPracticeModal(false)}
        />
      )}

      <ModalShell
        open={Boolean(pdfPreviewUrl)}
        onClose={() => {
          setPdfPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev)
            return null
          })
        }}
        maxWidth="max-w-4xl"
        labelledBy="original-pdf-title"
      >
        {pdfPreviewUrl && (
          <div className="space-y-3.5 pr-2">
            <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
              <h2 id="original-pdf-title" className="truncate text-base font-bold" style={{ color: 'var(--pd-text)' }}>
                {doc.original_filename}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={pdfPreviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pd-btn pd-btn-secondary min-h-[38px] rounded-full px-3.5 py-1.5 text-xs"
                >
                  {isHi ? 'नए टैब में खोलें' : 'Open in new tab'}
                </a>
                <a
                  href={pdfPreviewUrl}
                  download={doc.original_filename}
                  className="pd-btn pd-btn-subtle min-h-[38px] rounded-full px-3.5 py-1.5 text-xs"
                >
                  {isHi ? 'डाउनलोड' : 'Download'}
                </a>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  pill
                  onClick={() => {
                    setPdfPreviewUrl((prev) => {
                      if (prev) URL.revokeObjectURL(prev)
                      return null
                    })
                  }}
                >
                  {isHi ? 'बंद करें' : 'Close'}
                </Button>
              </div>
            </div>
            <iframe
              src={pdfPreviewUrl}
              title={doc.original_filename}
              className="h-[70vh] w-full rounded-2xl border"
              style={{ borderColor: 'var(--pd-border)', backgroundColor: '#fff' }}
            />
          </div>
        )}
      </ModalShell>
    </section>
  )
}
