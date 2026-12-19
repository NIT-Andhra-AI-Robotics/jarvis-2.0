import { createBrowserRouter, Navigate } from 'react-router'
import { AuthShell } from '@/features/auth/components/AuthShell'
import { ChatPage } from '@/pages/ChatPage'
import { DocumentsPage } from '@/pages/DocumentsPage'
import { LoginPage } from '@/pages/LoginPage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { SignupPage } from '@/pages/SignupPage'

// Every page address in the app. Sign-in protection for /chat is added with the auth store in a later stage.
export const router = createBrowserRouter([
  { path: '/', element: <Navigate to="/login" replace /> },
  {
    // Login and signup share one frame, which stays on screen when switching between them.
    element: <AuthShell />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/signup', element: <SignupPage /> },
    ],
  },
  { path: '/chat', element: <ChatPage /> },
  { path: '/documents', element: <DocumentsPage /> },
  { path: '*', element: <NotFoundPage /> },
])
