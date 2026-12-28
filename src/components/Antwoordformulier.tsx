import { useRef, useState, type FormEvent } from 'react'
import { useAntwoorden } from '../lib/antwoorden'
import type { SpelData } from '../lib/spel'
import { vuurwerk } from '../lib/vuurwerk'

export function Antwoordformulier({ data, ververs }: { data: SpelData; ververs: () => void }) {
  const { spel, antwoorden } = data
  const ronde = spel.rondes[spel.huidige_ronde - 1]
  const nummers = Array.from({ length: ronde.tot - ronde.van + 1 }, (_, i) => ronde.van + i)
  const { teksten, zet, opslag } = useAntwoorden(
    spel.id, ronde, antwoorden.filter((a) => a.nummer >= ronde.van && a.nummer <= ronde.tot), ververs)
  const ingevuld = (n: number) => Boolean(teksten[n]?.trim())
  // Na herladen verder bij de eerste lege vraag; 0 = overzicht.
  const [nummer, setNummer] = useState(() => nummers.find((n) => !ingevuld(n)) ?? 0)
  const veld = useRef<HTMLInputElement>(null)
  const ingediend = useRef({ ...teksten })

  function naar(n: number) {
    setNummer(n > ronde.tot ? 0 : n)
    veld.current?.focus() // toetsenbord blijft open
    window.scrollTo(0, 0)
  }
  function verder(e: FormEvent) {
    e.preventDefault()
    // Alleen bij een nieuw of aangepast antwoord, niet bij doorbladeren.
    const tekst = teksten[nummer]?.trim() ?? ''
    if (tekst && tekst !== ingediend.current[nummer]?.trim()) vuurwerk()
    ingediend.current[nummer] = tekst
    naar(nummer + 1)
  }

  const status = {
    leeg: '', bezig: 'Opslaan…', opgeslagen: 'Opgeslagen',
    offline: 'Geen verbinding. Je antwoord staat op je telefoon en wordt vanzelf verstuurd.',
  }[opslag]

  if (nummer === 0) {
    const open = nummers.filter((n) => !ingevuld(n)).length
    return (
      <main className="telefoon">
        <p className="ronde-naam">{ronde.naam}</p>
        <h1>{open ? `Nog ${open} open` : 'Alles ingevuld'}</h1>
        <p>Tik op een vraag om je antwoord aan te passen. Dat kan tot de host de ronde sluit.</p>
        <ul className="overzicht">
          {nummers.map((n) => (
            <li key={n}>
              <button className={ingevuld(n) ? '' : 'open'} onClick={() => setNummer(n)}>
                <b>{n}</b><span>{teksten[n]?.trim() || 'Nog niet ingevuld'}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="status" role="status">{status}</p>
      </main>
    )
  }

  return (
    <main className="telefoon">
      <div className="boven">
        <p className="ronde-naam">{ronde.naam}</p>
        <button className="tekstknop" onClick={() => setNummer(0)}>Overzicht</button>
      </div>
      <progress aria-label="Voortgang" max={nummers.length} value={nummer - ronde.van + 1} />
      <form onSubmit={verder}>
        <label htmlFor="antwoord"><h1>Vraag {nummer}</h1></label>
        <input
          id="antwoord" ref={veld} autoFocus type="text" maxLength={200} placeholder="Jouw antwoord"
          autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="next"
          value={teksten[nummer] ?? ''} onChange={(e) => zet(nummer, e.target.value)}
        />
        <p className="status" role="status">{status}</p>
        <button onPointerDown={(e) => e.preventDefault()}>{nummer === ronde.tot ? 'Naar het overzicht' : 'Volgende vraag'}</button>
        {nummer > ronde.van && <button type="button" className="tweede" onPointerDown={(e) => e.preventDefault()} onClick={() => naar(nummer - 1)}>Vorige vraag</button>}
      </form>
    </main>
  )
}
