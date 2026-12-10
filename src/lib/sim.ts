// Hiring simulation: 24 candidates (user + 23 bots), seeded so a replay gets the same luck.

export const STAGES = [
  { key: 'applied', label: 'Applied', day: 0 },
  { key: 'screen', label: 'Recruiter screen', day: 9, pass: 0.4, min: 1 },
  { key: 'int1', label: '1st interview', day: 16, pass: 0.5, min: 1 },
  { key: 'int2', label: '2nd interview', day: 23, pass: 0.5, min: 1 },
  { key: 'final', label: 'Final round', day: 30, pass: 0.5, min: 2 },
  { key: 'offer', label: 'Offer', day: 35 },
  { key: 'closed', label: 'Position filled', day: 45 },
] as const

export const JOBS = [
  { title: 'Junior Vibe Coder', company: 'Builder Day Inc.', code: 'BDI 024' },
  { title: 'AI Marketing Coordinator', company: 'Maple Labs', code: 'MPL 117' },
  { title: 'Product Designer', company: 'Lakeshore Robotics', code: 'LKR 302' },
  { title: 'Growth Associate', company: 'Northbound Health', code: 'NBH 045' },
]

const BOT_NAMES = [
  'mina', 'jay', 'priya', 'omar', 'lucas', 'hana', 'theo', 'aisha', 'ben', 'yuki', 'sam', 'ola',
  'diego', 'nora', 'kai', 'ruth', 'ivan', 'leila', 'max', 'zoe', 'arjun', 'chloe', 'eli',
]

export type Outcome = 'offer' | 'rejected' | 'ghosted'

export type Candidate = {
  name: string
  isUser: boolean
  stageReached: number // highest stage index passed into (0 = applied only)
  outcome: Outcome
  outDay: number // day they were cut (rejected/ghosted) or offer day
}

export type Event =
  | { day: number; kind: 'reply'; stage: number } // user passed into stage
  | { day: number; kind: 'rejected'; stage: number }
  | { day: number; kind: 'offer' }
  | { day: number; kind: 'filled' } // day 45, everyone left gets nothing

export type SimResult = {
  candidates: Candidate[]
  user: Candidate
  events: Event[] // user's events only
  funnel: { day: number; counts: number[] }[] // counts per stage revealed by that day
  firstReplyDay: number | null
  lastReplyDay: number | null
}

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffle<T>(arr: T[], r: () => number) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function simulate(seed: number, userName: string): SimResult {
  const r = rng(seed)
  const candidates: Candidate[] = [
    { name: userName, isUser: true, stageReached: 0, outcome: 'ghosted', outDay: 45 },
    ...BOT_NAMES.map((name) => ({ name, isUser: false, stageReached: 0, outcome: 'ghosted' as Outcome, outDay: 45 })),
  ]
  let active = candidates
  const counts = [candidates.length]

  for (let s = 1; s <= 4; s++) {
    const st = STAGES[s] as { pass: number; min: number; day: number }
    const n = Math.max(st.min, Math.round(active.length * st.pass))
    const order = shuffle(active, r)
    const passed = order.slice(0, n)
    for (const c of order.slice(n)) {
      c.outcome = r() < 0.5 ? 'rejected' : 'ghosted'
      // rejected people hear back on the stage day; ghosted ones never do
      c.outDay = c.outcome === 'rejected' ? st.day : 45
    }
    for (const c of passed) c.stageReached = s
    active = passed
    counts.push(passed.length)
  }
  // Offer: exactly one of the finalists
  const winner = active[Math.floor(r() * active.length)]
  winner.stageReached = 5
  winner.outcome = 'offer'
  winner.outDay = STAGES[5].day
  for (const c of active) if (c !== winner) {
    c.outcome = r() < 0.5 ? 'rejected' : 'ghosted'
    c.outDay = c.outcome === 'rejected' ? STAGES[5].day : 45
  }
  counts.push(1)

  const user = candidates[0]
  const events: Event[] = []
  for (let s = 1; s <= Math.min(user.stageReached, 4); s++) events.push({ day: STAGES[s].day, kind: 'reply', stage: s })
  if (user.outcome === 'offer') events.push({ day: STAGES[5].day, kind: 'offer' })
  else if (user.outcome === 'rejected') events.push({ day: user.outDay, kind: 'rejected', stage: user.stageReached + 1 })
  else events.push({ day: 45, kind: 'filled' })

  const replyDays = events.filter((e) => e.kind !== 'filled').map((e) => e.day)
  const funnel = STAGES.slice(0, 6).map((st, i) => ({ day: st.day, counts: counts.slice(0, i + 1) }))

  return {
    candidates,
    user,
    events,
    funnel,
    firstReplyDay: replyDays.length ? Math.min(...replyDays) : null,
    lastReplyDay: replyDays.length ? Math.max(...replyDays) : null,
  }
}

export function countsByDay(sim: SimResult, day: number) {
  let latest = sim.funnel[0].counts
  for (const f of sim.funnel) if (f.day <= day) latest = f.counts
  return latest
}
