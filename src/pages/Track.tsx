// /track: track one real application. The posting link is the room key; people with the same link share signals.
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase, supabaseReady } from '../lib/supabase'
import { ensureSession } from '../lib/runs'
import { SIGNAL_LABEL, normalizePostingKey, postSignal, signalLine, useSignals, type Signal, type SignalKind } from '../lib/signals'

type Job = { key: string; url: string; company: string; title: string; applied: string }
const STORE = 'dtr_track'
const today = () => new Date().toLocaleDateString('en-CA') // yyyy-mm-dd, local

function daysSince(applied: string) {
  const a = new Date(`${applied}T00:00:00`).getTime()
  const n = Math.floor((Date.now() - a) / 86_400_000)
  return Math.min(365, Math.max(0, Number.isFinite(n) ? n : 0))
}

function coach(n: number, j: Job) {
  if (n < 7) return { text: `Day ${n}. Silence this early is normal. Nothing to do yet.`, followUp: false, moveOn: false }
  if (n < 14) return { text: `Day ${n}. ${j.company || 'They'} may still be reviewing. Give it until Day 14.`, followUp: false, moveOn: false }
  if (n < 21) return { text: `Day ${n}. Two weeks quiet. One short follow-up is fair now.`, followUp: true, moveOn: false }
  return { text: `Day ${n}. Three weeks quiet usually means no. Move on and keep an eye on this room.`, followUp: false, moveOn: true }
}

function followUpText(j: Job) {
  return `Hi! I applied for the ${j.title || 'role'} position${j.company ? ` at ${j.company}` : ''} and wanted to check in. I'm still very interested and happy to share anything else you need. Thanks!`
}

function loadSaved(): Job | null {
  try { return JSON.parse(localStorage.getItem(STORE) ?? 'null') } catch { return null }
}

export default function Track() {
  const [params, setParams] = useSearchParams()
  const shared = params.get('p')
  const [job, setJob] = useState<Job | null>(() => {
    const saved = loadSaved()
    if (shared) {
      if (saved?.key === shared) return saved
      return null
    }
    return saved
  })
  const [form, setForm] = useState({ url: '', company: params.get('c') ?? '', title: params.get('t') ?? '', applied: today() })
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => { ensureSession().then((e) => e && setErr(`Sign-in: ${e}`)) }, [])

  function save(e: React.FormEvent) {
    e.preventDefault()
    const key = shared ?? normalizePostingKey(form.url, form.company, form.title)
    if (!key || (!shared && !form.url.trim())) { setErr('Paste the job posting link.'); return }
    const j: Job = { key, url: form.url.trim(), company: form.company.trim(), title: form.title.trim(), applied: form.applied || today() }
    localStorage.setItem(STORE, JSON.stringify(j))
    setJob(j)
    setErr(null)
    setParams({ p: key, ...(j.title ? { t: j.title } : {}), ...(j.company ? { c: j.company } : {}) }, { replace: true })
  }

  const shell = (body: React.ReactNode) => (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col px-5 pb-10 pt-8 md:max-w-xl">
      <div className="flex items-baseline justify-between font-mono text-[11px] text-muted">
        <span>TRACK A REAL ONE</span>
        <Link to="/" className="underline">Solo run →</Link>
      </div>
      {err && <p className="mt-3 font-mono text-xs text-accent">{err}</p>}
      {body}
    </main>
  )

  if (!job) {
    const input = 'mt-1 w-full rounded-[4px] border border-ink bg-white px-3 py-3 text-base outline-none'
    return shell(
      <form onSubmit={save} className="mt-8">
        <h1 className="font-display text-[clamp(44px,13vw,72px)] leading-[0.92] tracking-[-0.04em]">Did they ever reply?</h1>
        <p className="mt-3 text-[15px] text-muted">
          {shared ? `Joining the room for ${params.get('t') || shared}. When did you apply?` : 'Paste the posting. Everyone who applied to the same link shares one quiet room.'}
        </p>
        {!shared && (
          <label className="mt-6 block font-mono text-xs text-muted">Job posting link
            <input required type="url" inputMode="url" placeholder="https://…" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} className={input} />
          </label>
        )}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="block font-mono text-xs text-muted">Company
            <input value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} maxLength={60} className={input} />
          </label>
          <label className="block font-mono text-xs text-muted">Role
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={80} className={input} />
          </label>
        </div>
        <label className="mt-4 block font-mono text-xs text-muted">Applied on
          <input type="date" max={today()} value={form.applied} onChange={(e) => setForm({ ...form, applied: e.target.value })} className={input} />
        </label>
        <button className="mt-6 w-full rounded-[4px] bg-accent py-4 text-lg font-semibold text-white">Open the room</button>
      </form>,
    )
  }

  return shell(<TrackRoom job={job} onReset={() => { localStorage.removeItem(STORE); setJob(null); setParams({}, { replace: true }) }} />)
}

