import { useEffect, useMemo, useRef, useState } from 'react'
import confetti from 'canvas-confetti'
import { JOBS, STAGES, countsByDay, simulate, type SimResult } from '../lib/sim'
import { ensureSession, fetchStats, runLine, saveRun, useRunFeed, type Stats } from '../lib/runs'

const MS_PER_DAY = 550
const burst = (big = false) =>
  confetti({ particleCount: big ? 220 : 70, spread: big ? 110 : 60, origin: { y: 0.7 }, colors: ['#FF4D2E', '#111111'] })

type Mode = 'without' | 'with'
type Pause = null | 'followup' | 'moveon'
type Line = { kind: 'me' | 'them' | 'system' | 'coach'; day: number; text: string }

const REPLY_TEXT: Record<number, string> = {
  1: 'Hi {n}! Thanks for applying. Are you free for a quick call this week?',
  2: "Great chatting, {n}. We'd like to invite you to a first interview.",
  3: 'The team enjoyed meeting you. Next: a 2nd interview with the hiring manager.',
  4: "You're in our final round, {n}. One last conversation.",
}
// First run of a session: pick luck where the user gets ghosted early, so the replay (the app's point) is always reachable.
function ghostSeed() {
  for (let i = 0; i < 500; i++) {
    const s = Math.floor(Math.random() * 1e9)
    const u = simulate(s, 'x').user
    if (u.outcome === 'ghosted' && u.stageReached <= 2) return s
  }
  return Math.floor(Math.random() * 1e9)
}

const REJECT_TEXT = 'Unfortunately, we have decided to move forward with other candidates. We wish you the best.'

