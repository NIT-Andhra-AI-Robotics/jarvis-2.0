// DEVELOPMENT ONLY — design preview data. Never used by the real chat, and not included in production builds
// (the /dev/tool-indicator route that imports this file exists only in development; see src/app/router.tsx).
//
// SAMPLE DATA, NOT REAL TOOL RUNS. Written in the shape proposed in docs/api-contract.md §4.1 and passed
// through the real parser (parseToolCalls), so the preview also shows how malformed entries are dropped.

import { parseToolCalls } from '@/features/chat/toolCalls'
import type { ChatMessage } from '@/features/chat/types'

export const PREVIEW_LABEL = 'Design preview — sample data, not real tool runs'

interface Sample {
  title: string
  note: string
  message: ChatMessage
}

function sample(title: string, note: string, answer: string, rawToolCalls: unknown[]): Sample {
  return {
    title,
    note,
    message: {
      id: `sample-${title}`,
      role: 'assistant',
      content: answer,
      createdAt: 0,
      toolCalls: parseToolCalls(rawToolCalls),
    },
  }
}

export const SAMPLES: Sample[] = [
  sample(
    'One completed tool',
    'A web search that returned results and sources.',
    '**Sample answer.** The example board has a dual-core processor, Wi-Fi and Bluetooth. (Sample text.)',
    [
      {
        id: 'sample_call_1',
        name: 'web_search',
        arguments: { query: 'example board specifications' },
        status: 'completed',
        summary: '3 results (sample)',
        sources: [
          { title: 'Example source one (sample)', url: 'https://example.com/source-one' },
          { title: 'Example source two (sample)', url: 'https://example.org/source-two' },
        ],
        duration_ms: 2310,
      },
    ],
  ),
  sample(
    'Several tools, one failed',
    'Three calls in order; the second failed and the answer used the others.',
    'Sample answer built from the document passages and the sum. (Sample text.)',
    [
      {
        id: 'sample_call_2',
        name: 'search_documents',
        arguments: { query: 'project timeline', top_k: 4 },
        status: 'completed',
        summary: '4 passages from 2 documents (sample)',
        duration_ms: 640,
      },
      {
        id: 'sample_call_3',
        name: 'web_search',
        arguments: { query: 'sample query' },
        status: 'failed',
        error: 'provider_unavailable (sample error)',
        duration_ms: 15020,
      },
      {
        id: 'sample_call_4',
        name: 'add',
        arguments: { a: 1234, b: 5678 },
        status: 'completed',
        summary: '= 6912 (sample)',
        duration_ms: 3,
      },
      // Malformed on purpose: no name and an unknown status. The parser drops both, so they are not shown.
      { id: 'sample_bad_1', arguments: {}, status: 'completed' },
      { id: 'sample_bad_2', name: 'web_search', status: 'maybe' },
    ],
  ),
  sample(
    'Running (streaming only)',
    'Today the backend sends tool calls only after the whole answer is ready, so "Running" can never appear in the real chat yet. This is how it would look once streaming exists (contract §4.3).',
    'Sample partial answer… (Sample text.)',
    [
      {
        id: 'sample_call_5',
        name: 'ask_documents',
        arguments: { question: 'What is the sample deadline?' },
        status: 'running',
      },
    ],
  ),
  sample(
    'Unknown tool, unsafe link',
    'A tool the app has no friendly name for keeps its own name. A javascript: link is dropped; only the http(s) source stays.',
    'Sample answer. (Sample text.)',
    [
      {
        name: 'future_tool',
        arguments: '{"mode": "sample"}',
        status: 'completed',
        sources: [
          { title: 'Dropped (unsafe link)', url: 'javascript:alert(1)' },
          { url: 'https://example.net/kept' },
        ],
      },
    ],
  ),
]
