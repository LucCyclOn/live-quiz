import { apparaat } from './omgeving'
import type { Filter } from './server'

/** Neemt in de demo de plaats in van src/lib/supabase.ts en praat met de demopagina in plaats van met internet. */
type Uitkomst = { data: any; error: { message: string; code?: string } | null }

const wachtend = new Map<number, (u: Uitkomst) => void>()
const seintjes = new Set<() => void>()
let teller = 0

window.addEventListener('message', (e) => {
  if (e.source !== parent) return
  if (e.data.soort === 'wijziging') seintjes.forEach((f) => f())
  if (e.data.soort === 'antwoord') {
    wachtend.get(e.data.id)?.(e.data.uitkomst)
    wachtend.delete(e.data.id)
  }
})

const vraag = (bericht: object) => new Promise<Uitkomst>((klaar) => {
  wachtend.set(++teller, klaar)
  parent.postMessage({ ...bericht, id: teller, user: apparaat.user }, '*')
})

function van(tabel: string) {
  const filters: Filter[] = []
  const zet = (op: Filter['op']) => (kolom: string, waarde: unknown) => { filters.push({ kolom, op, waarde }); return q }
  // De demo geeft rijen al in de goede volgorde terug en stuurt altijd alle kolommen.
  const q = {
    select: () => q, order: () => q, limit: () => q,
    eq: zet('eq'), gte: zet('gte'), lte: zet('lte'),
    then: (goed: (u: Uitkomst) => unknown, fout?: (e: unknown) => unknown) =>
      vraag({ soort: 'lees', tabel, filters }).then(goed, fout),
  }
  return q
}

function kanaal() {
  let f = () => {}
  const k = {
    on: (_soort: string, _filter: object, seintje: () => void) => { f = seintje; return k },
    subscribe: (status: (s: string) => void) => { seintjes.add(f); status('SUBSCRIBED'); return k },
    stop: () => { seintjes.delete(f) },
  }
  return k
}

export const isIngesteld = true
export const meldAan = () => Promise.resolve()
export const foutmelding = (e: unknown) =>
  (e as { message?: string } | null)?.message || 'Er ging iets mis. Probeer het opnieuw.'
export const supabase = {
  rpc: (functie: string, args: object) => vraag({ soort: 'rpc', functie, args }),
  from: van,
  channel: kanaal,
  removeChannel: (k: ReturnType<typeof kanaal>) => k.stop(),
  auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: apparaat.user } } } }) },
}
