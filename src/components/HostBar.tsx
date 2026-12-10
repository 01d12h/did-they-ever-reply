// Host controls on /screen: New round, Next stage, Auto. Only shows buttons if the signed-in user is in public.hosts.
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { ROOM_JOBS, ROOM_STAGES, fire, type Round, type RoomEvent } from '../lib/room'

const RECRUIT_S = 180
const STAGE_S = 120
const REST_MS = 60_000

type Props = {
  round: Round | null
  userId: string | null
  send: (e: RoomEvent) => Promise<string | null>
}

export default function HostBar({ round, userId, send }: Props) {
  const [isHost, setIsHost] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [bots, setBots] = useState(true)
  const [auto, setAuto] = useState(false)
  const busyRef = useRef(false)
  const doneAt = useRef<number | null>(null)
  const jobIdx = useRef(0)

  useEffect(() => {
    if (!userId) return
    supabase.rpc('is_host').then(({ data, error }) => {
      if (error) { setErr(`is_host: ${error.message}`); setIsHost(false) }
      else setIsHost(Boolean(data))
    })
  }, [userId])

  async function newRound() {
    if (busyRef.current) return
    busyRef.current = true; setBusy(true); setErr(null)
    const job = ROOM_JOBS[jobIdx.current % ROOM_JOBS.length]
    jobIdx.current += 1
    const { error } = await supabase.rpc('new_round', {
      p_title: job.title, p_company: job.company, p_bots: bots ? 11 : 0, p_next_in: auto ? RECRUIT_S : null,
    })
    if (error) setErr(`New round: ${error.message}`)
    else {
      doneAt.current = null
      const e = await send({ type: 'new_round', title: job.title })
      if (e) setErr(e)
    }
    busyRef.current = false; setBusy(false)
  }

  async function nextStage() {
    if (!round || round.status === 'done' || busyRef.current) return
    busyRef.current = true; setBusy(true); setErr(null)
    const stage = round.stage + 1
    const { data, error } = await supabase.rpc('advance_stage', { p_round: round.id, p_next_in: auto ? STAGE_S : null })
    if (error) setErr(`Next stage: ${error.message}`)
    else {
      const names = (data as string[] | null) ?? []
      const e = stage === 5 && names[0]
        ? await send({ type: 'offer', name: names[0] })
        : await send({ type: 'advance', stage, names })
      if (e) setErr(e)
      fire(stage === 5)
    }
    busyRef.current = false; setBusy(false)
  }

  // Auto mode: this laptop is the engine. Phones only subscribe.
  useEffect(() => {
    if (!auto || !isHost) return
    const t = setInterval(() => {
      if (busyRef.current) return
      if (!round) { newRound(); return }
      if (round.status === 'done') {
        doneAt.current ??= Date.now()
        if (Date.now() - doneAt.current >= REST_MS) newRound()
        return
      }
      if (!round.next_at) { nextStage(); return } // auto just switched on: start the clock now
      if (Date.now() >= new Date(round.next_at).getTime()) nextStage()
    }, 1000)
    return () => clearInterval(t)
  })

  if (isHost === null) return null
  if (!isHost) {
    return <p className="font-mono text-[11px] text-line">host id: {userId}{err ? ` · ${err}` : ''}</p>
  }

  const stageLabel = round ? (round.status === 'done' ? 'Closed' : ROOM_STAGES[Math.min(round.stage + 1, 6)]) : ''
  const btn = 'rounded-[4px] border px-4 py-2 font-mono text-sm disabled:opacity-40'

  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-ink pt-4">
      <span className="font-mono text-xs text-muted">HOST</span>
      <button onClick={newRound} disabled={busy} className={`${btn} border-ink`}>New round</button>
      <button onClick={nextStage} disabled={busy || !round || round.status === 'done'} className={`${btn} border-accent bg-accent text-white`}>
        Next stage{round && round.status !== 'done' ? ` → ${stageLabel}` : ''}
      </button>
      <button onClick={() => setAuto((a) => !a)} className={`${btn} ${auto ? 'border-ink bg-ink text-white' : 'border-ink'}`}>
        Auto {auto ? '⏸' : '▶'}
      </button>
      <label className="flex items-center gap-2 font-mono text-xs text-muted">
        <input type="checkbox" checked={bots} onChange={(e) => setBots(e.target.checked)} /> +11 bots
      </label>
      {err && <span className="font-mono text-xs text-accent">{err}</span>}
    </div>
  )
}