function TrackRoom({ job, onReset }: { job: Job; onReset: () => void }) {
  const n = daysSince(job.applied)
  const c = coach(n, job)
  const { heardBack, error } = useSignals(job.key)
  const [history, setHistory] = useState<Signal[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [histErr, setHistErr] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!supabaseReady) return
    supabase.from('signals').select('*').eq('posting_key', job.key).order('created_at', { ascending: true }).limit(50) // cut-ok: room shows the latest 50
      .then(({ data, error }) => { if (error) setHistErr(`Signals error: ${error.message}`); else setHistory((h) => [...(data as Signal[]), ...h]) })
    // own subscription: includes my own posts from other tabs/devices (useSignals skips those)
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
  const people = new Set(all.map((s) => s.user_id)).size

  const roomUrl = `${window.location.origin}/track?${new URLSearchParams({ p: job.key, ...(job.title ? { t: job.title } : {}), ...(job.company ? { c: job.company } : {}) })}`

  async function copy(text: string, done: string) {
    try { await navigator.clipboard.writeText(text); setMsg(done) } catch { setMsg(`Copy failed. Select it: ${text}`) }
  }

  async function send(kind: SignalKind) {
    setSending(true)
    const e = await postSignal(job.key, kind, n)
    if (e) setMsg(e)
    else setMsg('Posted to the room.')
    setSending(false)
  }

  return (
    <>
      <div className="mt-6">
        <p className="font-mono text-xs text-muted">{job.company || 'Company'} · {job.title || 'Role'}</p>
        <p className="truncate font-mono text-[11px] text-muted">{job.url || job.key}</p>
        <h1 className="mt-3 font-display text-[clamp(56px,18vw,96px)] leading-[0.9] tracking-[-0.04em]">Day {n}</h1>
        <p className="font-mono text-sm">since you applied</p>
      </div>

      <div className="mt-6 flex flex-col items-end">
        <div className="max-w-[85%] rounded-[4px] border border-ink px-3 py-2 text-[15px]">Applied: {job.title || 'this role'}{job.company ? `, ${job.company}` : ''}</div>
        <div className="mt-1 font-mono text-[11px] text-muted">Delivered · Day 0</div>
      </div>

      <div className="mt-6 border-l-2 border-accent py-1 pl-3 text-[15px]">
        <span className="font-mono text-[11px] text-accent">COACH · DAY {n}</span> {c.text}
      </div>
      {c.followUp && (
        <div className="mt-3 rounded-[4px] border border-line bg-white p-3 text-[14px]">
          <p>{followUpText(job)}</p>
          <button onClick={() => copy(followUpText(job), 'Follow-up copied.')} className="mt-3 rounded-[4px] border border-ink px-3 py-2 font-mono text-xs">Copy follow-up</button>
        </div>
      )}
      {c.moveOn && (
        <button onClick={onReset} className="mt-3 w-full rounded-[4px] border border-ink py-3 font-semibold">Move on · track another</button>
      )}

      <section className="mt-10 border-t border-ink pt-4">
        <div className="flex items-baseline justify-between font-mono text-[11px]">
          <span>SAME-JOB SIGNALS</span>
          <span className="text-muted">{people} {people === 1 ? 'person' : 'people'} · {heardBack} heard back</span>
        </div>
        {(error || histErr) && <p className="mt-2 font-mono text-xs text-accent">{error || histErr}</p>}
        {all.length === 0 ? (
          <p className="mt-4 text-[15px] text-muted">No one else has posted for this job yet. Share the link.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {all.map((s) => (
              <li key={s.id} className={`text-center font-mono text-xs ${s.kind === 'heard_back' ? 'text-accent' : 'text-muted'}`}>— {signalLine(s.kind, s.day)} —</li>
            ))}
          </ul>
        )}
        <div className="mt-5 grid grid-cols-3 gap-2">
          {(['heard_back', 'rejected', 'still_nothing'] as SignalKind[]).map((k) => (
            <button key={k} disabled={sending} onClick={() => send(k)}
              className={`rounded-[4px] border px-2 py-3 font-mono text-xs disabled:opacity-40 ${k === 'heard_back' ? 'border-accent bg-accent text-white' : 'border-ink'}`}>
              {SIGNAL_LABEL[k]}
            </button>
          ))}
        </div>
        <button onClick={() => copy(roomUrl, 'Room link copied.')} className="mt-3 w-full rounded-[4px] border border-ink py-3 font-mono text-sm">Copy room link</button>
        {msg && <p className="mt-2 font-mono text-xs text-muted">{msg}</p>}
      </section>

      <button onClick={onReset} className="mt-8 self-start font-mono text-xs text-muted underline">Track a different job</button>
    </>
  )
}
