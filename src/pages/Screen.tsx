import { QRCodeSVG } from 'qrcode.react'
import { useRunFeed, type RunRow } from '../lib/runs'
import { STAGES } from '../lib/sim'

const hit = (r: RunRow) => r.outcome === 'offer' || r.outcome === 'moved_on' || r.stage_reached > 0

function statusLine(r: RunRow) {
  switch (r.outcome) {
    case 'offer': return 'Got the offer 🎉'
    case 'moved_on': return `Moved on Day ${r.end_day} · ${45 - r.end_day} days back`
    case 'rejected': return `Rejected after ${STAGES[Math.min(r.stage_reached + 1, 5)].label.toLowerCase()}`
    case 'ghosted': return r.stage_reached > 0 ? `Replied Day ${r.reply_day} · then nothing` : 'Delivered · no reply'
  }
}

export default function Screen() {
  const url = window.location.origin
  const { rows, error, offline } = useRunFeed(20)
  const ghosted = rows.filter((r) => r.outcome === 'ghosted').length
  const ghostedPct = rows.length ? Math.round((ghosted / rows.length) * 100) : 0

  return (
    <main className="grid min-h-screen grid-cols-[minmax(360px,38%)_1fr] bg-paper text-ink">
      <section className="flex flex-col justify-between border-r border-line p-14">
        <div>
          <h1 className="font-display text-[96px] leading-[0.9] tracking-[-0.04em]">Did they<br />ever reply?</h1>
          <p className="mt-4 font-mono text-sm text-muted">a.k.a. left on read · 읽씹</p>
        </div>
        <div>
          <div className="inline-block rounded-[4px] border border-ink bg-white p-5">
            <QRCodeSVG value={url} size={300} fgColor="#111111" bgColor="#FFFFFF" />
          </div>
          <p className="mt-4 font-mono text-base">Scan. Apply with the room. 30 seconds.</p>
          <p className="mt-1 font-mono text-sm text-muted">{url.replace(/^https?:\/\//, '')}</p>
        </div>
      </section>
      <section className="flex flex-col p-14">
        <header className="flex items-baseline justify-between border-b border-ink pb-4 font-mono text-sm">
          <span>INBOX · LIVE</span>
          <span className="text-muted">{rows.length} latest runs · {ghostedPct}% never heard back</span>
        </header>
        {offline && <p className="py-4 font-mono text-sm text-muted">Live feed warming up.</p>}
        {error && <p className="py-4 font-mono text-sm text-accent">{error}</p>}
        {!offline && !error && rows.length === 0 && <p className="py-4 font-mono text-sm text-muted">No runs yet. Scan to be first.</p>}
        <ul className="flex-1">
          {rows.map((r) => (
            <li key={r.id} className="grid grid-cols-[12px_1fr_auto] items-center gap-4 border-b border-line py-3">
              <span className={`h-2 w-2 rounded-full ${hit(r) ? 'bg-accent' : 'bg-transparent'}`} />
              <div className="min-w-0">
                <div className={`truncate text-lg ${hit(r) ? 'font-semibold' : ''}`}>{r.nickname} → {r.company}</div>
                <div className="truncate font-mono text-xs text-muted">{statusLine(r)}{r.with_app ? ' · with the app' : ''}</div>
              </div>
              <span className="font-mono text-sm text-muted">Day {r.end_day}</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}
