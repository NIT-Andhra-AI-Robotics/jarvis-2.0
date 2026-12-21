import { createBrowserRouter, Navigate } from 'react-router'
import { AuthShell } from '@/features/auth/components/AuthShell'
import { RequireAccess } from '@/features/auth/components/RequireAccess'
import { LoginPage } from '@/pages/LoginPage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { SignupPage } from '@/pages/SignupPage'
import { ChatPage, DocumentsPage, PageLoading } from './lazyPages'
import { RouteError } from './RouteError'

// Every page address in the app. Sign-in pages load straight away; the chat and documents pages
// download when first opened (lazyPages.tsx).
export const router = createBrowserRouter([
  {
    // If any page fails while drawing, show a friendly error page instead of a blank or technical one.
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <Navigate to="/login" replace /> },
      {
        // Login and signup share one frame, which stays on screen when switching between them.
        element: <AuthShell />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/signup', element: <SignupPage /> },
        ],
      },
      // The chat needs a signed-in person or a guest ("Continue without signing in").
      {
        path: '/chat',
        element: (
          <RequireAccess>
            <ChatPage />
          </RequireAccess>
        ),
      },
      { path: '/documents', element: <DocumentsPage /> },
      // Development only: design preview of the tool-call indicator with labelled sample data.
      // import.meta.env.DEV is false in production builds, so this route and its files are left out of them.
      ...(import.meta.env.DEV
        ? [
            {
              path: '/dev/tool-indicator',
              hydrateFallbackElement: <PageLoading />,
              lazy: async () => ({ Component: (await import('@/dev/ToolIndicatorPreview')).ToolIndicatorPreview }),
            },
          ]
        : []),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
