import type { ReactNode } from 'react'

interface AuthLayoutProps {
  title: string
  subtitle?: string
  children: ReactNode
  footer: ReactNode
  /** Optional section below the footer (e.g. guest access on the login page). */
  after?: ReactNode
}

/** Content of one sign-in or sign-up page: heading, form and footer link. The frame is AuthShell. */
export function AuthLayout({ title, subtitle, children, footer, after }: AuthLayoutProps) {
  return (
    <>
      {/* React places this in the document <head>, so each page has its own browser-tab title. */}
      <title>{`${title} – Jarvis`}</title>
      <h1 tabIndex={-1} className="font-display text-[28px] leading-tight font-semibold text-ink outline-none">
        {title}
      </h1>
      {subtitle && <p className="mt-2 text-muted">{subtitle}</p>}

      <div className="mt-8">{children}</div>

      <p className="mt-8 text-[14px] text-muted">{footer}</p>
      {after}
    </>
  )
}
