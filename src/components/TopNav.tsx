import { Link, useLocation } from 'react-router-dom'

const TABS = [
  { to: '/', label: 'Intro' },
  { to: '/play', label: 'Try it' },
  { to: '/track', label: 'Track my job' },
  { to: '/room', label: 'Live room' },
]

export default function TopNav() {
  const { pathname } = useLocation()
  return (
    <nav className="sticky top-0 z-20 border-b border-line bg-paper/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-3 overflow-x-auto whitespace-nowrap px-3 py-3 sm:gap-4 sm:px-4">
        <Link to="/" className="shrink-0 font-display text-sm font-semibold tracking-[-0.02em]"><span className="sm:hidden">Left on Read</span><span className="hidden sm:inline">Your Recruiter Left You on Read</span></Link>
        <div className="ml-auto flex shrink-0 gap-3 font-mono text-[11px] sm:gap-4 sm:text-xs">
          {TABS.map((t) => (
            <Link
              key={t.to}
              to={t.to}
              className={`border-b-2 pb-0.5 ${pathname === t.to ? 'border-accent text-ink' : 'border-transparent text-muted'}`}
            >
              {t.label}
            </Link>
          ))}
        </div>
      </div>
    </nav>
  )
}
