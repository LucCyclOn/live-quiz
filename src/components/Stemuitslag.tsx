import type { Speler, Vraagrij } from '../lib/spel'
import { telStemmen } from '../lib/stemmen'

const opsomming = (namen: string[]) =>
  namen.length < 2 ? namen.join('') : `${namen.slice(0, -1).join(', ')} en ${namen.at(-1)}`

/** Wie de meeste stemmen kreeg en dus moet drinken, met daaronder alle aantallen. Wie op wie stemde blijft geheim. */
export function Stemuitslag({ vraag, spelers, spelerId }: { vraag: Vraagrij; spelers: Speler[]; spelerId?: string }) {
  const lijst = telStemmen(vraag, spelers)
  const meeste = lijst[0]?.aantal ?? 0
  const top = lijst.filter((r) => r.aantal === meeste)
  const ik = top.some((r) => r.speler.id === spelerId)
  return (
    <section className="kaart stemuitslag" role="status">
      <p>{vraag.vraagtekst}</p>
      <h2>{!meeste ? 'Niemand heeft gestemd'
        : ik && top.length === 1 ? 'Jij kreeg de meeste stemmen: drinken!'
        : `${opsomming(top.map((r) => r.speler.naam))} ${top.length > 1 ? 'kregen de meeste stemmen en moeten' : 'kreeg de meeste stemmen en moet'} drinken`}</h2>
      <ul>
        {lijst.map(({ speler, aantal }) => (
          <li key={speler.id} className={aantal === meeste ? 'top' : ''}>
            <span>{speler.naam}{speler.id === spelerId && ' (jij)'}</span>
            <b>{aantal} {aantal === 1 ? 'stem' : 'stemmen'}</b>
            <i style={{ width: `${(aantal / meeste) * 100}%` }} />
          </li>
        ))}
      </ul>
    </section>
  )
}
