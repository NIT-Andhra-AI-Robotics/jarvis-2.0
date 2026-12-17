import { Link } from 'react-router'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { GoogleButton } from '@/features/auth/components/GoogleButton'
import { SignupForm } from '@/features/auth/components/SignupForm'

export function SignupPage() {
  return (
    <AuthLayout
      title="Create your account"
      subtitle="It takes a few seconds."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-arc hover:underline">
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
