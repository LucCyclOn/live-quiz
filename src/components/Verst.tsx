import type { SpelData } from '../lib/spel'
import { verstErnaast } from '../lib/verst'

/** Wie er bij de laatst gesloten inschattingsvraag het verst naast zat. */
export function Verst({ data, spelerId }: { data: SpelData; spelerId?: string }) {
  const verst = verstErnaast(data.antwoorden.filter((a) => a.nummer === data.spel.huidige_vraag - 1))
  if (!verst.length) return null
  const naam = new Map(data.spelers.map((s) => [s.id, s.naam]))
  const ik = verst.some((a) => a.player_id === spelerId)
  return (
    <section className="kaart verst" role="status">
      <h2>{ik ? 'Jij zat er het verst naast: 3 slokken!' : 'Het verst ernaast: 3 slokken'}</h2>
      <ul>{verst.map((a) => <li key={a.id}><b>{naam.get(a.player_id)}</b> met {a.tekst}</li>)}</ul>
    </section>
  )
}
