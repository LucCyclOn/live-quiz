import { useState } from 'react'
import { Laden } from '../components/Laden'
import { Nakijken } from '../components/Nakijken'
import { Ranglijst } from '../components/Stand'
import { Slok } from '../components/Slok'
import { Stemuitslag } from '../components/Stemuitslag'
import { Verst } from '../components/Verst'
import { isStemronde, rpc, speelLink, toonVraag, useSpel } from '../lib/spel'
import { foutmelding } from '../lib/supabase'

/** Bediening op de laptop. Wat iedereen mag zien staat op het tv-scherm (Tv.tsx). */
export function Host({ gameId }: { gameId: string }) {
  const { data, fout, ververs } = useSpel(gameId)
  const [bezig, setBezig] = useState(false)
  const [actiefout, setActiefout] = useState('')
  const [gekopieerd, setGekopieerd] = useState(false)
  if (!data) return <Laden data={data} fout={fout} />

  const { spel, spelers, vragen, antwoorden } = data
  const stemmen = isStemronde(spel)
  const laatste = vragen.find((v) => v.nummer === spel.huidige_vraag - 1)
  const ronde = spel.rondes[spel.huidige_ronde - 1]
  const nr = (nummer: number) => toonVraag(data, nummer).nummer
  const volgende = spel.rondes[spel.huidige_ronde]

  const klaar = new Set(antwoorden.filter((a) => a.nummer === spel.huidige_vraag).map((a) => a.player_id))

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
          <p>Bediening · code <b className="accent">{spel.code}</b></p>
          <h1>{{
            lobby: 'Wachten op spelers',
            ronde_actief: `${ronde?.naam}: vraag ${nr(spel.vraag_open ? spel.huidige_vraag : spel.huidige_vraag - 1)} ${spel.vraag_open ? 'is open' : 'is dicht'}`,
            ronde_nakijken: `${ronde?.naam} zit erop`,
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
        {spel.status === 'ronde_actief' && !spel.vraag_open &&
          <button disabled={bezig} onClick={() => doe('open_vraag', { p_nummer: spel.huidige_vraag })}>Open vraag {nr(spel.huidige_vraag)}</button>}
        {spel.status === 'ronde_nakijken' &&
          <button disabled={bezig} onClick={() => doe('toon_uitslag')}>Toon de stand</button>}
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

      {spel.vraag_open && (
        <section className="kaart">
          <h2>{klaar.size} van {spelers.length} {spelers.length === 1 ? 'speler' : 'spelers'} klaar</h2>
          <p className="hulp">De vraag blijft open tot jij hem sluit, ook als iedereen heeft {stemmen ? 'gestemd' : 'geantwoord'}. Is iemand weg, klik dan op 'Doet niet mee'.</p>
          <ul className="wachtlijst">
            {spelers.map((s) => (
              <li key={s.id}>
                <span>{s.naam}</span>
                <b className={klaar.has(s.id) ? 'klaar' : ''}>{klaar.has(s.id) ? '✓ Klaar' : s.wacht_op ? 'Nog bezig' : 'Doet even niet mee'}</b>
                {!klaar.has(s.id) && (
                  <button className="klein" disabled={bezig} onClick={() => doe('wacht_op_speler', { p_speler: s.id, p_wacht: !s.wacht_op })}>
                    {s.wacht_op ? 'Doet niet mee' : 'Doet weer mee'}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {/* Niet op de plek van 'Open vraag': een klik net na het sluiten opent dan niet de volgende. */}
          <button className="breed" disabled={bezig} onClick={() => doe('sluit_vraag', { p_nummer: spel.huidige_vraag })}>Sluit vraag {nr(spel.huidige_vraag)}</button>
        </section>
      )}

      {(spel.status === 'ronde_nakijken' || (spel.status === 'ronde_actief' && !spel.vraag_open)) && (stemmen
        ? laatste && <Stemuitslag vraag={laatste} spelers={spelers} />
        : <><Slok data={data} /><Verst data={data} /></>)}

      {(spel.status === 'ronde_klaar' || spel.status === 'klaar') &&
        <section className="kaart"><h2>Stand</h2><Ranglijst spelers={spelers} /></section>}

      {!stemmen && spel.huidige_vraag > (ronde?.van ?? Infinity) &&
        <Nakijken key={spel.huidige_ronde} data={data} bezig={bezig}
          beoordeel={(ids, correct) => doe('beoordeel', { p_answers: ids, p_correct: correct })} />}
    </main>
  )
}
