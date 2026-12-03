import {
  ApiRequestError,
  apiFetch,
  apiJson,
  extractErrorMessage,
  getAccessToken,
  refreshAccessToken,
} from './client.ts'

export type ProcessingJob = {
  id: string
  paper_id: string
  status: 'queued' | 'processing' | 'needs_review' | 'review_required' | 'completed' | 'failed'
  current_stage: string | null
  total_pages: number | null
  processed_pages: number | null
  ocr_pages_count: number
  retry_count: number
  extractor_version: string | null
  error_code: string | null
  safe_error_message: string | null
  stage_details: Record<string, unknown>
  started_at: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
}

export type AnswerKeyEntryItem = {
  raw_line?: string
  question_number: number
  section_name?: string | null
  set_code?: string | null
  option_label: string
  option_index: number | null
  explanation?: string | null
  source_page: number
  source_kind: string
  confidence: number
  warnings?: string[]
}

export type PageDiagnosticItem = {
  page_number: number
  extraction_method: string
  ocr_used: boolean
  ocr_available: boolean
  detected_fonts?: string[]
  warnings?: string[]
  hindi_quality?: Record<string, unknown>
  raw_text_preview?: string
  ocr_text_preview?: string
}

export type DocumentSummary = {
  id: string
  title: string
  original_filename: string
  file_size_bytes: number | null
  mime_type: string | null
  page_count: number
  status: string
  exam_name: string | null
  exam_year: number | null
  instructions_text: string | null
  marking_scheme: { correct_marks?: number | null; wrong_penalty?: number | null } | null
  metadata: {
    detected_title?: string | null
    sections?: Array<{ name: string; subject_name?: string | null; start_page: number; end_page: number }>
    paper_codes?: string[]
    answer_key_pages?: number[]
    answer_key_entries?: AnswerKeyEntryItem[]
    page_diagnostics?: PageDiagnosticItem[]
    warnings?: string[]
    summary?: Record<string, number>
  }
  questions_count: number
  needs_review_count: number
  verified_answers_count: number
  uploaded_at: string
  review_completed_at: string | null
  latest_job: ProcessingJob | null
}

export type ProcessingStatusResponse = {
  document_id: string
  document_status: string
  page_count: number
  job: ProcessingJob | null
}

export type DocumentQuestionOption = {
  id: string
  option_number: number
  option_label: string | null
  text_hi: string | null
  text_en: string | null
  raw_text: string | null
}

export type ExtractedImageRef = {
  asset_id: string
  page: number | null
  bbox: number[] | null
  kind: string
  url: string
}

export type QuestionTopicMetadata = {
  subject?: string | null
  topic?: string | null
  subtopic?: string | null
  difficulty?: string | null
  confidence?: number
  method?: string
  classification_source?: string
  review_status?: 'verified' | 'needs_review' | 'rejected' | 'unclassified'
}

export type DocumentQuestion = {
  id: string
  paper_id: string
  order_index: number
  source_question_number: number | null
  source_question_label: string | null
  section_name: string | null
  subject_name: string | null
  page_start: number
  page_end: number | null
  question_hi: string | null
  question_en: string | null
  explanation_hi: string | null
  explanation_en: string | null
  language: 'hi' | 'en' | 'bilingual' | 'unknown'
  question_type: string
  verification_status: 'pending_review' | 'needs_review' | 'verified' | 'published' | 'failed'
  answer_status: 'unverified' | 'verified' | 'disputed' | 'no_key'
  verified_option_number: number | null
  candidate_option_number: number | null
  candidate_answer_label: string | null
  answer_source: string
  answer_source_page: number | null
  extraction_confidence: number | null
  option_confidence: number | null
  answer_key_confidence: number | null
  answer_match_confidence: number | null
  ocr_used: boolean
  warnings: string[]
  source_images: ExtractedImageRef[]
  passage_id: string | null
  passage_text: string | null
  difficulty?: string | null
  topic_metadata?: QuestionTopicMetadata | null
  raw_extracted: Record<string, unknown> | null
  options: DocumentQuestionOption[]
}

export type QuestionUpdatePayload = {
  source_question_number?: number | null
  section_name?: string | null
  question_hi?: string | null
  question_en?: string | null
  explanation_hi?: string | null
  explanation_en?: string | null
  passage_text?: string | null
  options?: Array<{
    option_number: number
    option_label?: string | null
    text_hi?: string | null
    text_en?: string | null
  }>
  answer_status?: 'unverified' | 'verified' | 'disputed' | 'no_key'
  verified_option_number?: number | null
  verification_status?: 'pending_review' | 'needs_review' | 'verified' | 'published' | 'failed'
}

