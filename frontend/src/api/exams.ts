import { apiJson } from './client.ts'
import type { QuestionTopicMetadata } from './documents.ts'

export type IntegrityPolicy = {
  fullscreen_required: boolean
  max_tab_switches: number
  max_fullscreen_exits: number
  max_focus_losses: number
  block_copy_paste: boolean
  block_context_menu: boolean
  auto_submit_on_violation: boolean
  max_total_violations: number
  warning_threshold: number
}

export type AvailablePaperForExam = {
  paper_id: string
  title: string
  exam_name: string | null
  exam_year: number | null
  institution_id: string | null
  status: string
  is_partially_verified?: boolean
  available_questions: number
  total_playable_questions?: number
  using_unverified_questions?: boolean
  verified_answers_count: number
  has_verified_keys: boolean
  default_correct_marks: number
  default_wrong_penalty: number
  instructions_text: string | null
}

export type ExamConfigSummary = {
  test_id: string
  title: string
  description: string | null
  question_paper_id: string | null
  institution_id: string | null
  total_questions: number
  unkeyed_questions_count: number
  duration_minutes: number
  duration_seconds: number | null
  max_marks: number
  correct_marks: number
  wrong_penalty: number
  unanswered_marks: number
  sections: string[]
  section_marking: Record<string, { correct_marks: number; wrong_penalty: number; unanswered_marks?: number }>
  randomize_questions: boolean
  allow_unkeyed_questions: boolean
  instructions_text: string | null
  available_from: string | null
  available_until: string | null
  is_available_now: boolean
  integrity_policy: IntegrityPolicy
  active_attempt_id: string | null
  created_at?: string
}

export type ExamQuestionState = {
  question_id: string
  position: number
  source_question_number: number | null
  section_name: string | null
  question_hi: string | null
  question_en: string | null
  language: string
  passage_text: string | null
  source_images: Array<{ asset_id: string; url: string }>
  options: Array<{
    option_number: number
    option_label: string
    text_hi: string | null
    text_en: string | null
    raw_text: string | null
  }>
  selected_option_number: number | null
  is_marked_for_review: boolean
  is_visited: boolean
  palette_state: 'not_visited' | 'visited_unanswered' | 'answered' | 'marked' | 'answered_marked'
  time_spent_ms: number
}

export type ActiveExamAttempt = {
  attempt_id: string
  test_id: string
  paper_id: string | null
  exam_title: string
  mode: string
  status: 'in_progress' | 'submitted' | 'expired' | 'abandoned'
  submission_reason: string | null
  server_now: string
  started_at: string | null
  deadline_at: string | null
  duration_seconds: number | null
  remaining_seconds: number
  correct_marks: number
  wrong_penalty: number
  unanswered_marks: number
  instructions_text: string | null
  integrity_policy: IntegrityPolicy
  integrity_status: {
    total_violations: number
    max_total_violations: number
    remaining_allowance: number
    warning_level: 'none' | 'warning' | 'final_warning' | 'auto_submitted'
    counts: Record<string, number>
  }
  summary: {
    total_questions: number
    answered_count: number
    unanswered_count: number
    marked_for_review_count: number
    visited_count: number
  }
  questions: ExamQuestionState[]
}

export type IntegrityEventResponse = {
  recorded: boolean
  event_id: string
  event_type: string
  total_violations: number
  max_total_violations: number
  remaining_allowance: number
  warning_level: 'none' | 'warning' | 'final_warning' | 'auto_submitted'
  counts: Record<string, number>
  auto_submitted: boolean
  attempt_status: string
  submission_reason: string | null
  message: string
}

export type TopicBreakdownRow = {
  subject: string
  topic: string
  subtopic: string | null
  total_questions: number
  scored_questions: number
  attempted: number
  scored_attempted: number
  correct: number
  incorrect: number
  unanswered: number
  unscored: number
  verified_topic_count: number
  auto_classified_count: number
  accuracy_pct: number | null
  accuracy_label?: string
  marks_earned: number
  max_possible_marks: number
  time_spent_ms: number
  avg_time_ms: number
  time_share_pct: number
}

export type ExamQuestionReviewItem = {
  question_id: string
  position: number
  source_question_number: number | null
  section_name: string | null
  question_hi: string | null
  question_en: string | null
  passage_text: string | null
  source_images: Array<{ asset_id: string; url: string }>
  options: Array<{
    option_number: number
    option_label: string
    text_hi: string | null
    text_en: string | null
    raw_text: string | null
  }>
  selected_option_number: number | null
  has_verified_key: boolean
  answer_status: string
  correct_option_number: number | null
  eval_status: 'correct' | 'incorrect' | 'unanswered' | 'unscored'
  is_correct: boolean | null
  awarded_marks: number
  time_spent_ms: number
  explanation_hi: string | null
  explanation_en: string | null
  topic_metadata?: QuestionTopicMetadata | null
}

