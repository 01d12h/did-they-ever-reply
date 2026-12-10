// Live room round: one shared fake job, the host advances stages, everyone watches in realtime.
import { useCallback, useEffect, useRef, useState } from 'react'
import confetti from 'canvas-confetti'
import { supabase, supabaseReady } from './supabase'
import { ensureSession } from './runs'

export type Round = {
  id: string
  job_title: string
  company: string
  stage: number
  day: number
  status: 'recruiting' | 'running' | 'done'
  next_at: string | null
  created_at: string
}

export type Application = {
  id: string
  round_id: string
  user_id: string | null
  nickname: string
  stage_reached: number
  outcome: 'active' | 'rejected' | 'ghosted' | 'offer' | 'moved_on'
  is_bot: boolean
  updated_at: string
}

export type RoomEvent = { type: 'advance'; stage: number; names: string[] } | { type: 'offer'; name: string } | { type: 'new_round'; title: string }

export const ROOM_STAGES = ['Applied', 'Recruiter screen', '1st interview', '2nd interview', 'Final round', 'Offer', 'Closed'] as const

export const ROOM_JOBS = [
  { title: 'Junior Vibe Coder', company: 'Builder Day Inc.' },
  { title: 'AI Marketing Coordinator', company: 'Maple Labs' },
  { title: 'Product Designer', company: 'TTC (not really)' },
  { title: 'Growth Associate', company: 'Northbound Health' },
]

export function fire(big = false) {
  confetti({ particleCount: big ? 260 : 80, spread: big ? 120 : 60, origin: { y: big ? 0.5 : 0.7 }, colors: ['#FF4D2E', '#111111'] })
  if (big) setTimeout(() => confetti({ particleCount: 160, spread: 160, origin: { y: 0.4 }, colors: ['#FF4D2E', '#111111'] }), 350)
}

// How many people reached each stage (0..5).
export function funnel(apps: Application[]) {
  return [0, 1, 2, 3, 4, 5].map((s) => apps.filter((a) => a.stage_reached >= s).length)
}

export function secondsLeft(next_at: string | null, now: number) {
  if (!next_at) return null
  return Math.max(0, Math.round((new Date(next_at).getTime() - now) / 1000))
}

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

// Latest round + its applications + "room" channel (broadcast + presence).
export function useRoom(presenceName: string, onEvent?: (e: RoomEvent) => void) {
  const [round, setRound] = useState<Round | null>(null)
  const [apps, setApps] = useState<Application[]>([])
  const [error, setError] = useState<string | null>(supabaseReady ? null : 'Supabase is not configured')
  const [userId, setUserId] = useState<string | null>(null)
  const [here, setHere] = useState<string[]>([])
  const roomRef = useRef<ReturnType<typeof supabase.channel> | null>(null)
  const eventRef = useRef(onEvent)
  useEffect(() => { eventRef.current = onEvent }, [onEvent])
  const roundIdRef = useRef<string | null>(null)

  const loadApps = useCallback(async (roundId: string) => {
    const { data, error } = await supabase.from('applications').select('*').eq('round_id', roundId)
    if (error) setError(`Applicants: ${error.message}`)
    else setApps(data as Application[])
  }, [])

  const loadRound = useCallback(async () => {
    const { data, error } = await supabase.from('rounds').select('*').order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (error) { setError(`Round: ${error.message}`); return }
    const r = data as Round | null
    setRound(r)
    roundIdRef.current = r?.id ?? null
    if (r) await loadApps(r.id)
    else setApps([])
  }, [loadApps])

  useEffect(() => {
    if (!supabaseReady) return
    let alive = true
    const tag = Math.random().toString(36).slice(2)
    let db: ReturnType<typeof supabase.channel> | null = null
    let room: ReturnType<typeof supabase.channel> | null = null

    ensureSession().then(async (err) => {
      if (!alive) return
      if (err) { setError(`Sign-in: ${err}`); return }
      const { data } = await supabase.auth.getUser()
      const uid = data.user?.id ?? null
      setUserId(uid)
      await loadRound()
      if (!alive) return

      db = supabase
        .channel(`room_db_${tag}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'rounds' }, (p) => {
          const r = p.new as Round
          if (!r?.id) return
          if (r.id === roundIdRef.current) setRound(r)
          else if (p.eventType === 'INSERT') { roundIdRef.current = r.id; setRound(r); setApps([]); loadApps(r.id) }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'applications' }, (p) => {
          const a = p.new as Application
          if (!a?.id || a.round_id !== roundIdRef.current) return
          setApps((prev) => {
            const i = prev.findIndex((x) => x.id === a.id)
            if (i === -1) return [...prev, a]
            const next = prev.slice()
            next[i] = a
            return next
          })
        })
        .subscribe((s) => { if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') setError(`Live updates ${s.toLowerCase()}`) })

      room = supabase.channel('room', { config: { presence: { key: uid ?? tag }, broadcast: { self: true } } })
      room
        .on('broadcast', { event: 'room' }, ({ payload }) => eventRef.current?.(payload as RoomEvent))
        .on('presence', { event: 'sync' }, () => {
          const st = room!.presenceState<{ name: string }>()
          setHere(Object.values(st).map((v) => v[0]?.name ?? '?'))
        })
        .subscribe(async (s) => {
          if (s === 'SUBSCRIBED') await room!.track({ name: presenceName || 'guest' })
          if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') setError(`Room channel ${s.toLowerCase()}`)
        })
      roomRef.current = room
    })

    return () => {
      alive = false
      if (db) supabase.removeChannel(db)
      if (room) supabase.removeChannel(room)
      roomRef.current = null
    }
  }, [presenceName, loadRound, loadApps])

  const send = useCallback(async (e: RoomEvent) => {
    const ch = roomRef.current
    if (!ch) return 'Room channel not ready'
    const r = await ch.send({ type: 'broadcast', event: 'room', payload: e })
    return r === 'ok' ? null : `Broadcast ${r}`
  }, [])

  return { round, apps, error, setError, userId, here, send, reload: loadRound }
}
