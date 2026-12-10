import Blob from './Blob'
import { PERSONAS, personaOf, type Persona } from '../lib/characters'

// Group-chat pieces shared by the demo (/) and real tracking (/track).
export type Line = { kind: 'me' | 'them' | 'system' | 'coach' | 'bot'; day: number; text: string; who?: string }

export function Avatar({ label, tone }: { label: string; tone: 'ink' | 'accent' | 'line' }) {
  const bg = tone === 'ink' ? 'bg-ink text-paper' : tone === 'accent' ? 'bg-accent text-white' : 'bg-line text-ink'
  return (
    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full font-mono text-[11px] font-semibold uppercase ${bg}`}>
      {label.slice(0, 2)}
    </span>
  )
}

export function Bubble({ line }: { line: Line }) {
  if (line.kind === 'me')
    return (
      <div className="flex justify-end gap-2">
        <div className="max-w-[78%] rounded-2xl rounded-br-sm bg-accent px-3 py-2 text-[15px] text-white">{line.text}</div>
        <Blob kind={myFace()} />
      </div>
    )
  if (line.kind === 'system') return <SignalLine text={line.text} />
  const who = line.kind === 'them' ? 'Recruiter' : line.kind === 'coach' ? 'Coach' : (line.who ?? '')
  const kind = line.kind === 'them' ? 'recruiter' : line.kind === 'coach' ? 'coach' : personaOf(who)
  return (
    <div className="flex gap-2">
      <Blob kind={kind} />
      <div className="min-w-0 flex-1">
        <div className={`mb-0.5 text-[11px] ${line.kind === 'coach' ? 'text-accent' : 'text-muted'}`}>
          {who}
          {line.kind === 'bot' && <span className="opacity-70"> · {PERSONAS[personaOf(who)].tag}</span>}
        </div>
        <div className={`inline-block max-w-[85%] rounded-2xl rounded-tl-sm px-3 py-2 text-[15px] ${line.kind === 'coach' ? 'border border-accent' : 'bg-line/60'}`}>
          {line.text}
        </div>
      </div>
    </div>
  )
}

export function CoachLine({ text, day = 0 }: { text: string; day?: number }) {
  return <Bubble line={{ kind: 'coach', day, text }} />
}

export function SignalLine({ text }: { text: string }) {
  return (
    <div className="text-center">
      <span className="rounded-full bg-line/60 px-3 py-1 font-mono text-[11px] text-muted">{text}</span>
    </div>
  )
}

// The player's chosen face, shared by the demo and /track.
export function myFace(): Persona {
  const f = localStorage.getItem('dtr_face') as Persona | null
  return f && f in PERSONAS ? f : 'optimist'
}

export function FacePicker({ value, onChange, size = 40 }: { value: Persona; onChange: (p: Persona) => void; size?: number }) {
  return (
    <div>
    <p className="mb-1 font-mono text-[11px] text-muted">Pick your face · <span className="text-ink">{PERSONAS[value].tag}</span></p>
    <div className="flex gap-2" role="radiogroup" aria-label="Pick your face">
      {(Object.keys(PERSONAS) as Persona[]).map((p) => (
        <button
          key={p}
          type="button"
          role="radio"
          aria-checked={value === p}
          aria-label={PERSONAS[p].tag}
          onClick={() => {
            localStorage.setItem('dtr_face', p)
            onChange(p)
          }}
          className={`grid min-h-11 min-w-11 place-items-center rounded-full ${value === p ? 'ring-2 ring-ink' : ''}`}
        >
          <Blob kind={p} size={size} />
        </button>
      ))}
    </div>
    </div>
  )
}