export type ExamPerformanceReport = {
  attempt_id: string
  test_id: string
  paper_id: string | null
  exam_title: string
  mode: string
  status: string
  started_at: string | null
  submitted_at: string | null
  overall: {
    max_possible_score: number
    awarded_score: number
    percentage: number | null
    correct_count: number
    incorrect_count: number
    unanswered_count: number
    unscored_count: number
    accuracy_pct: number | null
    accuracy_denominator: number
    accuracy_definition: string
    attempt_duration_seconds: number
    submission_reason: string
    evaluated_at: string
    marking_snapshot: Record<string, unknown>
  }
  topic_breakdown: TopicBreakdownRow[]
  strengths: Array<{ topic: string; subject: string; scored_attempted: number; correct: number; accuracy_pct: number }>
  weaknesses: Array<{
    topic: string
    subject: string
    scored_attempted: number
    correct: number
    incorrect: number
    unanswered: number
    accuracy_pct: number | null
    avg_time_ms: number
    reasons: string[]
  }>
  insufficient_sample_topics: Array<{ topic: string; subject: string; scored_attempted: number; reason: string }>
  topic_coverage: {
    total_questions: number
    classified_questions: number
    verified_topic_questions: number
    auto_reliable_questions: number
    reliable_questions_count: number
    unverified_topic_count: number
    unclassified_count: number
    min_sample_threshold: number
    topic_snapshot_policy?: string
    limitation_note: string | null
  }
  time_management: {
    total_tracked_time_ms: number
    average_time_per_attempted_ms: number
    fastest_questions: Array<{ question_id: string; position: number; source_question_number: number | null; topic: string | null; question_preview: string; time_spent_ms: number }>
    slowest_questions: Array<{ question_id: string; position: number; source_question_number: number | null; topic: string | null; question_preview: string; time_spent_ms: number; complexity: string }>
    wasted_time_incorrect_questions: Array<{ question_id: string; position: number; source_question_number: number | null; topic: string | null; question_preview: string; time_spent_ms: number }>
    topic_time_distribution: Array<{ topic: string; subject: string; time_spent_ms: number; avg_time_ms: number; time_share_pct: number }>
  }
  recommendations: Array<{
    type: string
    topic: string | null
    subject: string | null
    title: string
    reason: string
    action_label: string
    paper_id: string | null
    recommended_question_count: number | null
  }>
  integrity: {
    total_events: number
    event_counts: Record<string, number>
    policy_applied: Record<string, unknown>
    audit_log?: Array<{ id: string; event_type: string; occurred_at: string | null; metadata: Record<string, unknown> }>
  }
  question_review: ExamQuestionReviewItem[]
}

export type ExamAttemptListItem = {
  attempt_id: string
  test_id: string
  paper_id: string | null
  exam_title: string
  status: string
  submission_reason: string | null
  total_questions: number
  score: number | null
  max_possible_score: number | null
  percentage: number | null
  accuracy_pct: number | null
  correct_count: number | null
  wrong_count: number | null
  skipped_count: number | null
  unscored_count: number
  attempt_duration_seconds: number | null
  started_at: string | null
  submitted_at: string | null
}

export type StudentProgressDashboard = {
  exam_summary: {
    total_completed_exams: number
    average_percentage: number | null
    best_percentage: number | null
    average_accuracy_pct: number | null
    recent_exams: Array<{
      attempt_id: string
      test_id: string
      paper_id: string | null
      title: string
      status: string
      submission_reason: string | null
      score: number
      max_possible_score: number | null
      percentage: number | null
      accuracy_pct: number | null
      correct_count: number
      wrong_count: number
      skipped_count: number
      avg_time_per_question_ms: number
      submitted_at: string | null
    }>
  }
  practice_summary: {
    total_completed_practice_sessions: number
    recent_practice_sessions: Array<{
      attempt_id: string
      paper_id: string | null
      title: string
      score: number
      correct_count: number
      wrong_count: number
      submitted_at: string | null
    }>
  }
  compatible_trend_groups: Array<{
    paper_id: string | null
    paper_title: string
    attempt_count: number
    is_trend_comparable: boolean
    latest_accuracy_delta: number | null
    latest_time_delta_ms: number | null
    accuracy_series: Array<{
      attempt_id: string
      submitted_at: string | null
      percentage: number | null
      accuracy_pct: number | null
      avg_time_ms: number
    }>
  }>
  cross_paper_comparison_note: string | null
  topic_strengths: Array<{ topic_id: string; subject: string; topic: string; sample_count: number; correct_count: number; accuracy_pct: number | null }>
  topic_weaknesses: Array<{ topic_id: string; subject: string; topic: string; sample_count: number; correct_count: number; accuracy_pct: number | null }>
  repeatedly_incorrect_questions: Array<{ question_id: string; paper_id: string | null; question_preview: string; topic: string | null; wrong_count: number }>
  recommendations: Array<{ type: string; topic: string | null; title: string; reason: string }>
}

