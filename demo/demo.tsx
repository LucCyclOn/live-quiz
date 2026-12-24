import '@fontsource-variable/bricolage-grotesque'
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Server } from './server'
import { speelVoorbeeldspelers } from './voorbeeld'
import './demo.css'

type Toestel = 'laptop' | 'tv' | 'telefoon'
const TELEFOONS = ['telefoon-1', 'telefoon-2']
const HOST = 'host'
const schermHtml = JSON.parse(document.getElementById('scherm')!.textContent!) as string

/** De echte app in een eigen venster, verkleind tot hij in het nagebootste apparaat past. */
function App({ user, route, breedte, titel }: { user: string; route: string; breedte: number; titel: string }) {
  const vak = useRef<HTMLDivElement>(null)
  const [maat, setMaat] = useState({ b: 0, h: 0 })
  useLayoutEffect(() => {
    const kijk = new ResizeObserver(([e]) => {
      if (e.contentRect.width) setMaat({ b: e.contentRect.width, h: e.contentRect.height })
    })
    kijk.observe(vak.current!)
    return () => kijk.disconnect()
  }, [])
  const html = useMemo(
    () => schermHtml.replace('/*apparaat*/', () => `window.apparaat=${JSON.stringify({ user, route })}`), [user, route])
  const schaal = user === HOST && route === '#/host' ? Math.min(1, maat.b / breedte) : maat.b / breedte
  return (
    <div className="app" ref={vak}>
      {maat.b > 0 && <iframe title={titel} srcDoc={html} allow="clipboard-write"
        style={{ width: maat.b / schaal, height: maat.h / schaal, transform: `scale(${schaal})` }} />}
    </div>
  )
}

