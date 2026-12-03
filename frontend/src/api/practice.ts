import { apiJson } from './client.ts'

export type PracticeEligibility = {
  paper_id: string
  title: string
  paper_status: string
  is_eligible: boolean
  total_paper_questions: number
  total_playable_questions?: number
  available_questions: number
  using_unverified_questions?: boolean
  verified_answers_count: number
  has_attempt_history: boolean
  unattempted_count: number
  incorrect_count: number
}

export type PracticeOption = {
  option_number: number
  option_label: string
  text_hi: string | null
  text_en: string | null
  raw_text: string | null
}

export type PracticeQuestionItem = {
  question_id: string
  position: number
  source_question_number: number | null
  source_question_label: string | null
  section_name: string | null
  subject_name: string | null
  question_hi: string | null
  question_en: string | null
  language: string
  passage_text: string | null
  source_images: Array<{ asset_id: string; url: string }>
  options: PracticeOption[]
  selected_option_number: number | null
  has_verified_key: boolean
  answer_status: string
  correct_option_number: number | null
  is_correct: boolean | null
  awarded_marks: number | null
  explanation_hi: string | null
  explanation_en: string | null
}

export type PracticeSessionDetail = {
  session_id: string
  paper_id: string | null
  paper_title: string
  mode: string
  status: 'in_progress' | 'submitted' | 'expired' | 'abandoned'
  selection_mode: 'original' | 'random' | 'unattempted' | 'incorrect'
  requested_count: number
  selected_count: number
  total_paper_questions: number
  selected_question_ids: string[]
  answered_count: number
  unscored_count: number
  correct_count: number | null
  wrong_count: number | null
  skipped_count: number | null
  score: number | null
  correct_marks: number
  wrong_penalty: number
  started_at: string
  submitted_at: string | null
  questions: PracticeQuestionItem[]
}

export type PracticeSessionListItem = {
  session_id: string
  paper_id: string | null
  paper_title: string
  selection_mode: string
  selected_count: number
  total_paper_questions: number
  status: string
  correct_count: number | null
  wrong_count: number | null
  skipped_count: number | null
  score: number | null
  started_at: string
  submitted_at: string | null
}

export type PracticeSessionsResponse = {
  items: PracticeSessionListItem[]
  summary: {
    total_sessions: number
    total_correct: number
    total_wrong: number
    overall_accuracy_pct: number | null
  }
}

export type SavePracticeAnswerResponse = {
  session_id: string
  question_id: string
  selected_option_number: number | null
  has_verified_key: boolean
  answer_status: string
  is_correct: boolean | null
  correct_option_number: number | null
  awarded_marks: number
  explanation_hi: string | null
  explanation_en: string | null
}

export async function getPracticeEligibility(
  paperId: string,
  includeUnverified = false,
): Promise<PracticeEligibility> {
  const suffix = includeUnverified ? '?include_unverified=true' : ''
  return apiJson<PracticeEligibility>(
    `/api/v1/practice/papers/${paperId}/eligibility${suffix}`,
    {},
    'Unable to load practice options.',
  )
}

export async function startPracticeSession(
  paperId: string,
  payload: {
    question_count?: number | null
    selection_mode: 'original' | 'random' | 'unattempted' | 'incorrect'
    include_unverified?: boolean
  },
): Promise<PracticeSessionDetail> {
  return apiJson<PracticeSessionDetail>(
    `/api/v1/practice/papers/${paperId}/sessions`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'Unable to start practice session.',
  )
}

export async function listPracticeSessions(): Promise<PracticeSessionsResponse> {
  return apiJson<PracticeSessionsResponse>(
    '/api/v1/practice/sessions?limit=50',
    {},
    'Unable to load practice sessions.',
  )
}

export async function getPracticeSession(sessionId: string): Promise<PracticeSessionDetail> {
  return apiJson<PracticeSessionDetail>(
    `/api/v1/practice/sessions/${sessionId}`,
    {},
    'Unable to load practice session.',
  )
}

export async function savePracticeAnswer(
  sessionId: string,
  questionId: string,
  payload: { selected_option_number: number | null; time_spent_ms?: number },
): Promise<SavePracticeAnswerResponse> {
  return apiJson<SavePracticeAnswerResponse>(
    `/api/v1/practice/sessions/${sessionId}/answers/${questionId}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    'Unable to save answer.',
  )
}

export async function submitPracticeSession(sessionId: string): Promise<PracticeSessionDetail> {
  return apiJson<PracticeSessionDetail>(
    `/api/v1/practice/sessions/${sessionId}/submit`,
    { method: 'POST' },
    'Unable to submit practice session.',
  )
}
