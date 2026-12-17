import { QueryClient } from '@tanstack/react-query'

/** Shared TanStack Query cache for server data (documents, folders, processing status). */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Retry a failed load once, not three times, so "server is down" shows up quickly.
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
})
