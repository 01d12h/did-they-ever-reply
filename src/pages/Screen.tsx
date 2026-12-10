import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { useRunFeed, type RunRow } from '../lib/runs'
import { STAGES } from '../lib/sim'
import { ROOM_STAGES, fire, funnel, mmss, secondsLeft, useNow, useRoom, type Application, type RoomEvent } from '../lib/room'
import HostBar from '../components/HostBar'

const hit = (r: RunRow) => r.outcome === 'offer' || r.outcome === 'moved_on' || r.stage_reached > 0

function statusLine(r: RunRow) {
  switch (r.outcome) {
    case 'offer': return 'Got the offer 🎉'
    case 'moved_on': return `Moved on Day ${r.end_day} · ${45 - r.end_day} days back`
    case 'rejected': return `Rejected after ${STAGES[Math.min(r.stage_reached + 1, 5)].label.toLowerCase()}`
    case 'ghosted': return r.stage_reached > 0 ? `Replied Day ${r.reply_day} · then nothing` : 'Delivered · no reply'
  }
}

function Inbox() {
  const { rows, error, offline } = useRunFeed(20)
  const ghosted = rows.filter((r) => r.outcome === 'ghosted').length
  const ghostedPct = rows.length ? Math.round((ghosted / rows.length) * 100) : 0
  return (
    <>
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
    </>
  )
}

function nameTag(a: Application, stage: number) {
  const out = a.stage_reached < stage
  return (
    <span key={a.id} className={`font-mono text-xs ${a.outcome === 'offer' ? 'text-accent' : out ? 'text-muted line-through' : ''}`}>
      {a.nickname.replace('·bot', '')}
    </span>
  )
}

export default function Screen() {
  const origin = window.location.origin
  const [banner, setBanner] = useState<string | null>(null)
  const now = useNow()
  const room = useRoom('screen', (e: RoomEvent) => {
    if (e.type === 'offer') { setBanner(`${e.name.replace('·bot', '')} got the offer.`); fire(true) }
    else if (e.type === 'advance' && e.names.length) { setBanner(`${e.names.length} moved on to ${ROOM_STAGES[e.stage]}`); fire(false) }
    else if (e.type === 'new_round') setBanner(`New opening: ${e.title}`)
  })
  const { round, apps, error, here, userId, send } = room
  const live = round && round.status !== 'done'
  const recentDone = round && round.status === 'done' && now - new Date(round.created_at).getTime() < 30 * 60_000
  const showRoom = live || recentDone
  const url = live ? `${origin}/room` : origin
  const f = funnel(apps)
  const left = round ? secondsLeft(round.next_at, now) : null
  const humans = apps.filter((a) => !a.is_bot).length
  const rejected = apps.filter((a) => a.outcome === 'rejected').length
  const ghosted = apps.filter((a) => a.outcome === 'ghosted' || a.outcome === 'moved_on').length
  const winner = apps.find((a) => a.outcome === 'offer')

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
          <p className="mt-4 font-mono text-base">{live ? 'Scan. Apply to this job. Right now.' : 'Scan. Apply with the room. 30 seconds.'}</p>
          <p className="mt-1 font-mono text-sm text-muted">{url.replace(/^https?:\/\//, '')}</p>
          <p className="mt-6 flex items-center gap-2 font-mono text-sm">
            <span className="flex -space-x-1">{here.slice(0, 12).map((_, i) => <span key={i} className="h-2.5 w-2.5 rounded-full border border-paper bg-ink" />)}</span>
            {here.length} {here.length === 1 ? 'person' : 'people'} here now
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-6 p-14">
        {error && <p className="font-mono text-sm text-accent">{error}</p>}
        {showRoom && round ? (
          <div className="flex flex-1 flex-col">
            <header className="flex items-baseline justify-between border-b border-ink pb-4 font-mono text-sm">
              <span>LIVE ROUND · {round.company}</span>
              <span className="text-muted">
                {round.status === 'recruiting' ? 'recruiting' : round.status === 'done' ? 'closed' : ROOM_STAGES[round.stage]}
                {left !== null && round.status !== 'done' ? ` · next in ${mmss(left)}` : ''}
              </span>
            </header>
            <div className="mt-6 flex items-end justify-between gap-6">
              <h2 className="font-display text-[64px] leading-[0.95] tracking-[-0.03em]">{round.job_title}</h2>
              <span className="font-mono text-[56px] leading-none">Day {round.day}</span>
            </div>
            <p className="mt-2 font-mono text-sm text-muted">{apps.length} applied · {humans} in this room</p>

            {banner && <p key={banner} className="mt-6 border-l-2 border-accent pl-3 text-2xl font-semibold">{banner}</p>}

            <ul className="mt-8 space-y-4">
              {f.map((n, s) => {
                const names = apps.filter((a) => a.stage_reached === s)
                const lit = round.stage >= s
                return (
                  <li key={s} className={lit ? '' : 'opacity-30'}>
                    <div className="flex items-baseline justify-between font-mono text-sm">
                      <span>{ROOM_STAGES[s]}</span><span>{n}</span>
                    </div>
                    <div className="mt-1 h-3 bg-line">
                      <div className={`h-3 transition-all duration-700 ${s === 5 ? 'bg-accent' : 'bg-ink'}`} style={{ width: `${apps.length ? (n / apps.length) * 100 : 0}%` }} />
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3">{names.slice(0, 30).map((a) => nameTag(a, round.stage))}</div>
                  </li>
                )
              })}
            </ul>

            {round.status === 'done' && (
              <p className="mt-8 text-2xl">
                {apps.length} applied. {rejected} rejected. <span className="font-semibold">{ghosted} never heard back.</span> {winner ? `1 offer: ${winner.nickname.replace('·bot', '')}.` : ''}
              </p>
            )}
          </div>
        ) : (
          <Inbox />
        )}
        <HostBar round={round} userId={userId} send={send} />
      </section>
    </main>
  )
}