function Demo({ opnieuw }: { opnieuw: () => void }) {
  const [server] = useState(() => new Server())
  const [, teken] = useReducer((n: number) => n + 1, 0)
  const [gameId, setGameId] = useState('')
  const [tvOpen, setTvOpen] = useState(false)
  const [gescand, setGescand] = useState<string[]>([])
  const [telefoon, setTelefoon] = useState(TELEFOONS[0])
  const [powerpoint, setPowerpoint] = useState(false)
  const [dia, setDia] = useState(0)
  const [groot, setGroot] = useState<Toestel | null>(null)
  const [tab, setTab] = useState<Toestel>('laptop')

  useEffect(() => {
    const ontvang = (e: MessageEvent) => {
      const b = e.data
      if (!b?.soort || !b.user) return
      if (b.soort === 'tv') { setTvOpen(true); setTab('tv') }
      if (b.soort === 'route' && b.user === HOST && b.route.startsWith('#/host/')) setGameId(b.route.slice(7))
      if (b.soort !== 'rpc' && b.soort !== 'lees') return
      let uitkomst
      try {
        const data = b.soort === 'rpc' ? server.rpc(b.user, b.functie, b.args) : server.lees(b.user, b.tabel, b.filters)
        uitkomst = { data, error: null }
      } catch (error) {
        uitkomst = { data: null, error }
      }
      ;(e.source as Window).postMessage({ soort: 'antwoord', id: b.id, uitkomst }, '*')
    }
    const stop = server.luister(() => {
      teken()
      for (let i = 0; i < window.frames.length; i++) window.frames[i].postMessage({ soort: 'wijziging' }, '*')
    })
    window.addEventListener('message', ontvang)
    return () => { stop(); window.removeEventListener('message', ontvang) }
  }, [server])

  // Een ander spel: tv en telefoons beginnen opnieuw.
  useEffect(() => { setTvOpen(false); setGescand([]); setTelefoon(TELEFOONS[0]) }, [gameId])
  useEffect(() => {
    const klok = setInterval(() => speelVoorbeeldspelers(server, gameId), 1000)
    return () => clearInterval(klok)
  }, [server, gameId])
  useEffect(() => {
    const toets = (e: KeyboardEvent) => { if (e.key === 'Escape') setGroot(null) }
    window.addEventListener('keydown', toets)
    return () => window.removeEventListener('keydown', toets)
  }, [])

  const spel = server.games.find((g) => g.id === gameId)
  const status = spel?.status
  const rondeNr = spel?.huidige_ronde ?? 0
  const volgende = spel?.rondes[rondeNr]
  const vragen = server.questions.filter((q) => q.game_id === gameId && q.ronde === rondeNr)
  const doetMee = server.players.some((p) => p.game_id === gameId && p.user_id.startsWith('telefoon'))

  // Op de quizavond wissel je zelf tussen PowerPoint en het tv-scherm.
  useEffect(() => { setPowerpoint(status === 'ronde_actief') }, [status, rondeNr, gameId])
  useEffect(() => { setDia(0) }, [rondeNr, gameId])

  const [waar, uitleg] = ((): [Toestel, ReactNode] => {
    if (!spel) return ['laptop', <>Er staan voorbeeldvragen klaar op de laptop. Plak eventueel je eigen vragen en klik op <b>Quiz klaarzetten</b>.</>]
    if (status === 'lobby') {
      if (!tvOpen) return ['laptop', <>Je quiz staat klaar. Klik op de laptop op <b>Open tv-scherm</b>.</>]
      if (!gescand.length) return ['telefoon', <>De QR-code staat op de tv. Klik bij de telefoon op <b>Scan de QR-code</b>.</>]
      if (!doetMee) return ['telefoon', <>Je vriend ziet meteen dit scherm. Vul een naam in en klik op <b>Doe mee</b>.</>]
      return ['laptop', <>De naam staat op de tv en drie voorbeeldspelers sluiten aan. Klik op de laptop op <b>Start {volgende?.naam}</b>.</>]
    }
    if (status === 'ronde_actief') return ['telefoon', <>De vragen staan in je PowerPoint op de tv. Typ de antwoorden op de telefoon en klik daarna op de laptop op <b>Sluit de ronde</b>.</>]
    if (status === 'ronde_nakijken') return ['laptop', <>De app heeft nagekeken. Bekijk op de laptop de foute antwoorden, keur er eventueel een goed en klik op <b>Toon de uitslag</b>.</>]
    if (status === 'ronde_klaar') return ['laptop', <>De tv toont de stand en de telefoon de eigen uitslag. Klik op de laptop op <b>{volgende ? `Start ${volgende.naam}` : 'Toon het podium'}</b>.</>]
    return ['tv', <>Het podium staat op de tv en de einduitslag op de telefoon. Dit was het hele verloop.</>]
  })()

  const kop = (toestel: Toestel, naam: string, wie: string) => (
    <div className="toestelkop">
      <h2>{naam}</h2><p>{wie}</p>
      <button onClick={() => setGroot(groot === toestel ? null : toestel)}>{groot === toestel ? 'Verkleinen' : 'Vergroten'}</button>
    </div>
  )
  const klasse = (t: Toestel) =>
    `toestel ${t}${waar === t ? ' aan-zet' : ''}${groot === t ? ' groot' : ''}${tab === t ? ' tab-open' : ''}`

  return (
    <>
      <header>
        <h1>Demo van je pubquiz</h1>
        <p className="uitleg" role="status">{uitleg}</p>
        <button onClick={opnieuw}>Opnieuw beginnen</button>
      </header>
      <nav aria-label="Kies een apparaat">
        {(['laptop', 'tv', 'telefoon'] as const).map((t) => (
          <button key={t} aria-pressed={tab === t} className={waar === t ? 'aan-zet' : ''} onClick={() => setTab(t)}>
            {{ laptop: 'Laptop', tv: 'Tv', telefoon: 'Telefoon' }[t]}
          </button>
        ))}
      </nav>
      <main>
        <section className={klasse('laptop')}>
          {kop('laptop', 'Laptop', 'Alleen jij ziet dit')}
          <div className="kader"><App user={HOST} route="#/host" breedte={620} titel="Laptop van de host" /></div>
        </section>

        <section className={klasse('tv')}>
          {kop('tv', 'Tv', 'Iedereen ziet dit')}
          <div className="kader">
            {tvOpen
              ? <App key={gameId} user={HOST} route={`#/tv/${gameId}`} breedte={1280} titel="Tv-scherm" />
              : <p className="uit">{spel ? 'Klik op de laptop op Open tv-scherm.' : 'De tv staat nog uit.'}</p>}
            {tvOpen && powerpoint && vragen.length > 0 && (
              <div className="dia"><p>Vraag {vragen[dia].nummer}</p><h3>{vragen[dia].vraagtekst}</h3></div>
            )}
          </div>
          {tvOpen && status === 'ronde_actief' && (
            <div className="bediening-tv">
              <button aria-pressed={powerpoint} onClick={() => setPowerpoint(true)}>PowerPoint</button>
              <button aria-pressed={!powerpoint} onClick={() => setPowerpoint(false)}>Quiz-app</button>
              {powerpoint && <span>
                <button disabled={dia === 0} onClick={() => setDia(dia - 1)}>Vorige dia</button>
                <button disabled={dia === vragen.length - 1} onClick={() => setDia(dia + 1)}>Volgende dia</button>
              </span>}
            </div>
          )}
          <div className="nagebootst">
            <h3>Wat is echt en wat is nagebootst?</h3>
            <p>Laptop, tv en telefoon tonen de echte schermen van je quiz-app. De rest is nagebootst:</p>
            <ul>
              <li><b>De QR-code</b> werkt nog niet met een echte telefoon. Dat kan pas als de app online staat.</li>
              <li><b>De PowerPoint</b> maakt de demo van je vragen. Op de avond gebruik je je eigen bestand en wissel je zelf van venster.</li>
              <li><b>Sanne, Bram en Yara</b> spelen vanzelf mee.</li>
            </ul>
            <p>Er wordt niets bewaard of verstuurd. Sluit je dit venster, dan begint de demo opnieuw.</p>
          </div>
        </section>

        <section className={klasse('telefoon')}>
          {kop('telefoon', 'Telefoon', 'Spelers')}
          <div className="kies">
            {TELEFOONS.map((t, i) => (
              <button key={t} aria-pressed={telefoon === t} onClick={() => setTelefoon(t)}>Speler {i + 1}</button>
            ))}
          </div>
          {TELEFOONS.map((t) => (
            <div className="kader" key={`${t}-${gameId}`} hidden={telefoon !== t}>
              {spel && gescand.includes(t)
                ? <App user={t} route={`#/spel/${spel.code}`} breedte={390} titel="Telefoon van een speler" />
                : <div className="uit">
                    {tvOpen
                      ? <><p>Richt de camera op de tv.</p><button onClick={() => setGescand([...gescand, t])}>Scan de QR-code</button></>
                      : <p>Wacht tot de QR-code op de tv staat.</p>}
                  </div>}
            </div>
          ))}
        </section>
      </main>
      {groot && <button className="achtergrond" aria-label="Verkleinen" onClick={() => setGroot(null)} />}
    </>
  )
}

function Pagina() {
  const [beurt, setBeurt] = useState(0)
  return <Demo key={beurt} opnieuw={() => setBeurt(beurt + 1)} />
}

createRoot(document.getElementById('root')!).render(<Pagina />)
