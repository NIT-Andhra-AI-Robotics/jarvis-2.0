import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { PasswordField } from '@/components/ui/PasswordField'
import { TextField } from '@/components/ui/TextField'
import { toFriendlyError } from '@/lib/errors'
import { login, UnexpectedAuthResponseError } from '../api'
import { pathAfterSignIn } from '../redirect'
import { useAuth } from '../session'
import { validateEmail, validateLoginPassword } from '../validation'

const FIELDS = ['email', 'password'] as const
type Field = (typeof FIELDS)[number]
type Values = Record<Field, string>
type Errors = Partial<Record<Field, string>>

function check(values: Values): Errors {
  return {
    email: validateEmail(values.email),
    password: validateLoginPassword(values.password),
  }
}

export function LoginForm() {
  const navigate = useNavigate()
  const location = useLocation()
  const signedIn = useAuth((s) => s.signedIn)
  const [values, setValues] = useState<Values>({ email: '', password: '' })
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  function focusField(field: Field) {
    const refs = { email: emailRef, password: passwordRef }
    refs[field].current?.focus()
  }

  const update = (field: Field) => (event: ChangeEvent<HTMLInputElement>) => {
    const next = { ...values, [field]: event.target.value }
    setValues(next)
    // Once a field shows an error, re-check it as the person types so the message clears.
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: check(next)[field] }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setFormError(undefined)

    const found = check(values)
    setErrors(found)
    const firstInvalid = FIELDS.find((f) => found[f])
    if (firstInvalid) {
      focusField(firstInvalid)
      return
    }

    setSubmitting(true)
    try {
      const user = await login({ email: values.email.trim().toLowerCase(), password: values.password })
      signedIn(user)
      await navigate(pathAfterSignIn(location.state), { replace: true })
    } catch (error) {
      if (error instanceof UnexpectedAuthResponseError) {
        setFormError(error.message)
        return
      }
      const friendly = toFriendlyError(error, { 401: 'Email or password is incorrect.' })
      setErrors({ email: friendly.fields.email, password: friendly.fields.password })
      setFormError(friendly.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="flex flex-col gap-5">
      {formError && <Alert>{formError}</Alert>}

      <TextField
        ref={emailRef}
        label="Email"
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        value={values.email}
        onChange={update('email')}
        error={errors.email}
      />
      <PasswordField
        ref={passwordRef}
        label="Password"
        autoComplete="current-password"
        value={values.password}
        onChange={update('password')}
        error={errors.password}
      />

      <Button type="submit" loading={submitting} className="mt-2">
        {submitting ? 'Signing in…' : 'Sign in'}
      </Button>
    </form>
  )
}
