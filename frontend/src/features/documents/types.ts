// Data shapes returned by the knowledge base API (mcp/rag/api.py). Change both together.

export type DocumentStatus = 'processing' | 'completed' | 'failed'

/** Processing steps the backend reports while a document is being indexed. */
export type ProcessingStage = 'queued' | 'extracting' | 'chunking' | 'embedding' | 'indexing' | 'indexed' | 'failed'

export interface KbDocument {
  id: string
  name: string
  /** Lower-case extension with the dot, e.g. ".pdf". */
  ext: string
  /** Bytes. */
  size: number
  folder_id: string | null
  status: DocumentStatus
  stage: ProcessingStage
  /** 0–1 while processing. */
  progress: number
  error: string | null
  /** How the document is divided: pages (PDF/DOCX), slides (PPTX), sections (DOCX without page data) or lines (TXT). */
  unit: 'page' | 'slide' | 'section' | 'lines' | null
  segment_count: number
  chunk_count: number
  /** Unix seconds. */
  created_at: number
  updated_at: number
}

export interface KbFolder {
  id: string
  name: string
  parent_id: string | null
  created_at: number
}

export interface KnowledgeBase {
  folders: KbFolder[]
  documents: KbDocument[]
  stats: { total_documents: number; indexed_documents: number; total_chunks: number }
  config: {
    max_upload_mb: number
    /** Accepted extensions, e.g. [".docx", ".pdf", ".pptx", ".txt"]. */
    extensions: string[]
  }
}

/** One page, slide, section or block of lines from GET /api/documents/{id}/content. */
export interface DocumentSegment {
  idx: number
  unit: 'page' | 'slide' | 'section' | 'lines'
  number: number
  end_number: number | null
  label: string | null
  text: string
  /** Ready-made label such as "Page 3", "Slide 8" or "Lines 81–160". */
  location: string
}

export interface DocumentContent {
  document: KbDocument
  segments: DocumentSegment[]
}

export type UploadStatus = 'uploading' | 'processing' | 'completed' | 'failed' | 'cancelled'

/** One file in the upload queue, from picking it until it is indexed (or fails). */
export interface UploadItem {
  key: string
  name: string
  ext: string
  size: number
  status: UploadStatus
  /** 0–1 for the current step (sending the file, then processing it). */
  progress: number
  stage?: ProcessingStage
  error?: string
  /** Set once the server has accepted the file. */
  documentId?: string
  /** Time the server accepted the file; used to tell "not listed yet" from "removed". */
  acceptedAt?: number
}
