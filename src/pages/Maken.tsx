import { useEffect, useMemo, useState } from 'react'
import { parseVragen, splitsNummer, STANDAARD_PER_RONDE, toonMarge } from '../lib/parser'
import { mijnSpellen, punten, rpc, type Spel } from '../lib/spel'
import { foutmelding } from '../lib/supabase'

const SLEUTEL = 'quiz-concept'

function laadConcept(): { tekst: string; perRonde: number } {
  const leeg = { tekst: '', perRonde: STANDAARD_PER_RONDE }
  try {
    return { ...leeg, ...JSON.parse(localStorage.getItem(SLEUTEL) ?? '{}') }
  } catch {
    return leeg
  }
}

export function Maken() {
  const [concept, setConcept] = useState(laadConcept)
  const [bezig, setBezig] = useState(false)
  const [fout, setFout] = useState('')
  const [eerder, setEerder] = useState<Spel[]>([])

  useEffect(() => localStorage.setItem(SLEUTEL, JSON.stringify(concept)), [concept])
  useEffect(() => { mijnSpellen().then(setEerder, (e) => setFout(foutmelding(e))) }, [])
  const { vragen, rondes, fouten } = useMemo(() => parseVragen(concept.tekst, concept.perRonde), [concept])
  const eigenKoppen = /^\s*#/m.test(concept.tekst)

  async function maak() {
    setBezig(true)
    setFout('')
    try {
      const spel = await rpc<Spel>('maak_spel', {
        p_rondes: rondes.map((r) => ({
          naam: r.naam,
          stemmen: r.stemmen,
          punten: r.punten,
          vragen: r.vragen.map(({ vraag, antwoorden, marge }) => ({ vraag, antwoorden, marge })),
        })),
      })
      // Een database met een ouder schema.sql negeert de punten zonder iets te melden.
      if (rondes.some((r, i) => r.punten !== spel.rondes[i].punten))
        throw new Error('De database kent [2 punten] nog niet. Voer schema.sql opnieuw uit in Supabase en probeer het nog eens.')
      location.hash = `#/host/${spel.id}`
    } catch (e) {
      setFout(foutmelding(e))
      setBezig(false)
    }
  }

  return (
    <main className="maken">
      <header>
        <h1>Nieuwe quiz</h1>
        <p>De app kijkt na met deze lijst. Op hun telefoon zien je vrienden de vraag, niet het antwoord.</p>
      </header>

      <section className="kaart">
        <label htmlFor="vragen">Vragen en antwoorden</label>
        <p className="hulp" id="uitleg">
          Eén per regel, in de volgorde van je PowerPoint: <code>vraag ; antwoord</code>. Begint een vraag met een eigen nummer, zoals <code>2.1</code>, dan toont de app dat nummer. Meer goede antwoorden? Zet er <code>/</code> tussen.
          Bij een inschattingsvraag zet je de marge erachter: <code>99% [95-100]</code> keurt alles van 95 t/m 100 goed.
          Een regel als <code># Muziek</code> begint een nieuwe ronde. Met <code># Muziek [2 punten]</code> levert elk goed antwoord in die ronde 2 punten op.
          Laten stemmen op elkaar? Zet <code>[stemmen]</code> achter de naam van de ronde en typ daaronder alleen de vragen, zonder antwoord.
        </p>
        <textarea
          id="vragen" aria-describedby="uitleg" rows={14} spellCheck={false}
          placeholder={'Hoofdstad van Frankrijk ; Parijs / Paris\nHoeveel poten heeft een spin? ; 8\nHoeveel procent van de aarde is water? ; 71% [65-75]\n# Who’s most likely to [stemmen]\nWie komt altijd te laat?'}
          value={concept.tekst}
          onChange={(e) => setConcept({ ...concept, tekst: e.target.value })}
        />
      </section>

      <section className="kaart">
        <div className="kop">
          <h2>{vragen.length} {vragen.length === 1 ? 'vraag' : 'vragen'}</h2>
          {!eigenKoppen && (
            <label className="rij">
              Vragen per ronde
              <select value={concept.perRonde} onChange={(e) => setConcept({ ...concept, perRonde: Number(e.target.value) })}>
                {[3, 5, 6, 8, 10, 15, 20, 30].map((n) => <option key={n}>{n}</option>)}
              </select>
            </label>
          )}
        </div>

        {fouten.length > 0 && (
          <div className="fouten" role="status">
            <strong>
              {fouten.length === 1 ? '1 regel klopt niet en doet niet mee' : `${fouten.length} regels kloppen niet en doen niet mee`}
            </strong>
            <ul>
              {fouten.map((f) => <li key={f.regel}>Regel {f.regel}: {f.melding} <q>{f.tekst.slice(0, 60)}</q></li>)}
            </ul>
          </div>
        )}

        {vragen.length === 0 && <p className="hulp">Je rondes verschijnen hier zodra je vragen plakt.</p>}
        {rondes.map((r, i) => {
          const nr = (v: (typeof vragen)[number]) => splitsNummer(v.vraag).eigen ?? vragen.indexOf(v) + 1
          const letOp = r.vragen.filter((v) => v.waarschuwing).length
          return (
            <details key={i} className="ronde">
              <summary>
                <b>{r.naam}</b>
                {r.stemmen && <span>stemronde</span>}
                {r.punten && <span>{punten(r.punten)} per goed antwoord</span>}
                <span>vraag {nr(r.vragen[0])}{r.vragen.length > 1 && ` t/m ${nr(r.vragen.at(-1)!)}`}</span>
                {letOp > 0 && <span className="let-op">{letOp} om te controleren</span>}
              </summary>
              <ol start={vragen.indexOf(r.vragen[0]) + 1}>
                {r.vragen.map((v) => (
                  <li key={v.regel} className={splitsNummer(v.vraag).eigen && 'eigen-nummer'}>
                    {v.vraag}
                    {!r.stemmen && <span className="goede">{v.antwoorden.map((a) => <span key={a}>{a}</span>)}{v.marge && <span>marge: {toonMarge(v.marge)}</span>}</span>}
                    {v.waarschuwing && <p className="let-op">Regel {v.regel}: {v.waarschuwing}</p>}
                  </li>
                ))}
              </ol>
            </details>
          )
        })}

        {fout && <p className="melding" role="alert">{fout}</p>}
        <button className="breed" disabled={!vragen.length || bezig} onClick={maak}>
          {bezig ? 'Quiz wordt gemaakt…' : 'Quiz klaarzetten'}
        </button>
      </section>

      {eerder.length > 0 && (
        <nav className="eerder">
          <h2>Eerder gemaakt</h2>
          {eerder.map((s) => (
            <a key={s.id} href={`#/host/${s.id}`}>
              {s.code} · {s.rondes.at(-1)?.tot} vragen · {new Date(s.aangemaakt_op).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}
              {s.status === 'klaar' && ' · afgelopen'}
            </a>
          ))}
        </nav>
      )}
    </main>
  )
}
