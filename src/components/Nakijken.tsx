import { useRef, useState } from 'react'
import { metNummer } from '../lib/parser'
import { margeVan, type Antwoord, type SpelData } from '../lib/spel'

interface Props {
  data: SpelData
  beoordeel: (ids: string[], correct: boolean) => void
  bezig: boolean
}

/** Antwoorden per vraag. Gelijke antwoorden staan bij elkaar en beoordeel je in één keer. */
export function Nakijken({ data, beoordeel, bezig }: Props) {
  const dicht = data.vragen.filter((v) => v.nummer < data.spel.huidige_vraag)
  // Wat ooit fout stond blijft in beeld, ook nadat je het goedkeurt.
  const teDoen = useRef(new Set<number>()).current
  for (const a of data.antwoorden) if (a.tekst && a.correct === false) teDoen.add(a.nummer)
  const [alles, setAlles] = useState(false)
  const naam = new Map(data.spelers.map((s) => [s.id, s.naam]))
  const vragen = dicht.filter((v) => alles || teDoen.has(v.nummer)).reverse() // nieuwste bovenaan

  return (
    <section className="kaart">
      <div className="kop">
        <h2>Antwoorden controleren</h2>
        <label className="rij">
          <input type="checkbox" checked={alles} onChange={(e) => setAlles(e.target.checked)} />
          Toon alle gesloten vragen
        </label>
      </div>
      <p className="hulp">Spelers zien meteen goed of fout. Keur je iets alsnog goed, dan verandert dat ook op hun telefoon.</p>
      {!vragen.length && <p className="hulp">Nog geen foute antwoorden in deze ronde.</p>}
      {vragen.map((v) => {
        const groepen = new Map<string, Antwoord[]>()
        for (const a of data.antwoorden)
          if (a.nummer === v.nummer && a.tekst) {
            const k = a.tekst.toLowerCase()
            groepen.set(k, [...(groepen.get(k) ?? []), a])
          }
        return (
          <article key={v.nummer} className="controle">
            <h3>{metNummer(v.nummer, v.vraagtekst)}</h3>
            <p className="hulp">Goed: {v.antwoorden.join(' / ')}{margeVan(v) && ` (marge: ${margeVan(v)})`}</p>
            {!groepen.size && <p className="hulp">Niemand heeft geantwoord.</p>}
            <ul>
              {[...groepen.values()].map((g) => {
                const goed = Boolean(g[0].correct)
                return (
                  <li key={g[0].tekst.toLowerCase()} className={goed ? 'goed' : 'fout'}>
                    <span><b>{g[0].tekst}</b><small>{g.map((a) => naam.get(a.player_id)).join(', ')}</small></span>
                    <span className="oordeel">{goed ? '✓ Goed' : '✗ Fout'}</span>
                    <button className="klein" disabled={bezig} onClick={() => beoordeel(g.map((a) => a.id), !goed)}>
                      {goed ? 'Afkeuren' : 'Goedkeuren'}
                    </button>
                  </li>
                )
              })}
            </ul>
          </article>
        )
      })}
    </section>
  )
}
