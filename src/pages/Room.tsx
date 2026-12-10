// /room: phone view of the live room round. Everyone applies to one job; the host moves stages.
import { useEffect, useRef, useState } from 'react'
import TopNav from '../components/TopNav'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { ROOM_STAGES, fire, funnel, mmss, secondsLeft, useNow, useRoom, type Application, type RoomEvent } from '../lib/room'

const PASS_TEXT = ['Applied! The waiting begins.', 'A recruiter wants a 15-min call!', '1st interview booked.', 'They loved you. Case study next.', 'Final round with the VP.']

function myLine(me: Application, day: number, closed: boolean, total: number) {
  switch (me.outcome) {
    case 'offer': return { big: 'OFFER!', small: `You beat ${total - 1} people.` }
    case 'moved_on': return { big: 'Moved on.', small: 'Your energy is back.' }
    case 'rejected': return me.stage_reached >= 4
      ? { big: 'So close.', small: 'You were a strong candidate, but we went with another candidate.' }
      : { big: 'Rejected.', small: "Unfortunately, we've decided to move forward with other candidates." }
    case 'ghosted': return closed
      ? { big: 'Position filled.', small: 'They never told you.' }
      : { big: 'Read.', small: `Day ${day}. Still nothing. Totally normal.${day >= 14 ? ' A short follow-up is fair now.' : ''}` }
    default: return { big: me.stage_reached === 0 ? 'Delivered.' : 'Replied.', small: PASS_TEXT[me.stage_reached] ?? '' }
  }
}

