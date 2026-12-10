import { PERSONAS, type Persona } from '../lib/characters'

type Kind = Persona | 'recruiter' | 'coach'

// Round face, one personality each. Drawn in code, no image files.
export default function Blob({ kind, size = 32 }: { kind: Kind; size?: number }) {
  const fill = kind === 'recruiter' ? '#111111' : kind === 'coach' ? 'var(--color-accent)' : PERSONAS[kind].color
  const ink = kind === 'recruiter' || kind === 'coach' ? '#FFFFFF' : '#111111'
  const s = { stroke: ink, strokeWidth: 1.6, strokeLinecap: 'round' as const, fill: 'none' }
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className="shrink-0" aria-hidden>
      <circle cx="16" cy="16" r="15" fill={fill} stroke="#111111" strokeWidth="1.2" />
      {face(kind, ink, s)}
    </svg>
  )
}

function face(kind: Kind, ink: string, s: { stroke: string; strokeWidth: number; strokeLinecap: 'round'; fill: string }) {
  const dot = (x: number, y: number, r = 1.6) => <circle cx={x} cy={y} r={r} fill={ink} />
  switch (kind) {
    case 'optimist': // big grin
      return <>{dot(11, 13)}{dot(21, 13)}<path d="M9 18 Q16 26 23 18" {...s} /></>
    case 'refresher': // wide eyes, small o
      return <><circle cx="11" cy="13" r="3" fill="#fff" stroke={ink} />{dot(11, 13, 1.3)}<circle cx="21" cy="13" r="3" fill="#fff" stroke={ink} />{dot(21, 13, 1.3)}<circle cx="16" cy="21" r="1.8" {...s} /></>
    case 'worrier': // tilted brows, wavy mouth
      return <><path d="M8 9 L13 11 M24 9 L19 11" {...s} />{dot(11, 14)}{dot(21, 14)}<path d="M10 21 Q13 19 16 21 Q19 23 22 21" {...s} /></>
    case 'veteran': // half-closed eyes, flat mouth
      return <><path d="M8 13 H14 M18 13 H24" {...s} /><path d="M11 21 H21" {...s} /></>
    case 'nudger': // determined brows, open mouth
      return <><path d="M8 10 L13 12 M24 10 L19 12" {...s} />{dot(11, 14)}{dot(21, 14)}<ellipse cx="16" cy="21" rx="3" ry="2" fill={ink} /></>
    case 'quitter': // closed eyes, small frown
      return <><path d="M8 14 Q11 12 14 14 M18 14 Q21 12 24 14" {...s} /><path d="M12 22 Q16 19 20 22" {...s} /></>
    case 'recruiter': // sunglasses, straight face
      return <><rect x="7" y="11" width="8" height="4" rx="1" fill={ink} /><rect x="17" y="11" width="8" height="4" rx="1" fill={ink} /><path d="M15 13 H17" {...s} /><path d="M12 21 H20" {...s} /></>
    case 'coach': // calm smile
      return <>{dot(11, 13)}{dot(21, 13)}<path d="M11 19 Q16 23 21 19" {...s} /></>
  }
}
