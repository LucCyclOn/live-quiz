import { useEffect, useState, type FormEvent } from 'react'
import { Antwoordformulier } from '../components/Antwoordformulier'
import { Laden } from '../components/Laden'
import { Ranglijst, winnaars } from '../components/Stand'
import { Stemuitslag } from '../components/Stemuitslag'
import { Vraaguitslag } from '../components/Vraaguitslag'
import { metNummer } from '../lib/parser'
import { isStemronde, margeVan, mijnId, punten, ranglijst, rpc, useSpel, zoekSpel, type SpelData } from '../lib/spel'
import { foutmelding } from '../lib/supabase'

export function Begin() {
  const [code, setCode] = useState('')
  return (
    <main className="telefoon">
      <h1>Doe mee met de quiz</h1>
      <form onSubmit={(e) => { e.preventDefault(); location.hash = `#/spel/${code}` }}>
        <label htmlFor="code">Spelcode</label>
        <input
          id="code" className="codeveld" value={code} maxLength={6} placeholder="K7MXQ4" autoFocus
          autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
        />
        <button disabled={code.length !== 6}>Verder</button>
      </form>
      <p className="onder"><a href="#/host">Zelf een quiz maken</a></p>
    </main>
  )
}

export function Speler({ code }: { code: string }) {
  const [gameId, setGameId] = useState<string | null>()
  const [ik, setIk] = useState('')
  const [naam, setNaam] = useState('')
  const [fout, setFout] = useState('')
  const [bezig, setBezig] = useState(false)

  useEffect(() => {
    // Een spel is alleen zichtbaar als je al meedoet: dan ga je direct verder.
    Promise.all([zoekSpel(code), mijnId()]).then(([spel, id]) => {
      setIk(id)
      if (spel?.host_id === id) {
        setFout('Je bent de host van dit spel. Speel mee op een ander apparaat of in een privévenster.')
        setGameId(null)
      } else setGameId(spel?.id ?? null)
    }, (e) => { setFout(foutmelding(e)); setGameId(null) })
  }, [code])

  async function doeMee(e: FormEvent) {
    e.preventDefault()
    setBezig(true)
    setFout('')
    try {
      const speler = await rpc<{ game_id: string }>('doe_mee', { p_code: code, p_naam: naam })
      setIk(await mijnId())
      setGameId(speler.game_id)
    } catch (e) {
      setFout(foutmelding(e))
      setBezig(false)
    }
  }

  if (gameId === undefined) return <Laden data={undefined} fout="" />
  if (gameId) return <Spelen gameId={gameId} ik={ik} />
  return (
    <main className="telefoon">
      <p className="ronde-naam">Spelcode {code.toUpperCase()}</p>
      <h1>Hoe heet je?</h1>
      <form onSubmit={doeMee}>
        <label htmlFor="naam">Je naam op het scorebord</label>
        <input id="naam" value={naam} maxLength={20} autoFocus autoComplete="nickname" onChange={(e) => setNaam(e.target.value)} />
        {fout && <p className="balk" role="alert">{fout}</p>}
        <button disabled={!naam.trim() || bezig}>{bezig ? 'Even geduld…' : 'Doe mee'}</button>
      </form>
      <p className="onder"><a href="#/">Andere spelcode</a></p>
    </main>
  )
}

function Spelen({ gameId, ik }: { gameId: string; ik: string }) {
  const { data, fout, ververs } = useSpel(gameId)
  if (!data) return <Laden data={data} fout={fout} />
  const { spel, spelers } = data
  const speler = spelers.find((s) => s.user_id === ik)

  if (spel.status === 'lobby')
    return <main className="telefoon midden"><h1>Je doet mee, {speler?.naam}</h1><p>Laat deze pagina open. De eerste vraag verschijnt zodra de host start.</p></main>
  if (spel.vraag_open)
    return <Antwoordformulier key={spel.huidige_vraag} data={data} spelerId={speler?.id ?? ''} ververs={ververs} />
  if (spel.status === 'ronde_actief' || spel.status === 'ronde_nakijken')
    return <Vraaguitslag data={data} spelerId={speler?.id ?? ''} ververs={ververs} />
  return <Uitslag data={data} spelerId={speler?.id ?? ''} />
}

function Uitslag({ data, spelerId }: { data: SpelData; spelerId: string }) {
  const { spel, spelers, vragen, antwoorden } = data
  const lijst = ranglijst(spelers)
  const ik = lijst.find((s) => s.id === spelerId)
  const naam = new Map(spelers.map((s) => [s.id, s.naam]))
  const klaar = spel.status === 'klaar'
  return (
    <main className="telefoon">
      <p className="ronde-naam">{klaar ? 'Einduitslag' : `Na ${spel.rondes[spel.huidige_ronde - 1].naam}`}</p>
      <h1>{klaar ? winnaars(spelers) : `Je staat ${ik?.plaats}e`}</h1>
      <p>{klaar && `Je bent ${ik?.plaats}e geworden. `}Je hebt {punten(ik?.totaalscore ?? 0)}.</p>
      <Ranglijst spelers={spelers} mijn={spelerId} top={klaar ? undefined : 5} />
      <h2>{isStemronde(spel) ? 'Stemmen' : 'Antwoorden'} van deze ronde</h2>
      {isStemronde(spel) && vragen.map((v) => <Stemuitslag key={v.nummer} vraag={v} spelers={spelers} spelerId={spelerId} />)}
      {!isStemronde(spel) && <ul className="nabeschouwing">
        {vragen.map((v) => {
          const mijn = antwoorden.find((a) => a.nummer === v.nummer && a.player_id === spelerId)
          const anderen = antwoorden.filter((a) => a.nummer === v.nummer && a.player_id !== spelerId && a.tekst)
          return (
            <li key={v.nummer} className={mijn?.correct ? 'goed' : 'fout'}>
              <p><b>{metNummer(v.nummer, v.vraagtekst)}</b></p>
              <p className="mijn">{mijn?.correct ? '✓' : '✗'} {mijn?.tekst || 'Niet ingevuld'}</p>
              {margeVan(v)
                ? <p>Precies: <b>{v.antwoorden[0]}</b>. Goed was {margeVan(v)}.</p>
                : !mijn?.correct && <p>Goed was: <b>{v.antwoorden[0]}</b></p>}
              {anderen.length > 0 && (
                <details>
                  <summary>Antwoorden van anderen</summary>
                  <ul>{anderen.map((a) => <li key={a.id}>{a.correct ? '✓' : '✗'} {naam.get(a.player_id)}: {a.tekst}</li>)}</ul>
                </details>
              )}
            </li>
          )
        })}
      </ul>}
    </main>
  )
}
