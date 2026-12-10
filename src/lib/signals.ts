import { useEffect, useState } from 'react'
import { supabase, supabaseReady } from './supabase'

export type SignalKind = 'heard_back' | 'rejected' | 'still_nothing'
export type Signal = { id: string; posting_key: string; user_id: string; kind: SignalKind; day: number; created_at: string }

export const SIGNAL_LABEL: Record<SignalKind, string> = {
  heard_back: 'I heard back',
  rejected: 'Rejected',
  still_nothing: 'Still nothing',
}

export function signalLine(kind: SignalKind, day: number) {
  if (kind === 'heard_back') return `Someone heard back · Day ${day}`
  if (kind === 'rejected') return `Someone got a rejection · Day ${day}`
  return `Someone is still waiting · Day ${day}`
}

export function normalizePostingKey(url: string, company: string, title: string) {
  const u = url.trim().toLowerCase()
  if (u) {
    const li = u.match(/linkedin\.com\/jobs\/view\/(\d+)/)
    if (li) return `linkedin.com/jobs/view/${li[1]}`
    return u.replace(/[?#].*$/, '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '')
  }
  return `${company}|${title}`.toLowerCase().replace(/\s+/g, ' ').trim()
}

export async function postSignal(posting_key: string, kind: SignalKind, day: number) {
  if (!supabaseReady) return 'not sent: Supabase is not configured'
  const { error } = await supabase.from('signals').insert({ posting_key, kind, day })
  return error ? `not sent: ${error.message}` : null
}

// Heard-back count for one posting + live signals from other people.
export function useSignals(postingKey: string) {
  const [heardBack, setHeardBack] = useState(0)
  const [live, setLive] = useState<Signal[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!supabaseReady) return
    let alive = true
    let me: string | null = null
    setLive([])
    supabase.auth.getSession().then(({ data }) => { me = data.session?.user.id ?? null })
    supabase
      .from('signals')
      .select('id', { count: 'exact', head: true })
      .eq('posting_key', postingKey)
      .eq('kind', 'heard_back')
      .then(({ count, error }) => {
        if (!alive) return
        if (error) setError(`Signals error: ${error.message}`)
        else setHeardBack(count ?? 0)
      })
    const ch = supabase
      .channel(`signals_${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'signals' }, (p) => {
        const s = p.new as Signal
        if (s.posting_key !== postingKey) return
        if (s.kind === 'heard_back') setHeardBack((n) => n + 1)
        if (s.user_id !== me) setLive((prev) => [...prev, s])
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setError(`Signals ${status.toLowerCase()}`)
      })
    return () => {
      alive = false
      supabase.removeChannel(ch)
    }
  }, [postingKey])

  return { heardBack, live, error }
}
