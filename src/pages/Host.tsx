import { useState } from 'react'
import { Laden } from '../components/Laden'
import { Nakijken } from '../components/Nakijken'
import { Ranglijst } from '../components/Stand'
import { rpc, speelLink, useSpel } from '../lib/spel'
import { foutmelding } from '../lib/supabase'

/** Bediening op de laptop. Wat iedereen mag zien staat op het tv-scherm (Tv.tsx). */
export function Host({ gameId }: { gameId: string }) {
  const { data, fout, ververs } = useSpel(gameId)
  const [bezig, setBezig] = useState(false)
  const [actiefout, setActiefout] = useState('')
  const [gekopieerd, setGekopieerd] = useState(false)
  if (!data) return <Laden data={data} fout={fout} />

  const { spel, spelers, antwoorden } = data
  const ronde = spel.rondes[spel.huidige_ronde - 1]
  const volgende = spel.rondes[spel.huidige_ronde]

  async function doe(functie: string, extra: Record<string, unknown> = {}) {
    setBezig(true)
    setActiefout('')
    try {
      await rpc(functie, { p_game: gameId, ...extra })
      await ververs()
    } catch (e) {
      setActiefout(foutmelding(e))
    } finally {
      setBezig(false)
    }
  }
  const startVolgende = () => doe('start_ronde', { p_ronde: spel.huidige_ronde + 1 })

  async function kopieer() {
    try {
      await navigator.clipboard.writeText(speelLink(spel.code))
      setGekopieerd(true)
      setTimeout(() => setGekopieerd(false), 2000)
    } catch {
      setActiefout(`Kopiëren lukt niet in deze browser. De link is ${speelLink(spel.code)}`)
    }
  }

  return (
    <main className="bediening">
      <header>
        <div>
          <p>Bediening · code <b className="geel">{spel.code}</b></p>
          <h1>{{
            lobby: 'Wachten op spelers',
            ronde_actief: `${ronde?.naam} is bezig`,
            ronde_nakijken: `${ronde?.naam} nakijken`,
            ronde_klaar: `Uitslag na ${ronde?.naam}`,
            klaar: 'De quiz is afgelopen',
          }[spel.status]}</h1>
        </div>
        <a className="knop tweede" href={`#/tv/${gameId}`} target="_blank" rel="noreferrer">Open tv-scherm</a>
      </header>

      {(fout || actiefout) && <p className="balk" role="alert">{actiefout || fout}</p>}

      <div className="acties">
        {spel.status === 'lobby' && <>
          <button disabled={bezig || !spelers.length} onClick={startVolgende}>Start {volgende.naam}</button>
          <button className="tweede" onClick={kopieer}>{gekopieerd ? 'Link gekopieerd' : 'Kopieer link voor spelers'}</button>
        </>}
        {spel.status === 'ronde_actief' &&
          <button disabled={bezig} onClick={() => doe('sluit_ronde', { p_ronde: spel.huidige_ronde })}>Sluit de ronde</button>}
        {spel.status === 'ronde_nakijken' && <>
          <button disabled={bezig} onClick={() => doe('toon_uitslag')}>Toon de uitslag</button>
          <button className="tweede" disabled={bezig} onClick={() => doe('heropen_ronde')}>Ronde weer openen</button>
        </>}
        {spel.status === 'ronde_klaar' && (volgende
          ? <button disabled={bezig} onClick={startVolgende}>Start {volgende.naam}</button>
          : <button disabled={bezig} onClick={() => doe('rond_spel_af')}>Toon het podium</button>)}
        {spel.status === 'klaar' && <a className="knop" href="#/host">Nieuwe quiz maken</a>}
      </div>

      {spel.status === 'lobby' && (
        <section className="kaart">
          <h2>{spelers.length} {spelers.length === 1 ? 'speler' : 'spelers'}</h2>
          {spelers.length
            ? <ul className="namen">{spelers.map((s) => <li key={s.id}>{s.naam}</li>)}</ul>
            : <p className="hulp">Zet het tv-scherm op de tv. Je vrienden scannen de QR-code of typen de spelcode.</p>}
        </section>
      )}

      {spel.status === 'ronde_actief' && (
        <section className="kaart">
          <h2>Ingevulde antwoorden</h2>
          <p className="hulp">Ga nu naar je PowerPoint, vraag {ronde.van} t/m {ronde.tot}. Sluit de ronde als iedereen klaar is.</p>
          <ul className="voortgang">
            {spelers.map((s) => {
              const totaal = ronde.tot - ronde.van + 1
              const n = antwoorden.filter((a) => a.player_id === s.id && a.tekst).length
              return <li key={s.id}><span>{s.naam}</span><progress aria-label={s.naam} max={totaal} value={n} /><b>{n} van {totaal}</b></li>
            })}
          </ul>
        </section>
      )}

      {(spel.status === 'ronde_klaar' || spel.status === 'klaar') &&
        <section className="kaart"><h2>Stand</h2><Ranglijst spelers={spelers} /></section>}

      {['ronde_nakijken', 'ronde_klaar', 'klaar'].includes(spel.status) &&
        <Nakijken key={spel.huidige_ronde} data={data} bezig={bezig}
          beoordeel={(ids, correct) => doe('beoordeel', { p_answers: ids, p_correct: correct })} />}
    </main>
  )
}