export default function Room() {
  const [name, setName] = useState(() => localStorage.getItem('dtr_name') ?? '')
  const [draft, setDraft] = useState('')
  const [toast, setToast] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)
  const [autoJoin, setAutoJoin] = useState(false)
  const now = useNow()

  const { round, apps, error, setError, userId, here } = useRoom(name, (e: RoomEvent) => {
    if (e.type === 'offer') { setToast(`${e.name.replace('·bot', '')} got the offer.`); fire(true) }
    else if (e.type === 'advance') setToast(e.stage >= 6 ? 'Position filled.' : `${e.names.length} moved on to ${ROOM_STAGES[e.stage]}`)
    else if (e.type === 'new_round') setToast(`New opening: ${e.title}`)
  })

  const me = apps.find((a) => a.user_id && a.user_id === userId)
  const lastStage = useRef<number | null>(null)
  useEffect(() => {
    if (!me) { lastStage.current = null; return }
    if (lastStage.current !== null && me.stage_reached > lastStage.current && me.stage_reached < 5) fire(false)
    lastStage.current = me.stage_reached
  }, [me])

  async function join() {
    if (!round || !name) return
    setJoining(true)
    const { error } = await supabase.from('applications').insert({ round_id: round.id, nickname: name })
    if (error && !error.message.includes('duplicate')) setError(`Apply failed: ${error.message}`)
    setJoining(false)
  }

  // Missed the round? Join the next one the moment it opens.
  useEffect(() => {
    if (autoJoin && round?.status === 'recruiting' && !me && !joining) { setAutoJoin(false); join() }
  })

  async function moveOn() {
    if (!round) return
    const { error } = await supabase.rpc('move_on', { p_round: round.id })
    if (error) setError(`Move on failed: ${error.message}`)
  }

  const shell = (body: React.ReactNode) => (
    <>
    <TopNav />
    <main className="mx-auto flex min-h-screen max-w-md flex-col px-5 pb-10 pt-8">
      <div className="flex items-baseline justify-between font-mono text-[11px] text-muted">
        <span>LIVE ROUND</span>
        <span>{here.length} here now</span>
      </div>
      {error && <p className="mt-3 font-mono text-xs text-accent">{error}</p>}
      {toast && <p key={toast} className="mt-3 border-l-2 border-accent pl-3 text-sm font-semibold">{toast}</p>}
      {body}
      <Link to="/" className="mt-auto pt-10 font-mono text-xs text-muted underline">Solo run · 30 seconds →</Link>
    </main>
    </>
  )

  if (!name) {
    return shell(
      <form className="mt-10" onSubmit={(e) => { e.preventDefault(); const v = draft.trim().slice(0, 20); if (!v) return; localStorage.setItem('dtr_name', v); setName(v) }}>
        <h1 className="font-display text-[clamp(44px,13vw,64px)] leading-[0.92] tracking-[-0.04em]">Apply with the room.</h1>
        <label className="mt-8 block font-mono text-xs text-muted" htmlFor="nick">Your nickname (shown on the big screen)</label>
        <div className="mt-2 flex gap-2">
          <input id="nick" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={20} autoFocus
            className="min-w-0 flex-1 rounded-[4px] border border-ink bg-white px-3 py-3.5 text-base outline-none" />
          <button className="rounded-[4px] bg-accent px-5 py-3.5 font-semibold text-white">Join</button>
        </div>
      </form>,
    )
  }

  if (!round) {
    return shell(
      <div className="mt-10">
        <h1 className="font-display text-[clamp(44px,13vw,64px)] leading-[0.92] tracking-[-0.04em]">No opening yet.</h1>
        <p className="mt-4 text-muted">The host opens one soon. Keep this tab open.</p>
      </div>,
    )
  }

  const left = secondsLeft(round.next_at, now)
  const closed = round.status === 'done'
  const f = funnel(apps)

  const header = (
    <div className="mt-6">
      <p className="font-mono text-xs text-muted">{round.company}</p>
      <h1 className="font-display text-[clamp(40px,12vw,60px)] leading-[0.92] tracking-[-0.04em]">{round.job_title}</h1>
      <p className="mt-2 font-mono text-sm">
        Day {round.day} · {closed ? 'closed' : round.status === 'recruiting' ? 'recruiting' : ROOM_STAGES[round.stage]}
        {left !== null && !closed ? ` · next in ${mmss(left)}` : ''}
      </p>
    </div>
  )

  const funnelView = (
    <ul className="mt-8 space-y-2">
      {f.map((n, s) => (
        <li key={s} className={`grid grid-cols-[1fr_auto] items-center gap-3 font-mono text-xs ${round.stage >= s ? '' : 'opacity-30'}`}>
          <div>
            <div className="flex justify-between"><span>{ROOM_STAGES[s]}</span><span>{n}</span></div>
            <div className="mt-1 h-1.5 bg-line"><div className={`h-1.5 transition-all duration-700 ${s === 5 ? 'bg-accent' : 'bg-ink'}`} style={{ width: `${apps.length ? (n / apps.length) * 100 : 0}%` }} /></div>
          </div>
        </li>
      ))}
    </ul>
  )

  if (!me) {
    if (round.status === 'recruiting') {
      return shell(
        <>
          {header}
          <button onClick={join} disabled={joining} className="mt-8 w-full rounded-[4px] bg-accent py-4 text-lg font-semibold text-white disabled:opacity-50">
            {joining ? 'Sending…' : `Apply as ${name}`}
          </button>
          <p className="mt-3 font-mono text-xs text-muted">{apps.length} applied so far</p>
        </>,
      )
    }
    return shell(
      <>
        {header}
        <p className="mt-8 text-lg">{closed ? 'This round is closed.' : 'This round already started.'}</p>
        <p className="mt-1 text-muted">{autoJoin ? "You're in line. We'll apply for you when the next opening goes up." : 'Catch the next one.'}</p>
        {!autoJoin && <button onClick={() => setAutoJoin(true)} className="mt-4 rounded-[4px] border border-ink px-4 py-3 font-mono text-sm">Join the next round</button>}
        {funnelView}
      </>,
    )
  }

  const line = myLine(me, round.day, closed, apps.length)
  return shell(
    <>
      {header}
      <div className="mt-8 flex flex-col items-end">
        <div className="max-w-[85%] rounded-[4px] border border-ink px-3 py-2 text-[15px]">Hi! I'd love to apply for {round.job_title}.</div>
        <div className="mt-1 font-mono text-[11px] text-muted">{me.stage_reached > 0 ? 'Read' : 'Delivered'} · Day 0</div>
      </div>
      <div className={`mt-6 rounded-[4px] p-4 ${me.outcome === 'offer' ? 'bg-accent text-white' : me.outcome === 'active' && me.stage_reached > 0 ? 'bg-ink text-white' : ''}`}>
        <p className={`font-display text-[44px] leading-none tracking-[-0.03em] ${me.outcome === 'ghosted' && closed ? 'text-muted' : ''}`}>{line.big}</p>
        <p className="mt-2 text-[15px]">{line.small}</p>
      </div>
      {closed && (me.outcome === 'ghosted' || me.outcome === 'rejected') && (
        <button onClick={moveOn} className="mt-4 w-full rounded-[4px] border border-ink py-3 font-semibold">Move on</button>
      )}
      {funnelView}
      {closed && (
        <p className="mt-6 text-sm">
          {apps.length} applied. {apps.filter((a) => a.outcome === 'rejected').length} rejected. {apps.filter((a) => a.outcome === 'ghosted' || a.outcome === 'moved_on').length} never heard back. 1 offer.
          {' '}<Link to="/" className="underline">Track your real ones →</Link>
        </p>
      )}
    </>,
  )
}