export type BulkVerifyRequest = {
  action: 'verify_matched' | 'mark_no_key'
  question_ids?: string[]
  status_filter?: string[]
  min_confidence?: number | null
  only_with_matched_answer?: boolean
  only_no_warnings?: boolean
}

export type BulkVerifySkippedItem = {
  question_id: string
  order_index: number
  source_question_number: number | null
  reasons: string[]
}

export type BulkVerifyResponse = {
  document_id: string
  action: string
  requested_count: number
  verified_count: number
  skipped_count: number
  verified_ids: string[]
  skipped_items: BulkVerifySkippedItem[]
  needs_review_count: number
  verified_answers_count: number
  document_status: string
}

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

function sendUploadXhr(
  formData: FormData,
  token: string | null,
  onProgress?: (percent: number) => void,
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${apiBaseUrl}${apiPrefix}/upload`)
    xhr.timeout = 300000
    xhr.withCredentials = true
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    }
    if (institutionId) {
      xhr.setRequestHeader('X-Institution-Id', institutionId)
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)))
      }
    }
    xhr.onload = () => {
      resolve({ status: xhr.status, body: xhr.responseText })
    }
    xhr.ontimeout = () => {
      reject(new ApiRequestError('Upload timed out. Check your connection and try again.', 0))
    }
    xhr.onerror = () => {
      reject(new ApiRequestError('Network error while uploading PDF. Verify the server is reachable.', 0))
    }
    xhr.send(formData)
  })
}

function instHeaders(institutionId?: string | null): HeadersInit {
  return institutionId ? { 'X-Institution-Id': institutionId } : {}
}

export async function uploadDocument(
  file: File,
  metadata: { title?: string; examName?: string; examYear?: string; institutionId?: string | null },
  onProgress?: (percent: number) => void,
  apiPrefix = '/api/v1/documents',
): Promise<DocumentSummary> {
  const buildForm = () => {
    const fd = new FormData()
    fd.append('file', file)
    if (metadata.title?.trim()) fd.append('title', metadata.title.trim())
    if (metadata.examName?.trim()) fd.append('exam_name', metadata.examName.trim())
    if (metadata.examYear?.trim()) fd.append('exam_year', metadata.examYear.trim())
    if (metadata.institutionId) fd.append('institution_id', metadata.institutionId)
    return fd
  }

  let result = await sendUploadXhr(buildForm(), getAccessToken(), onProgress, apiPrefix, metadata.institutionId)
  if (result.status === 401) {
    const refreshed = await refreshAccessToken()
    if (refreshed) {
      result = await sendUploadXhr(buildForm(), refreshed, onProgress, apiPrefix, metadata.institutionId)
    }
  }

  if (result.status < 200 || result.status >= 300) {
    let message = 'PDF upload failed.'
    try {
      const parsed = JSON.parse(result.body) as { detail?: unknown }
      if (typeof parsed.detail === 'string') {
        message = parsed.detail
      } else if (Array.isArray(parsed.detail)) {
        message = parsed.detail
          .map((item) => (item && typeof item === 'object' && 'msg' in item ? String(item.msg) : ''))
          .filter(Boolean)
          .join(' ')
      }
    } catch {
      if (result.status === 413) message = 'PDF exceeds the maximum upload size limit.'
    }
    throw new ApiRequestError(message, result.status)
  }

  return JSON.parse(result.body) as DocumentSummary
}

export async function listDocuments(
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<{ total: number; items: DocumentSummary[]; institution_name?: string }> {
  return apiJson<{ total: number; items: DocumentSummary[]; institution_name?: string }>(
    `${apiPrefix}?limit=50`,
    { headers: instHeaders(institutionId) },
    'Unable to load documents.',
  )
}

export async function getDocument(
  documentId: string,
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<DocumentSummary> {
  return apiJson<DocumentSummary>(
    `${apiPrefix}/${documentId}`,
    { headers: instHeaders(institutionId) },
    'Unable to load document.',
  )
}

export async function getProcessingStatus(
  documentId: string,
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<ProcessingStatusResponse> {
  return apiJson<ProcessingStatusResponse>(
    `${apiPrefix}/${documentId}/processing-status`,
    { headers: instHeaders(institutionId) },
    'Unable to check processing status.',
  )
}

export async function listDocumentQuestions(
  documentId: string,
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<{
  document_id: string
  total: number
  items: DocumentQuestion[]
}> {
  return apiJson(
    `${apiPrefix}/${documentId}/questions?limit=500`,
    { headers: instHeaders(institutionId) },
    'Unable to load extracted questions.',
  )
}

export async function updateDocumentQuestion(
  documentId: string,
  questionId: string,
  payload: QuestionUpdatePayload,
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<DocumentQuestion> {
  return apiJson<DocumentQuestion>(
    `${apiPrefix}/${documentId}/questions/${questionId}`,
    {
      method: 'PATCH',
      headers: instHeaders(institutionId),
      body: JSON.stringify(payload),
    },
    'Unable to save question changes.',
  )
}

export async function updateDocumentAnswerKey(
  documentId: string,
  entries: Array<{
    question_id?: string
    question_number?: number
    option_index?: number | null
    answer_status?: 'verified' | 'no_key' | 'unverified'
  }>,
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<{ document_id: string; updated: number }> {
  return apiJson(
    `${apiPrefix}/${documentId}/answer-key`,
    {
      method: 'PATCH',
      headers: instHeaders(institutionId),
      body: JSON.stringify({ entries }),
    },
    'Unable to update answer key.',
  )
}

export async function bulkVerifyQuestions(
  documentId: string,
  payload: BulkVerifyRequest,
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<BulkVerifyResponse> {
  return apiJson<BulkVerifyResponse>(
    `${apiPrefix}/${documentId}/questions/bulk-verify`,
    {
      method: 'POST',
      headers: instHeaders(institutionId),
      body: JSON.stringify(payload),
    },
    'Unable to bulk verify questions.',
  )
}

export async function completeDocumentReview(
  documentId: string,
  payload: { accept_matched_candidates?: boolean; title?: string; exam_name?: string; exam_year?: number | null },
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<DocumentSummary> {
  return apiJson<DocumentSummary>(
    `${apiPrefix}/${documentId}/review/complete`,
    {
      method: 'POST',
      headers: instHeaders(institutionId),
      body: JSON.stringify(payload),
    },
    'Unable to finalize document review.',
  )
}

export async function retryDocumentProcessing(
  documentId: string,
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<DocumentSummary> {
  return apiJson<DocumentSummary>(
    `${apiPrefix}/${documentId}/retry-processing`,
    { method: 'POST', headers: instHeaders(institutionId) },
    'Unable to retry processing.',
  )
}

export async function deleteDocument(
  documentId: string,
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<void> {
  const response = await apiFetch(`${apiPrefix}/${documentId}`, {
    method: 'DELETE',
    headers: instHeaders(institutionId),
  })
  if (!response.ok) {
    const msg = await extractErrorMessage(response, 'Unable to delete document.')
    throw new ApiRequestError(msg, response.status)
  }
}

export async function fetchAssetObjectUrl(assetUrl: string): Promise<string> {
  const response = await apiFetch(assetUrl)
  if (!response.ok) {
    throw new ApiRequestError('Unable to load image asset.', response.status)
  }
  const blob = await response.blob()
  return URL.createObjectURL(blob)
}

export async function fetchPdfObjectUrl(
  documentId: string,
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<string> {
  const response = await apiFetch(`${apiPrefix}/${documentId}/file`, {
    headers: instHeaders(institutionId),
  })
  if (!response.ok) {
    const msg = await extractErrorMessage(response, 'Unable to load original PDF file.')
    throw new ApiRequestError(msg, response.status)
  }
  const blob = await response.blob()
  return URL.createObjectURL(blob)
}

export async function classifyPaperTopics(
  documentId: string,
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<{
  document_id: string
  processed_count: number
  verified_count: number
  needs_review_count: number
  unclassified_count: number
}> {
  return apiJson(
    `${apiPrefix}/${documentId}/classify-topics`,
    {
      method: 'POST',
      headers: instHeaders(institutionId),
    },
    'Unable to classify question topics.',
  )
}

export async function bulkVerifyPaperTopics(
  documentId: string,
  minConfidence = 0.72,
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<{
  document_id: string
  verified_now: number
  already_verified: number
  skipped: number
}> {
  return apiJson(
    `${apiPrefix}/${documentId}/classify-topics/bulk-verify`,
    {
      method: 'POST',
      headers: instHeaders(institutionId),
      body: JSON.stringify({ min_confidence: minConfidence }),
    },
    'Unable to verify suggested topics.',
  )
}

export async function updateQuestionTopic(
  documentId: string,
  questionId: string,
  payload: {
    subject?: string | null
    topic?: string | null
    subtopic?: string | null
    difficulty?: string | null
    review_status: 'verified' | 'needs_review' | 'rejected' | 'unclassified'
  },
  apiPrefix = '/api/v1/documents',
  institutionId?: string | null,
): Promise<DocumentQuestion> {
  return apiJson<DocumentQuestion>(
    `${apiPrefix}/${documentId}/questions/${questionId}/topic`,
    {
      method: 'PATCH',
      headers: instHeaders(institutionId),
      body: JSON.stringify(payload),
    },
    'Unable to update question topic.',
  )
}
