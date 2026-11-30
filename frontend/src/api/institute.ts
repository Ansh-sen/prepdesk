import { apiJson } from './client.ts'

export type InstituteInfo = {
  id: string
  name: string
  slug: string
  role: string
}

export type InstituteExamItem = {
  id: string
  title: string
  description: string | null
  question_paper_id: string | null
  questions_count: number
  duration_seconds: number | null
  correct_marks: number
  wrong_penalty: number
  created_at?: string
}

export async function getInstituteContext(): Promise<{ institutions: InstituteInfo[] }> {
  return apiJson<{ institutions: InstituteInfo[] }>(
    '/api/v1/institute/context',
    {},
    'Unable to load institute workspace.',
  )
}

export async function listInstituteExams(institutionId?: string | null): Promise<{
  institution_id: string
  items: InstituteExamItem[]
}> {
  return apiJson(
    '/api/v1/institute/exams',
    { headers: institutionId ? { 'X-Institution-Id': institutionId } : {} },
    'Unable to load institute exams.',
  )
}

export async function createInstituteExam(
  payload: {
    question_paper_id: string
    title: string
    description?: string | null
    question_count?: number | null
    duration_minutes?: number | null
    correct_marks?: number
    wrong_penalty?: number
    unanswered_marks?: number
    randomize_questions?: boolean
    allow_unkeyed_questions?: boolean
  },
  institutionId?: string | null,
): Promise<InstituteExamItem> {
  return apiJson<InstituteExamItem>(
    '/api/v1/institute/exams',
    {
      method: 'POST',
      headers: institutionId ? { 'X-Institution-Id': institutionId } : {},
      body: JSON.stringify(payload),
    },
    'Unable to create institute exam.',
  )
}

export type InstituteExamResultItem = {
  attempt_id: string
  student_id: string
  student_name: string | null
  status: string
  submission_reason: string | null
  score: number | null
  correct_count: number
  wrong_count: number
  skipped_count: number
  submitted_at: string | null
}

export type InstituteExamResultsResponse = {
  test_id: string
  title: string
  institution_id: string
  attempts_count: number
  results: InstituteExamResultItem[]
}

export async function getInstituteExamResults(
  testId: string,
  institutionId?: string | null,
): Promise<InstituteExamResultsResponse> {
  return apiJson<InstituteExamResultsResponse>(
    `/api/v1/institute/exams/${testId}/results`,
    { headers: institutionId ? { 'X-Institution-Id': institutionId } : {} },
    'Unable to load institute exam results.',
  )
}
