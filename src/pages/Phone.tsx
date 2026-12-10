import { useEffect, useMemo, useRef, useState } from 'react'
import confetti from 'canvas-confetti'
import { Link } from 'react-router-dom'
import { supabase, supabaseReady } from '../lib/supabase'
import { JOBS, STAGES, simulate, type SimResult } from '../lib/sim'
import { ensureSession, fetchStats, runLine, saveRun, useRunFeed, type Stats } from '../lib/runs'
import Blob from '../components/Blob'
import { PERSONAS, PERSONA_LINES, personaOf, speaker } from '../lib/characters'
import { SIGNAL_LABEL, normalizePostingKey, postSignal, signalLine, useSignals, type SignalKind } from '../lib/signals'

const MS_PER_DAY = 550
const burst = (big = false) =>
  confetti({ particleCount: big ? 220 : 70, spread: big ? 110 : 60, origin: { y: 0.7 }, colors: ['#FF4D2E', '#111111'] })

type Mode = 'without' | 'with'
type Pause = null | 'followup' | 'moveon'
type Line = { kind: 'me' | 'them' | 'system' | 'coach' | 'bot'; day: number; text: string; who?: string }

const REPLY_TEXT: Record<number, string> = {
  1: '@{n} free for a quick call?',
  2: '@{n} first interview next week 👍',
  3: '@{n} team liked you. 2nd round?',
  4: '@{n} final round!',
}
// Group-chat lines from the other 23 applicants, all derived from the same seeded sim.
function groupLines(sim: SimResult, upto: number): Line[] {
  const out: Line[] = []
  const ghosts = sim.candidates.filter((c) => !c.isUser && c.outcome === 'ghosted').map((c) => c.name)
  for (const [d, persona, text] of PERSONA_LINES)
    if (d <= upto && ghosts.length) out.push({ kind: 'bot', day: d, who: speaker(persona, ghosts), text })
  for (let s = 1; s <= 4; s++) {
    const d = STAGES[s].day
    if (d > upto) break
    const cut = sim.candidates.filter((c) => c.stageReached === s - 1 && (c.outcome !== 'rejected' || c.outDay === d))
    const left = cut.filter((c) => c.outcome === 'ghosted').length
    const lucky = sim.candidates.find((c) => !c.isUser && c.stageReached >= s)
    if (s === 1 && lucky) out.push({ kind: 'bot', day: d, who: lucky.name, text: 'got a call!! 🎉' })
    if (left) out.push({ kind: 'system', day: d, text: `${left} ${left === 1 ? 'person' : 'people'} left on read` })
  }
  return out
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

const REJECT_TEXT = 'Thanks, but we went with someone else.'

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
  const feed = useRunFeed(3)
  const postingKey = normalizePostingKey('', job.company, job.title)
  const signals = useSignals(postingKey)
  const [mySignal, setMySignal] = useState<{ kind: SignalKind; day: number } | null>(null)
  const [signalError, setSignalError] = useState<string | null>(null)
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
      if (silence === 7 && coachLines.length === 0) {
        addCoach(day, n >= 5 && stats?.median != null
          ? `${job.company} usually replies in ${Math.round(stats.median)} days (${n} runs). Relax.`
          : 'Day 7 of silence is normal. Relax.')
      } else if (silence === 14 && !followedUp) {
        addCoach(day, '2 weeks quiet. One follow-up is fair.')
        setPause('followup')
      } else if (silence === 21 || (day === STAGES[5].day + 1 && !askedMoveOn.current && silence >= 7)) {
        askedMoveOn.current = true
        if (silence < 21) addCoach(day, 'Someone already got the offer.')
        const pct = stats?.ghostedPct
        addCoach(day, (n >= 5 && pct != null
          ? `${pct}% never heard back from ${job.company}.`
          : '3 weeks quiet usually means no.') + ' Move on? I\'ll keep watching.')
        if (sim.user.stageReached >= 2)
          addCoach(day, 'Ontario: after an interview, they owe you an answer in 45 days.')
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
    setMySignal(null)
    setSignalError(null)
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
            aria-label="Your first name"
            className="min-w-0 flex-1 rounded-[4px] border border-ink bg-transparent px-3 py-3.5 text-base outline-none"
          />
          <button className="rounded-[4px] bg-accent px-5 py-3.5 font-medium text-white">Start</button>
        </form>
        <TrackLink />
        <section className="mt-12 border-t border-ink pt-4" aria-hidden>
          <div className="mb-4 text-lg font-semibold">Without the app</div>
          <div className="space-y-3">
            <Bubble line={{ kind: 'bot', day: 3, who: speaker('optimist', ['mina', 'jay', 'priya', 'omar', 'lucas', 'hana', 'theo']), text: 'no news is good news!' }} />
            <Bubble line={{ kind: 'system', day: 9, text: '14 people left on read' }} />
            <Bubble line={{ kind: 'system', day: 11, text: 'Someone heard back · Day 11' }} />
          </div>
          <div className="mt-5"><Big>45 days. Nothing.</Big></div>
        </section>
        <section className="mt-12 border-t border-ink pt-4" aria-hidden>
          <div className="mb-4 text-lg font-semibold text-accent">Same job, with the app</div>
          <div className="space-y-3">
            <Bubble line={{ kind: 'coach', day: 14, text: '2 weeks quiet. One follow-up is fair.' }} />
            <Bubble line={{ kind: 'coach', day: 21, text: "3 weeks quiet usually means no. Move on?" }} />
          </div>
          <div className="mt-5"><Big><span className="text-accent">24 days</span> saved</Big></div>
          <p className="mt-2 font-mono text-xs text-muted">Moved on at Day 21 instead of waiting 45.</p>
        </section>
        <Feed feed={feed} />
        <RoomLink />
      </Shell>
    )
  }

  const lines: Line[] = []
  if (sim && day >= 0) {
    lines.push({ kind: 'system', day: 0, text: `${name} and 23 others joined` })
    lines.push({ kind: 'me', day: 0, text: `Applied for ${job.title} 🙏` })
    lines.push(...groupLines(sim, Math.min(day, movedOnDay ?? 45)))
    for (const e of sim.events) {
      if (e.day > day) break
      if (e.kind === 'reply') lines.push({ kind: 'them', day: e.day, text: REPLY_TEXT[e.stage].replace('{n}', name) })
      if (e.kind === 'rejected') lines.push({ kind: 'them', day: e.day, text: REJECT_TEXT })
      if (e.kind === 'offer') lines.push({ kind: 'them', day: e.day, text: `@${name} the offer is yours 🎉` })
      if (e.kind === 'filled' && movedOnDay == null) lines.push({ kind: 'system', day: e.day, text: 'Position filled. Chat closed.' })
    }
    lines.push(...coachLines)
    if (followDay != null) lines.push({ kind: 'me', day: followDay, text: 'Hi! Any update on my application?' })
    for (const s of signals.live) lines.push({ kind: 'system', day: Math.min(s.day, day), text: signalLine(s.kind, s.day) })
    if (mySignal) lines.push({ kind: 'me', day: mySignal.day, text: `${SIGNAL_LABEL[mySignal.kind]} · Day ${mySignal.day}` })
    lines.sort((a, b) => a.day - b.day)
  }
  const botHeard = sim
    ? sim.candidates.filter((c) => !c.isUser && ((c.stageReached >= 1 && day >= STAGES[1].day) || (c.outcome === 'rejected' && c.outDay <= day))).length
    : 0
  async function sendSignal(kind: SignalKind) {
    const d = Math.min(day, 45)
    setMySignal({ kind, day: d })
    setSignalError(await postSignal(postingKey, kind, d))
  }
  const outcomeNow = sim && finished ? (movedOnDay != null ? 'moved_on' : sim.user.outcome) : null

  return (
    <Shell>
      {day >= 0 && (
        <header className="sticky top-0 z-10 -mx-6 border-b border-line bg-paper/95 px-6 py-3 backdrop-blur">
          <div className="flex items-center gap-3">
            <Avatar label={job.company} tone="ink" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold leading-tight">{job.title}</div>
              <div className="font-mono text-[11px] text-muted"><span className="hidden sm:inline">{job.code} · </span>24 applied · {botHeard + signals.heardBack} heard back</div>
            </div>
            <span className="font-mono text-sm">D{Math.min(day, 45)}</span>
          </div>
          {mode === 'with' && <div className="mt-2 font-mono text-[11px] text-accent">REPLAY · same luck + coach</div>}
        </header>
      )}

      {day < 0 && (
        <>
          <Hero />
          <p className="mt-6 text-[15px]">
            <b>{job.title}</b> · {job.company}. You + 23 others. 30 seconds.
          </p>
          <button onClick={() => start('without', false)} className="mt-6 w-full rounded-[4px] bg-accent py-4 text-lg font-medium text-white">
            Send application
          </button>
          <button onClick={() => { localStorage.removeItem('dtr_name'); setName('') }} className="mt-3 self-start font-mono text-xs text-muted underline">
            not {name}?
          </button>
          <RoomLink />
        </>
      )}

      {day >= 0 && (
        <section className="pb-6 pt-4">
          {lines.map((l, i) => {
            const prev = lines[i - 1]
            const gap = prev ? Math.min(48, (l.day - prev.day) * 4) + 8 : 0
            const newWeek = l.day > 0 && (!prev || Math.floor(prev.day / 7) !== Math.floor(l.day / 7))
            return (
              <div key={i} style={{ marginTop: gap }}>
                {newWeek && <div className="mb-3 text-center font-mono text-[11px] text-muted">Day {l.day}</div>}
                <Bubble line={l} />
              </div>
            )
          })}
          {running && !pause && <Silence day={day} />}

          {!mySignal && (running || finished) && (
            <div className="mt-4">
              <div className="mb-1 font-mono text-[11px] text-muted">Tell the room · same job</div>
              <div className="flex gap-2">
                {(Object.keys(SIGNAL_LABEL) as SignalKind[]).map((k) => (
                  <button key={k} onClick={() => sendSignal(k)} className="flex-1 rounded-[4px] border border-ink py-2 text-[13px]">
                    {SIGNAL_LABEL[k]}
                  </button>
                ))}
              </div>
            </div>
          )}
          {signalError && <p className="mt-2 font-mono text-[11px] text-accent">{signalError}</p>}
          {signals.error && <p className="mt-2 font-mono text-[11px] text-accent">{signals.error}</p>}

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
  return (
    <div className="md:mx-auto md:flex md:max-w-6xl md:items-start md:justify-center md:gap-16 md:px-10">
      <main className="mx-auto flex min-h-screen w-full max-w-md flex-col px-6 pb-10 md:mx-0 md:my-10 md:min-h-[880px] md:w-[430px] md:shrink-0 md:rounded-[44px] md:border-[10px] md:border-ink md:bg-paper">{children}</main>
      <About />
    </div>
  )
}

function About() {
  return (
    <aside className="hidden md:sticky md:top-10 md:mt-10 md:block md:max-w-md">
      <p className="font-mono text-xs text-muted">Your Recruiter Left You on Read · a.k.a. 읽씹</p>
      <h2 className="mt-4 font-display text-5xl leading-[0.95] tracking-[-0.03em]">You applied. They read it. Then nothing.</h2>
      <ol className="mt-8 space-y-4 text-[17px]">
        <li><span className="font-mono text-accent">01</span> Apply with 23 other applicants and watch 45 days of hiring in 30 seconds.</li>
        <li><span className="font-mono text-accent">02</span> Most of the chat gets left on read. Nobody tells you.</li>
        <li><span className="font-mono text-accent">03</span> Replay the same luck with a coach that knows when to wait, follow up once, or move on.</li>
      </ol>
      <p className="mt-8 border-t border-line pt-4 font-mono text-xs text-muted">Built on Supabase: anonymous Auth, Postgres, a reply-time view, Realtime.</p>
      <div className="mt-6 flex gap-3">
        <Link to="/screen" className="rounded-[4px] bg-ink px-4 py-3 text-sm font-semibold text-white">Open the big-screen view →</Link>
        <Link to="/room" className="rounded-[4px] border border-ink px-4 py-3 text-sm font-semibold">Live round</Link>
        <Link to="/track" className="rounded-[4px] border border-ink px-4 py-3 text-sm font-semibold">Track a real application</Link>
      </div>
    </aside>
  )
}

function Hero() {
  return (
    <div className="pt-12">
      <h1 className="font-display text-[clamp(40px,11.5vw,64px)] leading-[0.92] tracking-[-0.03em]">Your recruiter left you on read.</h1>
      <p className="mt-3 font-mono text-xs text-muted">Did they ever reply? · a.k.a. 읽씹</p>
      <p className="mt-6 text-[15px]">Join a group chat of 24 applicants. See who gets left on read.</p>
    </div>
  )
}

function Avatar({ label, tone }: { label: string; tone: 'ink' | 'accent' | 'line' }) {
  const bg = tone === 'ink' ? 'bg-ink text-paper' : tone === 'accent' ? 'bg-accent text-white' : 'bg-line text-ink'
  return (
    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full font-mono text-[11px] font-semibold uppercase ${bg}`}>
      {label.slice(0, 2)}
    </span>
  )
}

function Bubble({ line }: { line: Line }) {
  if (line.kind === 'me')
    return (
      <div className="flex justify-end">
        <div className="max-w-[78%] rounded-2xl rounded-br-sm bg-accent px-3 py-2 text-[15px] text-white">{line.text}</div>
      </div>
    )
  if (line.kind === 'system')
    return <div className="text-center"><span className="rounded-full bg-line/60 px-3 py-1 font-mono text-[11px] text-muted">{line.text}</span></div>
  const who = line.kind === 'them' ? 'Recruiter' : line.kind === 'coach' ? 'Coach' : (line.who ?? '')
  const kind = line.kind === 'them' ? 'recruiter' : line.kind === 'coach' ? 'coach' : personaOf(who)
  return (
    <div className="flex gap-2">
      <Blob kind={kind} />
      <div className="min-w-0 flex-1">
        <div className={`mb-0.5 text-[11px] ${line.kind === 'coach' ? 'text-accent' : 'text-muted'}`}>{who}{line.kind === 'bot' && <span className="opacity-70"> · {PERSONAS[personaOf(who)].tag}</span>}</div>
        <div className={`inline-block max-w-[85%] rounded-2xl rounded-tl-sm px-3 py-2 text-[15px] ${line.kind === 'coach' ? 'border border-accent' : 'bg-line/60'}`}>
          {line.text}
        </div>
      </div>
    </div>
  )
}

function Silence({ day }: { day: number }) {
  return (
    <div className="mt-6 flex items-center gap-3 font-mono text-[11px] text-muted">
      <span className="animate-pulse">•••</span>
      <span>Day {day}</span>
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
      <p className="mt-4 text-[15px]">{ghosted}/{p.sim.candidates.length} never heard back.</p>
      {p.outcome === 'moved_on' && <TrackLink />}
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
      <div className="mb-2 font-mono text-[11px] text-muted">JUST PLAYED</div>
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

function RoomLink() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!supabaseReady) return
    supabase.from('rounds').select('status').order('created_at', { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => setOpen(data?.status === 'recruiting'))
  }, [])
  return (
    <Link to="/room" className="mt-6 flex items-center gap-2 font-mono text-xs underline">
      {open && <span className="h-2 w-2 rounded-full bg-accent" />}
      {open ? 'A live round is open → Join' : 'Live round with the room →'}
    </Link>
  )
}

function TrackLink() {
  return (
    <Link to="/track" className="mt-4 block font-mono text-sm font-semibold underline">Track a real application →</Link>
  )
}
