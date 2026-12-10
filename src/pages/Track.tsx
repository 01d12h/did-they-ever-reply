// /track: track one real application. The room key is company + role, so the same job from any job board lands in one chat.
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

const titleCase = (slug: string) =>
  decodeURIComponent(slug).replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase())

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
  try {
    const j = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Job | null
    return j && j.key === roomKey(j.company, j.title) ? j : null // drop rooms saved under the old link-based key
  } catch { return null }
}

export default function Track() {
  const [params, setParams] = useSearchParams()
  const sharedC = params.get('c') ?? ''
  const sharedT = params.get('t') ?? ''
  const shared = sharedC && sharedT ? roomKey(sharedC, sharedT) : null
  const [job, setJob] = useState<Job | null>(() => {
    const saved = loadSaved()
    if (shared) return saved?.key === shared ? saved : null
    return saved
  })
  const [form, setForm] = useState({ url: '', company: sharedC, title: sharedT, applied: today() })
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => { ensureSession().then((e) => e && setErr(`Sign-in: ${e}`)) }, [])

  function onUrl(url: string) {
    const g = guessFromUrl(url)
    setForm((f) => ({ ...f, url, company: g.company || f.company, title: g.title || f.title }))
  }

  function save(e: React.FormEvent) {
    e.preventDefault()
    const company = form.company.trim()
    const title = form.title.trim()
    if (!normName(company) || !normName(title)) { setErr('Add the company and the role. That is what puts you in the right chat.'); return }
    const j: Job = { key: roomKey(company, title), url: form.url.trim(), company, title, applied: form.applied || today() }
    localStorage.setItem(STORE, JSON.stringify(j))
    setJob(j)
    setErr(null)
    setParams({ c: company, t: title }, { replace: true })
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
    const input = 'mt-1 w-full rounded-[4px] border border-ink bg-white px-3 py-3 text-base text-ink outline-none'
    return shell(
      <form onSubmit={save} className="mt-8">
        <h1 className="font-display text-[clamp(44px,13vw,72px)] leading-[0.92] tracking-[-0.04em]">Did they ever reply?</h1>
        <p className="mt-3 text-[15px] text-muted">
          {shared ? `Joining the chat for ${sharedT} at ${sharedC}. When did you apply?` : 'Paste the job link from anywhere. Everyone who applied to the same job shares one quiet chat.'}
        </p>
        <label className="mt-6 block font-mono text-xs text-muted">Job posting link{shared ? ' (optional)' : ''}
          <input type="url" inputMode="url" placeholder="https://…" value={form.url} onChange={(e) => onUrl(e.target.value)} className={input} />
        </label>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="block font-mono text-xs text-muted">Company
            <input required value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} maxLength={60} className={input} />
          </label>
          <label className="block font-mono text-xs text-muted">Role
            <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={80} className={input} />
          </label>
        </div>
        <label className="mt-4 block font-mono text-xs text-muted">Applied on
          <input type="date" max={today()} value={form.applied} onChange={(e) => setForm({ ...form, applied: e.target.value })} className={input} />
        </label>
        <button className="mt-6 w-full rounded-[4px] bg-accent py-4 text-lg font-semibold text-white">Join this job's chat</button>
        <p className="mt-3 font-mono text-[11px] text-muted">Matched by company + role, so LinkedIn and Indeed links for the same job land in one chat.</p>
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

  const roomUrl = `${window.location.origin}/track?${new URLSearchParams({ c: job.company, t: job.title })}`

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
        <p className="text-[15px] font-semibold">{job.company} · {job.title}</p>
        <p className="font-mono text-[11px] text-muted">{people} {people === 1 ? 'person has' : 'people have'} posted here · {heardBack} heard back</p>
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
