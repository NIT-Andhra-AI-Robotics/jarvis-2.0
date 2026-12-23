import { Link, Navigate, useLocation } from 'react-router'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { GoogleButton } from '@/features/auth/components/GoogleButton'
import { GuestAccess } from '@/features/auth/components/GuestAccess'
import { LoginForm } from '@/features/auth/components/LoginForm'
import { SessionNotice } from '@/features/auth/components/SessionNotice'
import { pathAfterSignIn } from '@/features/auth/redirect'
import { useAuth } from '@/features/auth/session'

export function LoginPage() {
  const status = useAuth((s) => s.status)
  const location = useLocation()

  // Already signed in (the backend confirmed the session): no need to sign in again.
  if (status === 'signed-in') return <Navigate to={pathAfterSignIn(location.state)} replace />

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Welcome back. Pick up where you left off."
      footer={
        <>
          New to Jarvis?{' '}
          <Link to="/signup" state={location.state as unknown} className="font-medium text-arc hover:underline">
            Create an account
          </Link>
        </>
      }
      after={<GuestAccess />}
    >
      <SessionNotice />
      <LoginForm />
      <GoogleButton />
    </AuthLayout>
  )
}
