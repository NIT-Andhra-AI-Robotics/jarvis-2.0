import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { PasswordField } from '@/components/ui/PasswordField'
import { TextField } from '@/components/ui/TextField'
import { env } from '@/lib/env'
import { toFriendlyError } from '@/lib/errors'
import { signup, UnexpectedAuthResponseError } from '../api'
import { pathAfterSignIn } from '../redirect'
import { useAuth } from '../session'
import { PASSWORD_MIN, validateEmail, validateName, validateNewPassword } from '../validation'

const FIELDS = ['name', 'email', 'password'] as const
type Field = (typeof FIELDS)[number]
type Values = Record<Field, string>
type Errors = Partial<Record<Field, string>>

function check(values: Values): Errors {
  return {
    name: validateName(values.name),
    email: validateEmail(values.email, { checkDomain: true }),
    password: validateNewPassword(values.password),
  }
}

const emailHint = env.allowedEmailDomains.length
  ? `Use your college email (${env.allowedEmailDomains.map((d) => `@${d}`).join(' or ')}).`
  : undefined

export function SignupForm() {
  const navigate = useNavigate()
  const location = useLocation()
  const signedIn = useAuth((s) => s.signedIn)
  const [values, setValues] = useState<Values>({ name: '', email: '', password: '' })
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  function focusField(field: Field) {
    const refs = { name: nameRef, email: emailRef, password: passwordRef }
    refs[field].current?.focus()
  }

  const update = (field: Field) => (event: ChangeEvent<HTMLInputElement>) => {
    const next = { ...values, [field]: event.target.value }
    setValues(next)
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
      const user = await signup({
        name: values.name.trim(),
        email: values.email.trim().toLowerCase(),
        password: values.password,
      })
      signedIn(user)
      await navigate(pathAfterSignIn(location.state), { replace: true })
    } catch (error) {
      if (error instanceof UnexpectedAuthResponseError) {
        setFormError(error.message)
        return
      }
      const friendly = toFriendlyError(error, {
        409: 'An account with this email already exists. Sign in instead.',
      })
      setErrors({
        name: friendly.fields.name,
        email: friendly.fields.email,
        password: friendly.fields.password,
      })
      setFormError(friendly.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="flex flex-col gap-5">
      {formError && <Alert>{formError}</Alert>}

      <TextField
        ref={nameRef}
        label="Name"
        autoComplete="name"
        value={values.name}
        onChange={update('name')}
        error={errors.name}
      />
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
        hint={emailHint}
      />
      <PasswordField
        ref={passwordRef}
        label="Password"
        autoComplete="new-password"
        value={values.password}
        onChange={update('password')}
        error={errors.password}
        hint={`At least ${PASSWORD_MIN} characters.`}
      />

      <Button type="submit" loading={submitting} className="mt-2">
        {submitting ? 'Creating account…' : 'Create account'}
      </Button>
    </form>
  )
}
