import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router'
import { JarvisMark, Wordmark } from '@/components/ui/Logo'

/**
 * The frame around the sign-in and sign-up pages. It stays on screen while people switch
 * between the two, so the Jarvis mark animates only once and the brand panel doesn't flash.
 * Wide screens: brand panel on the left, page on the right. Phones: small mark above the page.
 */
export function AuthShell() {
  const { pathname } = useLocation()
  const mainRef = useRef<HTMLElement>(null)
  const previousPath = useRef(pathname)

  // After switching pages inside the app, move focus to the new page's heading so
  // keyboard and screen-reader users land at the start of the new page.
  // Comparing with the previous address (instead of a "first run" flag) keeps the first
  // page load untouched, even when React runs effects twice in development.
  useEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    mainRef.current?.querySelector<HTMLElement>('h1')?.focus()
  }, [pathname])

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* Brand side — wide screens only */}
      <aside className="relative hidden overflow-hidden border-r border-line bg-panel lg:flex lg:flex-col lg:justify-between lg:p-12">
        <Wordmark className="text-xl text-ink/90" />
        <div className="flex flex-col items-start gap-10">
          <JarvisMark size={220} animated />
          <div className="max-w-[26rem]">
            <p className="font-display text-[34px] leading-[1.15] font-medium text-ink">
              Ask, look it up, build it.
            </p>
            <p className="mt-4 text-[16px] leading-relaxed text-muted">
              Jarvis answers your questions, searches the web for sources and helps you plan projects.
            </p>
          </div>
        </div>
        <span aria-hidden="true" />
      </aside>

      {/* Page side. Anchored near the top (not centred) so the form doesn't jump when messages appear. */}
      <main
        ref={mainRef}
        className="flex flex-col px-5 pt-10 pb-12 sm:px-10 sm:pt-[clamp(3rem,14vh,8rem)] lg:pt-[clamp(3rem,18vh,11rem)]"
      >
        <div className="mx-auto w-full max-w-[24rem]">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <JarvisMark size={40} animated />
            <Wordmark className="text-2xl" />
          </div>
          <Outlet />
        </div>
      </main>
    </div>
  )
}
