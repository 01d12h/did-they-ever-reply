// /track: the real app. Name, my applications, add one, and one group chat per company + role.
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Page, { btnPrimary, btnSecondary } from '../components/Page'
import { Bubble, CoachLine, SignalLine } from '../components/Chat'
import { supabase, supabaseReady } from '../lib/supabase'
import { ensureSession } from '../lib/runs'
import { normalizePostingKey, postSignal, useSignals, type Signal, type SignalKind } from '../lib/signals'

type Job = { key: string; url: string; company: string; title: string; applied: string }
const STORE = 'dtr_jobs'
const today = () => new Date().toLocaleDateString('en-CA') // yyyy-mm-dd, local

function daysSince(applied: string) {
  const a = new Date(`${applied}T00:00:00`).getTime()
  const n = Math.floor((Date.now() - a) / 86_400_000)
  return Math.min(365, Math.max(0, Number.isFinite(n) ? n : 0))
}

// "Shopify Inc." and "shopify" → "shopify"; "Product Designer (Remote) - Toronto" → "product designer"
function normName(s: string) {
  return s.toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\s[-–—|·]\s.*$/, ' ')
    .replace(/[.,]/g, ' ')
    .replace(/(\s*\b(inc|ltd|limited|corp|corporation|llc|co)\b)+\s*$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function roomKey(company: string, title: string) {
  return normalizePostingKey('', normName(company), normName(title))
}

const safeDecode = (s: string) => { try { return decodeURIComponent(s) } catch { return s } }
const titleCase = (slug: string) =>
  safeDecode(slug).replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\b(Ii|Iii|Iv)\b/g, (r) => r.toUpperCase())

const BOARDS = new Set(['indeed', 'glassdoor', 'ziprecruiter', 'linkedin', 'monster', 'workopolis', 'wellfound', 'simplyhired', 'google'])

