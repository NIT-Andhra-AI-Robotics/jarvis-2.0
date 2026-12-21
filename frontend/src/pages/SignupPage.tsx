import { Link, Navigate, useLocation } from 'react-router'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { GoogleButton } from '@/features/auth/components/GoogleButton'
import { SignupForm } from '@/features/auth/components/SignupForm'
import { pathAfterSignIn } from '@/features/auth/redirect'
import { useAuth } from '@/features/auth/session'

export function SignupPage() {
  const status = useAuth((s) => s.status)
  const location = useLocation()

  // Already signed in: no need for a new account.
  if (status === 'signed-in') return <Navigate to={pathAfterSignIn(location.state)} replace />

  return (
    <AuthLayout
      title="Create your account"
      subtitle="It takes a few seconds."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" state={location.state as unknown} className="font-medium text-arc hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <SignupForm />
      <GoogleButton />
    </AuthLayout>
  )
}
