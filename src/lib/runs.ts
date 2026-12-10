import { useEffect, useState } from 'react'
import { supabase, supabaseReady } from './supabase'
import { STAGES } from './sim'

export type RunRow = {
  id: string
  nickname: string
  job_title: string
  company: string
  stage_reached: number
  outcome: 'offer' | 'rejected' | 'ghosted' | 'moved_on'
  reply_day: number | null
  with_app: boolean
  end_day: number
  created_at: string
}

export type Stats = { runs: number; median: number | null; ghostedPct: number | null }

export async function ensureSession(): Promise<string | null> {
  if (!supabaseReady) return 'Supabase is not configured'
  const { data } = await supabase.auth.getSession()
  if (data.session) return null
  const { error } = await supabase.auth.signInAnonymously()
  return error ? error.message : null
}

export async function saveRun(row: Omit<RunRow, 'id' | 'created_at'> & { first_reply_day: number | null; followed_up: boolean }) {
  if (!supabaseReady) return 'not saved: Supabase is not configured'
  const { error } = await supabase.from('solo_runs').insert(row)
  return error ? `not saved: ${error.message}` : null
}

export async function fetchStats(company: string): Promise<{ stats: Stats | null; error: string | null }> {
  if (!supabaseReady) return { stats: null, error: 'offline' }
  const { data, error } = await supabase
    .from('company_reply_stats')
    .select('runs, median_first_reply_day, ghosted_pct')
    .eq('company', company)
    .maybeSingle()
  if (error) return { stats: null, error: error.message }
  if (!data) return { stats: { runs: 0, median: null, ghostedPct: null }, error: null }
  return { stats: { runs: data.runs, median: data.median_first_reply_day, ghostedPct: data.ghosted_pct }, error: null }
}

export function runLine(r: RunRow) {
  const stage = STAGES[Math.min(r.stage_reached + 1, 5)].label.toLowerCase()
  switch (r.outcome) {
    case 'offer': return `${r.nickname} got the offer · ${r.company}`
    case 'rejected': return `${r.nickname} got a rejection after ${stage}`
    case 'ghosted': return `${r.nickname} never heard back · waited ${r.end_day} days`
    case 'moved_on': return `${r.nickname} moved on at Day ${r.end_day} · with the app`
  }
}

// Latest runs + live inserts. Returns error text instead of silently showing an empty list.
export function useRunFeed(limit = 8) {
  const [rows, setRows] = useState<RunRow[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!supabaseReady) return
    let alive = true
    supabase
      .from('solo_runs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit) // cut-ok: feed shows only the latest few
      .then(({ data, error }) => {
        if (!alive) return
        if (error) setError(`Live feed error: ${error.message}`)
        else setRows(data as RunRow[])
      })
    const ch = supabase
      .channel(`solo_runs_feed_${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'solo_runs' }, (p) => {
        setRows((prev) => [p.new as RunRow, ...prev].slice(0, limit)) // cut-ok: same limit as above
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setError(`Live feed ${status.toLowerCase()}`)
      })
    return () => {
      alive = false
      supabase.removeChannel(ch)
    }
  }, [limit])

  return { rows, error, offline: !supabaseReady }
}
