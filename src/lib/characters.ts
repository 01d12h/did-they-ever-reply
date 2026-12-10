// Group-chat applicants: each bot gets one personality, its own face, and its own way of waiting.

export type Persona = 'refresher' | 'worrier' | 'optimist' | 'veteran' | 'nudger' | 'quitter'

export const PERSONAS: Record<Persona, { color: string; tag: string }> = {
  optimist: { color: '#F6C945', tag: 'the optimist' },
  refresher: { color: '#7FB3E6', tag: 'the refresher' },
  worrier: { color: '#C9A0DC', tag: 'the worrier' },
  veteran: { color: '#9BB89A', tag: 'the veteran' },
  nudger: { color: '#F29E7A', tag: 'the nudger' },
  quitter: { color: '#BDBDB5', tag: 'the quitter' },
}

const ORDER = Object.keys(PERSONAS) as Persona[]

export function personaOf(name: string): Persona {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return ORDER[h % ORDER.length]
}

// What each personality says while nobody replies (day, line).
export const PERSONA_LINES: [number, Persona, string][] = [
  [3, 'optimist', 'no news is good news!'],
  [6, 'refresher', 'refreshed my inbox 40 times today'],
  [12, 'worrier', 'did I spell their name wrong 😭'],
  [19, 'veteran', 'day 19. been here before.'],
  [27, 'nudger', 'sent a follow-up. it got left on read too.'],
  [40, 'quitter', "they reposted the job. I'm out."],
]

// Pick who says a line: someone with that personality if possible, else anyone.
export function speaker(persona: Persona, names: string[]) {
  return names.find((n) => personaOf(n) === persona) ?? names[0]
}
