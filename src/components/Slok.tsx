import { useState } from 'react'
import { rpc, type SpelData } from '../lib/spel'
import { foutmelding } from '../lib/supabase'

interface Props { data: SpelData; spelerId?: string; ververs?: () => void }

/**
 * Wie als eerste het goede antwoord gaf op de laatst gesloten vraag, laat iemand drinken.
 * Niet bij inschattingsvragen: daar geldt de regel in Verst. De server controleert hetzelfde (geef_slok).
 */
export function Slok({ data, spelerId, ververs }: Props) {
  const [bezig, setBezig] = useState(false)
  const [fout, setFout] = useState('')
  const { spel, spelers } = data
  const nummer = spel.huidige_vraag - 1
  const vraag = data.vragen.find((v) => v.nummer === nummer)
  const antwoorden = data.antwoorden.filter((a) => a.nummer === nummer) // snelste eerst
  // Is de slok al gegeven, dan blijft dat zo, ook als de host daarna een antwoord anders beoordeelt.
  const beurt = antwoorden.find((a) => a.slok_voor) ?? antwoorden.find((a) => a.correct)
  const gever = spelers.find((s) => s.id === beurt?.player_id)
  const anderen = spelers.filter((s) => s.wacht_op && s.id !== gever?.id)
  if (!vraag || vraag.marge_van != null || !beurt || !gever) return null

  async function geef(speler: string) {
    setBezig(true)
    setFout('')
    try {
      await rpc('geef_slok', { p_game: spel.id, p_nummer: nummer, p_speler: speler })
    } catch (e) {
      setFout(foutmelding(e))
    }
    setBezig(false)
    ververs?.()
  }

  if (beurt.slok_voor) {
    const drinker = spelers.find((s) => s.id === beurt.slok_voor)
    const ik = drinker?.id === spelerId
    return (
      <section className={`kaart slok ${ik ? 'ik' : ''}`} role="status">
        <h2>{ik ? 'Neem een slok!' : `${drinker?.naam} moet een slok nemen`}</h2>
        <p>{gever.id === spelerId ? 'Jij was de snelste en deelde uit.' : `${gever.naam} was de snelste en koos ${ik ? 'jou' : drinker?.naam}.`}</p>
      </section>
    )
  }
  if (!anderen.length) return null
  if (gever.id !== spelerId)
    return (
      <section className="kaart slok" role="status">
        <h2>{gever.naam} was de snelste</h2>
        <p>{gever.naam} kiest nu wie een slok moet nemen.</p>
      </section>
    )
  return (
    <section className="kaart slok ik">
      <div role="status">
        <h2>Jij was de snelste: deel een slok uit!</h2>
        <p>Wie moet er drinken?</p>
      </div>
      <div className="keuzes">
        {anderen.map((s) => <button key={s.id} disabled={bezig} onClick={() => geef(s.id)}>{s.naam}</button>)}
      </div>
      {fout && <p className="balk" role="alert">{fout}</p>}
    </section>
  )
}
