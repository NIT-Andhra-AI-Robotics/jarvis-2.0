import { Link } from 'react-router'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { GoogleButton } from '@/features/auth/components/GoogleButton'
import { LoginForm } from '@/features/auth/components/LoginForm'

export function LoginPage() {
  return (
    <AuthLayout
      title="Sign in"
      subtitle="Welcome back. Pick up where you left off."
      footer={
        <>
          New to Jarvis?{' '}
          <Link to="/signup" className="font-medium text-arc hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <LoginForm />
      <GoogleButton />
    </AuthLayout>
  )
}
