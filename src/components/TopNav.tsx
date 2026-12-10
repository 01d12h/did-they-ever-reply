import { Link, useLocation } from 'react-router-dom'

export default function TopNav() {
  const { pathname } = useLocation()
  return (
    <nav className="sticky top-0 z-20 border-b border-line bg-paper/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-2">
        <Link to="/" className="font-display text-base font-semibold tracking-[-0.02em]">Left on Read</Link>
        {pathname !== '/track' && <Link to="/track" className="rounded-[4px] bg-accent px-3 py-1.5 text-sm font-semibold text-white">Start tracking →</Link>}
      </div>
    </nav>
  )
}

