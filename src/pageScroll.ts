import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

export function usePageScroll(ready: boolean) {
  const { pathname, key } = useLocation()
  const navigation = useNavigationType()
  const boardPosition = useRef(0)
  const currentPage = useRef('')
  const lastPath = useRef('')
  const page = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const previous = history.scrollRestoration
    history.scrollRestoration = 'manual'
    return () => { history.scrollRestoration = previous }
  }, [])

  useLayoutEffect(() => {
    const previousPath = lastPath.current
    lastPath.current = pathname
    if (!ready || (currentPage.current === pathname && previousPath === pathname)) return
    currentPage.current = pathname
    const restoreBoard = pathname === '/' && (navigation === 'POP' || previousPath.startsWith('/goals/'))
    const top = restoreBoard ? boardPosition.current : 0
    window.scrollTo({ top, left: 0, behavior: 'instant' })
    for (const container of page.current?.querySelectorAll<HTMLElement>('[data-page-scroll]') ?? []) {
      container.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    }
  }, [pathname, key, navigation, ready])

  useLayoutEffect(() => {
    if (!ready || pathname !== '/') return
    const remember = () => { boardPosition.current = window.scrollY }
    window.addEventListener('scroll', remember, { passive: true })
    // Capture the current offset even when a link is activated before its scroll event fires.
    document.addEventListener('click', remember, true)
    return () => {
      window.removeEventListener('scroll', remember)
      document.removeEventListener('click', remember, true)
    }
  }, [pathname, ready])

  return page
}
