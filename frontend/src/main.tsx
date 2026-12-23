import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router'
import { queryClient } from '@/app/queryClient'
import { router } from '@/app/router'
import { startSession } from '@/features/auth/session'
import '@/styles/index.css'

// Check who is signed in (once the backend supports it) and follow sign-in changes in other tabs.
startSession()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