// Guess company + role from the link alone (no server call). Returns what it could find.
function guessFromUrl(raw: string): { company: string; title: string } {
  let u: URL
  try { u = new URL(raw.trim()) } catch { return { company: '', title: '' } }
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  const parts = u.pathname.split('/').filter(Boolean)
  const li = u.pathname.match(/\/jobs\/view\/([a-z0-9-]+?)-at-([a-z0-9-]+?)-(\d+)\/?$/i)
  if (host.endsWith('linkedin.com') && li) return { title: titleCase(li[1]), company: titleCase(li[2]) }
  if (host.endsWith('greenhouse.io') && parts[0]) return { company: titleCase(parts[0]), title: '' }
  if (host === 'jobs.lever.co' && parts[0]) return { company: titleCase(parts[0]), title: '' }
  if (host === 'jobs.ashbyhq.com' && parts[0]) return { company: titleCase(parts[0]), title: '' }
  const wd = host.match(/^([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com$/)
  if (wd) {
    const last = parts[parts.length - 1] ?? ''
    const t = last.match(/^(.+?)_(?:R|JR|REQ)?[-_]?\d+/i)
    return { company: titleCase(wd[1]), title: t ? titleCase(t[1]) : '' }
  }
  const label = host.split('.').filter((p) => !['jobs', 'careers', 'boards', 'apply', 'job-boards', 'career'].includes(p))[0] ?? ''
  if (!label || BOARDS.has(label)) return { company: '', title: '' }
  return { company: titleCase(label), title: '' }
}

// Title similarity: drop level/location noise, compare word sets (Jaccard).
const NOISE = new Set(['senior', 'sr', 'jr', 'junior', 'i', 'ii', 'iii', 'iv', '1', '2', '3', 'intern', 'internship', 'new', 'grad', 'graduate',
  '2025', '2026', '2027', 'remote', 'hybrid', 'onsite', 'toronto', 'canada', 'on', 'ontario', 'gta', 'the', 'a', 'of', 'and', '-', '&'])
function tokens(t: string) {
  return new Set(normName(t).split(/[\s/,-]+/).filter((w) => w && !NOISE.has(w)))
}
function similarity(a: string, b: string) {
  const A = tokens(a), B = tokens(b)
  if (!A.size || !B.size) return normName(a) === normName(b) ? 1 : 0
  let inter = 0
  for (const w of A) if (B.has(w)) inter++
  return inter / (A.size + B.size - inter)
}

type OpenRoom = { key: string; title: string; people: number; score: number }

// Rooms already open for this company (from signals), best title match first.
function useCompanyRooms(company: string, title: string) {
  const [rows, setRows] = useState<{ posting_key: string; user_id: string }[]>([])
  const [error, setError] = useState<string | null>(null)
  const c = normName(company)
  useEffect(() => {
    if (!supabaseReady || !c) { setRows([]); return }
    const t = setTimeout(() => {
      const prefix = `${c}|`.replace(/[\\%_]/g, (m) => `\\${m}`)
      supabase.from('signals').select('posting_key, user_id').like('posting_key', `${prefix}%`).limit(200) // cut-ok: one company rarely has 200 posts
        .then(({ data, error }) => { if (error) setError(`Open chats: ${error.message}`); else { setError(null); setRows(data ?? []) } })
    }, 300)
    return () => clearTimeout(t)
  }, [c])
  const rooms = useMemo(() => {
    const by = new Map<string, Set<string>>()
    for (const r of rows) {
      if (!by.has(r.posting_key)) by.set(r.posting_key, new Set())
      by.get(r.posting_key)!.add(r.user_id)
    }
    return [...by.entries()]
      .map(([key, users]): OpenRoom => {
        const roomTitle = key.slice(key.indexOf('|') + 1)
        return { key, title: titleCase(roomTitle), people: users.size, score: title.trim() ? similarity(title, roomTitle) : 0 }
      })
      .sort((a, b) => b.score - a.score || b.people - a.people)
  }, [rows, title])
  return { rooms, error }
}

function coach(n: number) {
  if (n < 7) return { text: 'Silence this early is normal.', followUp: false, moveOn: false }
  if (n < 14) return { text: 'Still in review time. Wait until Day 14.', followUp: false, moveOn: false }
  if (n < 21) return { text: 'Two weeks quiet. One follow-up is fair.', followUp: true, moveOn: false }
  return { text: 'Three weeks quiet usually means no. Move on.', followUp: false, moveOn: true }
}

function followUpText(j: Job) {
  return `Hi! I applied for the ${j.title} position at ${j.company} and wanted to check in. I'm still very interested. Thanks!`
}

function loadJobs(): Job[] {
  try {
    const list = JSON.parse(localStorage.getItem(STORE) ?? '[]') as Job[]
    const old = JSON.parse(localStorage.getItem('dtr_track') ?? 'null') as Job | null // single job saved by the first version
    if (old?.key?.includes('|') && !list.some((j) => j.key === old.key)) list.unshift(old)
    return list.filter((j) => j?.key?.includes('|'))
  } catch { return [] }
}
const saveJobs = (jobs: Job[]) => localStorage.setItem(STORE, JSON.stringify(jobs))

// Distinct people per room key, for the list.
function usePeople(keys: string[]) {
  const [people, setPeople] = useState<Record<string, number>>({})
  const sig = keys.join('\n')
  useEffect(() => {
    if (!supabaseReady || !sig) return
    supabase.from('signals').select('posting_key, user_id').in('posting_key', sig.split('\n')).limit(1000) // cut-ok: list counts only
      .then(({ data }) => {
        const by: Record<string, Set<string>> = {}
        for (const r of data ?? []) (by[r.posting_key] ??= new Set()).add(r.user_id)
        setPeople(Object.fromEntries(Object.entries(by).map(([k, s]) => [k, s.size])))
      })
  }, [sig])
  return people
}

const input = 'mt-1 w-full rounded-[4px] border border-ink bg-white px-3 py-3 text-base text-ink outline-none'
const label = 'block font-mono text-[11px] text-muted'

export default function Track() {
  const [params, setParams] = useSearchParams()
  const fromDemo = params.get('from') === 'demo'
  const sharedC = params.get('c') ?? ''
  const sharedT = params.get('t') ?? ''
  const [name, setName] = useState(() => localStorage.getItem('dtr_name') ?? '')
  const [draft, setDraft] = useState('')
  const [jobs, setJobs] = useState<Job[]>(loadJobs)
  const [open, setOpen] = useState<string | 'add' | null>(() => {
    if (sharedC && sharedT) {
      const k = roomKey(sharedC, sharedT)
      return loadJobs().some((j) => j.key === k) ? k : 'add'
    }
    return fromDemo ? 'add' : null
  })
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => { ensureSession().then((e) => e && setErr(`Sign-in: ${e}`)) }, [])

  function addJob(j: Job) {
    const next = [j, ...jobs.filter((x) => x.key !== j.key)]
    setJobs(next)
    saveJobs(next)
    setOpen(j.key)
    setParams({ c: j.company, t: j.title }, { replace: true })
  }

  function go(to: string | 'add' | null) {
    setOpen(to)
    setErr(null)
    if (to === null) setParams({}, { replace: true })
    else if (to !== 'add') {
      const j = jobs.find((x) => x.key === to)
      if (j) setParams({ c: j.company, t: j.title }, { replace: true })
    }
  }

  const errLine = err && <p className="mt-3 font-mono text-xs text-accent">{err}</p>

  if (!name) {
    return (
      <Page>
        {errLine}
        <form className="mt-10" onSubmit={(e) => { e.preventDefault(); const v = draft.trim().slice(0, 20); if (!v) return; localStorage.setItem('dtr_name', v); setName(v) }}>
          <h1 className="font-display text-[clamp(40px,12vw,64px)] leading-[0.92] tracking-[-0.04em]">What should we call you?</h1>
          <input aria-label="Your name" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={20} autoFocus className={`${input} mt-6`} />
          <button className={`${btnPrimary} mt-4 w-full`}>Continue</button>
        </form>
      </Page>
    )
  }

  const job = jobs.find((j) => j.key === open)
  if (job) return <Page>{errLine}<TrackRoom job={job} onBack={() => go(null)} /></Page>
  if (open === 'add') {
    return (
      <Page>
        {errLine}
        <AddJob fromDemo={fromDemo} initial={{ company: sharedC, title: sharedT }} onAdd={addJob} onCancel={jobs.length ? () => go(null) : undefined} setErr={setErr} />
      </Page>
    )
  }
  return <Page>{errLine}<MyJobs name={name} jobs={jobs} onOpen={go} /></Page>
}

function MyJobs({ name, jobs, onOpen }: { name: string; jobs: Job[]; onOpen: (k: string | 'add') => void }) {
  const people = usePeople(jobs.map((j) => j.key))
  return (
    <div className="mt-8">
      <h1 className="font-display text-[clamp(40px,12vw,64px)] leading-[0.92] tracking-[-0.04em]">Hi {name}</h1>
      <p className="mt-2 font-mono text-xs text-muted">{jobs.length} {jobs.length === 1 ? 'application' : 'applications'}</p>
      {jobs.length > 0 && (
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {jobs.map((j) => {
            const n = daysSince(j.applied)
            const p = people[j.key] ?? 0
            return (
              <li key={j.key}>
                <button onClick={() => onOpen(j.key)} className="grid w-full grid-cols-[1fr_auto] items-center gap-3 py-4 text-left">
                  <span className="min-w-0">
                    <span className="block truncate text-[16px] font-semibold">{j.company}</span>
                    <span className="block truncate text-[14px] text-muted">{j.title}</span>
                  </span>
                  <span className="text-right font-mono text-xs">
                    <span className={`block ${n >= 21 ? 'text-accent' : ''}`}>Day {n}</span>
                    <span className="block text-muted">{p} {p === 1 ? 'person' : 'people'}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <button onClick={() => onOpen('add')} className={`${btnPrimary} mt-6 w-full`}>+ Add job</button>
    </div>
  )
}

function AddJob({ fromDemo, initial, onAdd, onCancel, setErr }: {
  fromDemo: boolean; initial: { company: string; title: string }; onAdd: (j: Job) => void; onCancel?: () => void; setErr: (e: string | null) => void
}) {
  const [form, setForm] = useState({ url: '', company: initial.company, title: initial.title, applied: today() })
  const { rooms, error: roomsErr } = useCompanyRooms(form.company, form.title)
  const best = rooms[0] && rooms[0].score >= 0.5 ? rooms[0] : null
  const [opening, setOpening] = useState(false)

  function onUrl(url: string) {
    const g = guessFromUrl(url)
    setForm((f) => ({ ...f, url, company: g.company || f.company, title: g.title || f.title }))
  }
  function valid() {
    if (normName(form.company) && normName(form.title)) return true
    setErr('Add the company and the role.')
    return false
  }
  const job = (key: string, title: string): Job => ({ key, url: form.url.trim(), company: form.company.trim(), title, applied: form.applied || today() })

  async function openNew() {
    if (!valid()) return
    setOpening(true)
    const title = form.title.trim()
    const key = roomKey(form.company, title)
    const er = await postSignal(key, 'still_nothing', daysSince(form.applied || today()))
    setOpening(false)
    if (er) { setErr(`Could not open the chat: ${er}`); return }
    onAdd(job(key, title))
  }

  return (
    <form className="mt-8" onSubmit={(e) => { e.preventDefault(); if (best) { if (valid()) onAdd(job(best.key, best.title)) } else openNew() }}>
      <p className="font-mono text-xs text-muted">{fromDemo ? 'That was practice. Now add a job you really applied to.' : 'Same job, any site, one chat.'}</p>
      <label className={`${label} mt-5`}>Job link
        <input type="url" inputMode="url" placeholder="https://" value={form.url} onChange={(e) => onUrl(e.target.value)} className={input} />
      </label>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className={label}>Company
          <input required value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} maxLength={60} className={input} />
        </label>
        <label className={label}>Role
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={80} className={input} />
        </label>
      </div>
      <label className={`${label} mt-3`}>Applied on
        <input type="date" max={today()} value={form.applied} onChange={(e) => setForm({ ...form, applied: e.target.value })} className={input} />
      </label>
      {roomsErr && <p className="mt-3 font-mono text-xs text-accent">{roomsErr}</p>}
      {best && (
        <button type="button" onClick={() => valid() && onAdd(job(best.key, best.title))} className={`${btnPrimary} mt-6 w-full flex-col items-start text-left`}>
          <span className="text-[16px]">Join this chat</span>
          <span className="font-mono text-xs font-normal opacity-90">{best.title} · {best.people} {best.people === 1 ? 'person' : 'people'}</span>
        </button>
      )}
      <button type="button" disabled={opening} onClick={openNew} className={`${best ? btnSecondary : btnPrimary} mt-3 w-full disabled:opacity-50`}>
        {opening ? 'Opening…' : 'Open new chat'}
      </button>
      {rooms.length > (best ? 1 : 0) && (
        <ul className="mt-5 divide-y divide-line border-y border-line">
          {rooms.filter((r) => r !== best).slice(0, 6).map((r) => (
            <li key={r.key}>
              <button type="button" onClick={() => valid() && onAdd(job(r.key, r.title))} className="flex w-full justify-between py-3 text-left text-[15px]">
                <span>{r.title}</span><span className="font-mono text-xs text-muted">{r.people} →</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {onCancel && <button type="button" onClick={onCancel} className="mt-6 font-mono text-xs text-muted underline">Back</button>}
    </form>
  )
}

function TrackRoom({ job, onBack }: { job: Job; onBack: () => void }) {
  const n = daysSince(job.applied)
  const c = coach(n)
  const { heardBack, error } = useSignals(job.key)
  const [history, setHistory] = useState<Signal[]>([])
  const [me, setMe] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [histErr, setHistErr] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!supabaseReady) return
    supabase.auth.getSession().then(({ data }) => setMe(data.session?.user.id ?? null))
    supabase.from('signals').select('*').eq('posting_key', job.key).order('created_at', { ascending: true }).limit(50) // cut-ok: room shows the latest 50
      .then(({ data, error }) => { if (error) setHistErr(`Signals error: ${error.message}`); else setHistory((h) => [...(data as Signal[]), ...h]) })
    const ch = supabase
      .channel(`track_${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'signals' }, (p) => {
        if ((p.new as Signal).posting_key !== job.key) return
        setHistory((h) => [...h, p.new as Signal])
      })
      .subscribe((st) => { if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') setHistErr(`Live signals ${st.toLowerCase()}`) })
    return () => { supabase.removeChannel(ch) }
  }, [job.key])

  const all = useMemo(() => {
    const seen = new Set<string>()
    return history.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)))
  }, [history])
  const users = [...new Set(all.map((s) => s.user_id))]
  const myLast = [...all].reverse().find((s) => s.user_id === me)
  const roomUrl = `${window.location.origin}/track?${new URLSearchParams({ c: job.company, t: job.title })}`
  const SAY: Record<SignalKind, string> = { heard_back: 'I heard back!', rejected: 'Got a rejection.', still_nothing: 'Still nothing.' }

  async function copy(text: string, done: string) {
    try { await navigator.clipboard.writeText(text); setMsg(done) } catch { setMsg(text) }
  }
  async function send(kind: SignalKind) {
    setSending(true)
    const e = await postSignal(job.key, kind, n)
    setMsg(e)
    setSending(false)
  }

  return (
    <div className="mt-6 flex flex-1 flex-col">
      <header className="flex items-start justify-between gap-3 border-b border-line pb-3">
        <div className="min-w-0">
          <p className="truncate text-[16px] font-semibold">{job.company}</p>
          <p className="truncate text-[14px]">{job.title}</p>
          <p className="font-mono text-[11px] text-muted">{users.length} {users.length === 1 ? 'person' : 'people'} · {heardBack} heard back</p>
        </div>
        <p className="shrink-0 font-display text-[40px] leading-none tracking-[-0.03em]">Day {n}</p>
      </header>

      <div className="mt-4 space-y-3">
        <Bubble line={{ kind: 'me', day: 0, text: `Applied: ${job.title}` }} />
        {(error || histErr) && <p className="font-mono text-xs text-accent">{error || histErr}</p>}
        {all.length === 0 && <SignalLine text="No one else here yet" />}
        {all.map((s) =>
          s.user_id === me
            ? <Bubble key={s.id} line={{ kind: 'me', day: s.day, text: `${SAY[s.kind]} Day ${s.day}` }} />
            : <Bubble key={s.id} line={{ kind: 'bot', day: s.day, who: `Applicant ${users.indexOf(s.user_id) + 1}`, text: `${SAY[s.kind]} Day ${s.day}` }} />,
        )}
        <CoachLine day={n} text={myLast?.kind === 'heard_back' ? 'Nice. Reply within a day and keep this chat posted.' : myLast?.kind === 'rejected' ? 'Their loss. Add the next one.' : `Day ${n}. ${c.text}`} />
        {!myLast?.kind.startsWith('heard') && myLast?.kind !== 'rejected' && c.followUp && <button onClick={() => copy(followUpText(job), 'Follow-up copied')} className={`${btnSecondary} ml-10`}>Copy follow-up</button>}
      </div>

      <div className="mt-6 grid grid-cols-3 gap-2">
        {(['heard_back', 'rejected', 'still_nothing'] as SignalKind[]).map((k) => (
          <button key={k} disabled={sending} onClick={() => send(k)}
            className={`${k === 'heard_back' ? btnPrimary : btnSecondary} px-2 text-sm disabled:opacity-40`}>
            {k === 'heard_back' ? 'Heard back' : k === 'rejected' ? 'Rejected' : 'Still nothing'}
          </button>
        ))}
      </div>
      <button onClick={() => copy(roomUrl, 'Link copied')} className={`${btnSecondary} mt-2 w-full`}>Share chat</button>
      {msg && <p className="mt-2 font-mono text-xs text-muted">{msg}</p>}
      <div className="mt-6 flex justify-between font-mono text-xs text-muted">
        <button onClick={onBack} className="underline">My applications</button>
        {c.moveOn && <span>Moved on? Add the next one.</span>}
      </div>
    </div>
  )
}