export default function Phone() {
  const [name, setName] = useState(() => localStorage.getItem('dtr_name') ?? '')
  const [draft, setDraft] = useState('')
  const [jobIdx, setJobIdx] = useState(() => Math.floor(Math.random() * JOBS.length))
  const job = JOBS[jobIdx]
  const [seed, setSeed] = useState(ghostSeed)
  const [mode, setMode] = useState<Mode>('without')
  const [running, setRunning] = useState(false)
  const [day, setDay] = useState(-1)
  const [pause, setPause] = useState<Pause>(null)
  const [followedUp, setFollowedUp] = useState(false)
  const [followDay, setFollowDay] = useState<number | null>(null)
  const [movedOnDay, setMovedOnDay] = useState<number | null>(null)
  const [finished, setFinished] = useState(false)
  const [withoutEnd, setWithoutEnd] = useState<number | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [coachLines, setCoachLines] = useState<Line[]>([])
  const feed = useRunFeed(6)
  const threadEnd = useRef<HTMLDivElement>(null)
  const askedMoveOn = useRef(false)

  const sim: SimResult | null = useMemo(() => (name ? simulate(seed, name) : null), [seed, name])

  useEffect(() => {
    ensureSession().then(setAuthError)
  }, [])

  // Day clock
  useEffect(() => {
    if (!running || pause || finished || !sim) return
    const t = setTimeout(() => setDay((d) => d + 1), MS_PER_DAY)
    return () => clearTimeout(t)
  }, [running, pause, finished, day, sim])

  // What happens on each day
  useEffect(() => {
    if (!sim || day < 0 || !running) return
    const ev = sim.events.find((e) => e.day === day)
    if (ev?.kind === 'reply') burst()
    if (ev?.kind === 'offer') burst(true)
    const endDay = sim.events[sim.events.length - 1].day
    if (day >= endDay) {
      finish(sim.user.outcome, endDay)
      return
    }
    if (mode === 'with' && !ev) {
      const lastContact = Math.max(0, ...sim.events.filter((e) => e.day <= day).map((e) => e.day))
      const silence = day - lastContact
      const n = stats?.runs ?? 0
      if (silence === 7) {
        addCoach(day, n >= 5 && stats?.median != null
          ? `${job.company} usually replies in ${Math.round(stats.median)} days (from ${n} runs here). Silence is normal for now.`
          : `Not enough runs yet for ${job.company}. Most companies reply within 7–10 days. Silence is normal for now.`)
      } else if (silence === 14 && !followedUp) {
        addCoach(day, 'Two weeks of silence. A short follow-up is fair now.')
        setPause('followup')
      } else if (silence === 21 || (day === STAGES[5].day + 1 && !askedMoveOn.current && silence >= 7)) {
        askedMoveOn.current = true
        if (silence < 21) addCoach(day, `Someone got the offer on Day ${STAGES[5].day}.`)
        const pct = stats?.ghostedPct
        addCoach(day, (n >= 5 && pct != null
          ? `${pct}% of people here never heard back from ${job.company}.`
          : 'Three weeks of silence usually means no.') + ' Move on? We keep watching this one for you.')
        if (sim.user.stageReached >= 2)
          addCoach(day, 'Ontario: after an interview, employers with 25+ staff must tell you within 45 days whether they decided.')
        setPause('moveon')
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day])

  useEffect(() => {
    threadEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [day, coachLines.length, pause, finished])

  function addCoach(d: number, text: string) {
    setCoachLines((c) => [...c, { kind: 'coach', day: d, text }])
  }

  async function finish(outcome: 'offer' | 'rejected' | 'ghosted' | 'moved_on', endDay: number) {
    if (!sim) return
    setFinished(true)
    setRunning(false)
    if (mode === 'without') setWithoutEnd(endDay)
    const err = await saveRun({
      nickname: name,
      job_title: job.title,
      company: job.company,
      stage_reached: sim.user.stageReached,
      outcome,
      first_reply_day: sim.firstReplyDay,
      reply_day: sim.lastReplyDay,
      followed_up: followedUp,
      with_app: mode === 'with',
      end_day: endDay,
    })
    setSaveError(err)
  }

  function start(nextMode: Mode, fresh: boolean) {
    if (fresh) {
      setSeed(Math.floor(Math.random() * 1e9))
      setJobIdx((i) => (i + 1) % JOBS.length)
      setWithoutEnd(null)
    }
    setMode(nextMode)
    setDay(0)
    setPause(null)
    setFollowedUp(false)
    setFollowDay(null)
    setMovedOnDay(null)
    setFinished(false)
    setCoachLines([])
    askedMoveOn.current = false
    setSaveError(null)
    setRunning(true)
    if (nextMode === 'with') fetchStats(job.company).then(({ stats }) => setStats(stats))
  }

  function moveOn() {
    setMovedOnDay(day)
    setPause(null)
    finish('moved_on', day)
  }

  if (!name) {
    return (
      <Shell>
        <Hero />
        <form
          className="mt-8 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            const v = draft.trim().slice(0, 24) // cut-ok: nickname column max 24
            if (!v) return
            localStorage.setItem('dtr_name', v)
            setName(v)
          }}
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Your first name"
            className="min-w-0 flex-1 rounded-[4px] border border-ink bg-transparent px-3 py-3.5 text-base outline-none"
          />
          <button className="rounded-[4px] bg-accent px-5 py-3.5 font-medium text-white">Start</button>
        </form>
        <div className="mt-10 space-y-3 border-t border-line pt-6" aria-hidden>
          <div className="flex flex-col items-end">
            <div className="max-w-[80%] rounded-[4px] border border-ink px-3 py-2 text-[15px]">Applied: Product Designer, Lakeshore Robotics</div>
            <div className="mt-1 font-mono text-[11px] text-muted">Delivered · Day 0</div>
          </div>
          <div className="h-16" />
          <div className="text-center font-mono text-xs text-muted">Day 14 · no reply</div>
          <div className="border-l-2 border-accent py-1 pl-3 text-[14px]"><span className="font-mono text-[11px] text-accent">COACH · DAY 14</span> Two weeks of silence. A short follow-up is fair now.</div>
        </div>
        <Feed feed={feed} />
      </Shell>
    )
  }

  const lines: Line[] = []
  if (sim && day >= 0) {
    lines.push({ kind: 'me', day: 0, text: `Hi! I'd love to apply for ${job.title} at ${job.company}.` })
    for (const e of sim.events) {
      if (e.day > day) break
      if (e.kind === 'reply') lines.push({ kind: 'them', day: e.day, text: REPLY_TEXT[e.stage].replace('{n}', name) })
      if (e.kind === 'rejected') lines.push({ kind: 'them', day: e.day, text: REJECT_TEXT })
      if (e.kind === 'offer') lines.push({ kind: 'them', day: e.day, text: `We'd love to offer you the role, ${name}!` })
      if (e.kind === 'filled' && movedOnDay == null) lines.push({ kind: 'system', day: e.day, text: 'This position has been filled.' })
    }
    lines.push(...coachLines)
    if (followDay != null) lines.push({ kind: 'me', day: followDay, text: 'Hi! Just checking in on my application. Still very interested.' })
    lines.sort((a, b) => a.day - b.day)
  }
  const counts = sim ? countsByDay(sim, Math.max(day, 0)) : [24]
  const outcomeNow = sim && finished ? (movedOnDay != null ? 'moved_on' : sim.user.outcome) : null

  return (
    <Shell>
      {day >= 0 && (
        <header className="sticky top-0 z-10 -mx-6 border-b border-line bg-paper/95 px-6 py-3 backdrop-blur">
          <div className="flex items-baseline justify-between font-mono text-xs text-muted">
            <span>{job.code} · {job.title}</span>
            <span className="text-ink">DAY {Math.min(day, 45)}</span>
          </div>
          <div className="mt-1 font-mono text-xs">
            {STAGES.slice(0, counts.length).map((s, i) => (
              <span key={s.key} className={i === counts.length - 1 ? 'text-ink' : 'text-muted'}>
                {i > 0 && ' → '}{counts[i]} {i === 0 ? 'applied' : s.label.toLowerCase()}
              </span>
            ))}
          </div>
          {mode === 'with' && <div className="mt-1 font-mono text-[11px] text-accent">REPLAY · same luck, now with the app</div>}
        </header>
      )}

      {day < 0 && (
        <>
          <Hero />
          <p className="mt-6 text-[15px] leading-relaxed">
            Hi {name}. Apply to <b>{job.title}</b> at {job.company} with 23 other candidates. Watch 45 days of hiring in 30 seconds.
          </p>
          <button onClick={() => start('without', false)} className="mt-6 w-full rounded-[4px] bg-accent py-4 text-lg font-medium text-white">
            Send application
          </button>
          <button onClick={() => { localStorage.removeItem('dtr_name'); setName('') }} className="mt-3 self-start font-mono text-xs text-muted underline">
            not {name}?
          </button>
        </>
      )}

      {day >= 0 && (
        <section className="pb-6 pt-4">
          {lines.map((l, i) => {
            const prev = lines[i - 1]
            const gap = prev ? Math.min(160, (l.day - prev.day) * 7) : 0
            const newWeek = l.day > 0 && (!prev || Math.floor(prev.day / 7) !== Math.floor(l.day / 7))
            return (
              <div key={i} style={{ marginTop: gap }}>
                {newWeek && <div className="mb-3 text-center font-mono text-[11px] text-muted">— Day {l.day} —</div>}
                <Bubble line={l} />
              </div>
            )
          })}
          {running && !pause && <Silence day={day} />}

          {pause === 'followup' && (
            <div className="mt-4 flex gap-2">
              <button className="flex-1 rounded-[4px] bg-accent py-3 font-medium text-white" onClick={() => { setFollowedUp(true); setFollowDay(day); setPause(null) }}>
                Send follow-up
              </button>
              <button className="flex-1 rounded-[4px] border border-ink py-3" onClick={() => setPause(null)}>Wait</button>
            </div>
          )}
          {pause === 'moveon' && (
            <div className="mt-4 flex gap-2">
              <button className="flex-1 rounded-[4px] bg-accent py-3 font-medium text-white" onClick={moveOn}>Move on</button>
              <button className="flex-1 rounded-[4px] border border-ink py-3" onClick={() => setPause(null)}>Keep waiting</button>
            </div>
          )}

          {finished && sim && outcomeNow && (
            <Result
              outcome={outcomeNow}
              mode={mode}
              sim={sim}
              movedOnDay={movedOnDay}
              withoutEnd={withoutEnd}
              followedUp={followedUp}
              onReplay={() => start('with', false)}
              onAgain={() => start('without', true)}
            />
          )}
          {finished && (saveError || authError) && <p className="mt-3 font-mono text-[11px] text-accent">{saveError ?? authError}</p>}
          <div ref={threadEnd} />
        </section>
      )}

      <Feed feed={feed} />
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex min-h-screen max-w-md flex-col md:max-w-2xl px-6 pb-10">{children}</main>
}

function Hero() {
  return (
    <div className="pt-12">
      <h1 className="font-display text-[clamp(48px,14vw,72px)] leading-[0.92] md:text-[112px] md:leading-[0.9] tracking-[-0.03em]">Did they ever reply?</h1>
      <p className="mt-3 font-mono text-xs text-muted">a.k.a. left on read · 읽씹</p>
      <p className="mt-6 text-[15px] leading-relaxed md:max-w-xl md:text-lg">
        Most job applications end in silence. This app tells you when to follow up and when to move on, based on how fast each company
        actually replied to everyone here.
      </p>
    </div>
  )
}

function Bubble({ line }: { line: Line }) {
  if (line.kind === 'me')
    return (
      <div className="flex flex-col items-end">
        <div className="max-w-[80%] rounded-[4px] border border-ink px-3 py-2 text-[15px]">{line.text}</div>
        <div className="mt-1 font-mono text-[11px] text-muted">Delivered · Day {line.day}</div>
      </div>
    )
  if (line.kind === 'them')
    return (
      <div className="flex">
        <div className="max-w-[80%] rounded-[4px] bg-ink px-3 py-2 text-[15px] text-paper">{line.text}</div>
      </div>
    )
  if (line.kind === 'coach')
    return (
      <div className="border-l-2 border-accent py-1 pl-3 text-[14px]">
        <span className="font-mono text-[11px] text-accent">COACH · DAY {line.day}</span>
        <br />
        {line.text}
      </div>
    )
  return <div className="text-center font-mono text-xs text-muted">{line.text}</div>
}

function Silence({ day }: { day: number }) {
  return (
    <div className="mt-6 flex items-center gap-3 font-mono text-[11px] text-muted">
      <span className="animate-pulse">•••</span>
      <span>Day {day}. {day >= 14 ? 'Still nothing.' : 'Waiting…'}</span>
    </div>
  )
}

function Result(p: {
  outcome: 'offer' | 'rejected' | 'ghosted' | 'moved_on'
  mode: Mode
  sim: SimResult
  movedOnDay: number | null
  withoutEnd: number | null
  followedUp: boolean
  onReplay: () => void
  onAgain: () => void
}) {
  const ghosted = p.sim.candidates.filter((c) => c.outcome === 'ghosted').length
  return (
    <div className="mt-10 border-t border-ink pt-6">
      {p.outcome === 'offer' && <Big>Offer.</Big>}
      {p.outcome === 'rejected' && <Big>Rejected. At least they said so.</Big>}
      {p.outcome === 'ghosted' && <Big>45 days. Nothing.</Big>}
      {p.outcome === 'moved_on' && (
        <>
          <Big>
            <span className="text-accent">{(p.withoutEnd ?? 45) - (p.movedOnDay ?? 0)} days</span> back
          </Big>
          <div className="mt-4 font-mono text-xs">
            <div className="flex justify-between border-b border-line py-2"><span className="text-muted">WITHOUT</span><span>waited {p.withoutEnd ?? 45} days · 0 follow-ups</span></div>
            <div className="flex justify-between border-b border-line py-2"><span className="text-accent">WITH</span><span>moved on Day {p.movedOnDay} · {p.followedUp ? 1 : 0} follow-up</span></div>
          </div>
        </>
      )}
      <p className="mt-4 text-[15px]">{ghosted} of {p.sim.candidates.length} candidates never heard back. That's every job search.</p>
      {p.mode === 'without' && p.outcome === 'ghosted' && (
        <button onClick={p.onReplay} className="mt-6 w-full rounded-[4px] bg-accent py-4 text-lg font-medium text-white">
          Replay with the app
        </button>
      )}
      <button onClick={p.onAgain} className="mt-3 w-full rounded-[4px] border border-ink py-3">Apply to another job</button>
    </div>
  )
}

function Big({ children }: { children: React.ReactNode }) {
  return <div className="font-display text-[clamp(40px,12vw,60px)] leading-[0.95] tracking-[-0.03em]">{children}</div>
}

function Feed({ feed }: { feed: ReturnType<typeof useRunFeed> }) {
  return (
    <section className="mt-auto pt-12">
      <div className="mb-2 font-mono text-[11px] text-muted">LIVE · everyone playing right now</div>
      {feed.offline && <p className="font-mono text-[11px] text-muted">Live feed warming up.</p>}
      {feed.error && <p className="font-mono text-[11px] text-accent">{feed.error}</p>}
      {!feed.offline && !feed.error && feed.rows.length === 0 && <p className="font-mono text-[11px] text-muted">No runs yet. Be the first.</p>}
      <ul>
        {feed.rows.map((r) => (
          <li key={r.id} className="flex items-center gap-2 border-t border-line py-2 text-[13px]">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${r.outcome === 'offer' || r.outcome === 'moved_on' ? 'bg-accent' : 'bg-line'}`} />
            {runLine(r)}
          </li>
        ))}
      </ul>
    </section>
  )
}