export async function listAvailableExams(): Promise<{
  papers: AvailablePaperForExam[]
  configured_exams: ExamConfigSummary[]
}> {
  return apiJson('/api/v1/exams/available', {}, 'Unable to load Exam Mode papers and tests.')
}

export async function createExamConfig(payload: {
  question_paper_id: string
  title: string
  description?: string | null
  duration_minutes: number
  question_count?: number | null
  correct_marks: number
  wrong_penalty: number
  unanswered_marks?: number
  randomize_questions?: boolean
  allow_unkeyed_questions?: boolean
  instructions_text?: string | null
  integrity_policy?: Partial<IntegrityPolicy>
  include_unverified?: boolean
}): Promise<ExamConfigSummary> {
  return apiJson<ExamConfigSummary>(
    '/api/v1/exams/configs',
    { method: 'POST', body: JSON.stringify(payload) },
    'Unable to configure exam.',
  )
}

export async function getExamConfig(testId: string): Promise<ExamConfigSummary> {
  return apiJson<ExamConfigSummary>(`/api/v1/exams/configs/${testId}`, {}, 'Unable to load exam details.')
}

export async function startExamAttempt(testId: string): Promise<ActiveExamAttempt> {
  return apiJson<ActiveExamAttempt>(
    `/api/v1/exams/configs/${testId}/start`,
    { method: 'POST' },
    'Unable to start examination.',
  )
}

export async function getExamAttempt(attemptId: string): Promise<ActiveExamAttempt> {
  return apiJson<ActiveExamAttempt>(`/api/v1/exams/attempts/${attemptId}`, {}, 'Unable to load examination session.')
}

export async function saveExamAnswer(
  attemptId: string,
  questionId: string,
  payload: {
    selected_option_number?: number | null
    is_marked_for_review?: boolean
    is_visited?: boolean
    time_spent_delta_ms?: number
    time_spent_ms?: number
  },
): Promise<{
  attempt_id: string
  question_id: string
  selected_option_number: number | null
  is_marked_for_review: boolean
  is_visited: boolean
  time_spent_ms: number
  remaining_seconds: number
  saved: boolean
}> {
  return apiJson(
    `/api/v1/exams/attempts/${attemptId}/answers/${questionId}`,
    { method: 'PUT', body: JSON.stringify(payload) },
    'Unable to save exam response.',
  )
}

export async function recordExamIntegrityEvent(
  attemptId: string,
  eventType: string,
  metadata?: Record<string, unknown>,
): Promise<IntegrityEventResponse> {
  return apiJson<IntegrityEventResponse>(
    `/api/v1/exams/attempts/${attemptId}/events`,
    { method: 'POST', body: JSON.stringify({ event_type: eventType, metadata: metadata ?? {} }) },
    'Unable to record exam integrity event.',
  )
}

export async function submitExamAttempt(
  attemptId: string,
  pendingAnswers?: Array<{
    question_id: string
    selected_option_number: number | null
    is_marked_for_review?: boolean
    is_visited?: boolean
    time_spent_ms?: number
  }>,
): Promise<ExamPerformanceReport> {
  return apiJson<ExamPerformanceReport>(
    `/api/v1/exams/attempts/${attemptId}/submit`,
    { method: 'POST', body: JSON.stringify({ pending_answers: pendingAnswers ?? null }) },
    'Unable to submit examination.',
  )
}

export async function getExamReport(attemptId: string): Promise<ExamPerformanceReport> {
  return apiJson<ExamPerformanceReport>(
    `/api/v1/exams/attempts/${attemptId}/report`,
    {},
    'Unable to load performance report.',
  )
}

export async function listExamAttempts(): Promise<{ items: ExamAttemptListItem[] }> {
  return apiJson('/api/v1/exams/attempts?limit=30', {}, 'Unable to load exam attempt history.')
}

export async function getStudentProgressDashboard(): Promise<StudentProgressDashboard> {
  return apiJson<StudentProgressDashboard>(
    '/api/v1/exams/dashboard/progress',
    {},
    'Unable to load student analytics dashboard.',
  )
}
