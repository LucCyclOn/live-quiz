import { useMemo } from 'react'
import { renderSVG } from 'uqr'
import { Laden } from '../components/Laden'
import { Podium, Ranglijst, winnaars } from '../components/Stand'
import { isStemronde, speelLink, toonVraag, useSpel } from '../lib/spel'

/** Alleen kijken, geen knoppen en nooit antwoorden: veilig om op de tv te laten staan. */
export function Tv({ gameId }: { gameId: string }) {
  const { data, fout } = useSpel(gameId)
  const code = data?.spel.code
  const qr = useMemo(() => (code ? renderSVG(speelLink(code), { border: 2 }) : ''), [code])
  if (!data) return <Laden data={data} fout={fout} />

  const { spel, spelers } = data
  const ronde = spel.rondes[spel.huidige_ronde - 1]

  if (spel.status === 'lobby')
    return (
      <main className="tv lobby">
        <div className="meedoen">
          <div>
            <h1>Doe mee op je telefoon</h1>
            <p>Scan de QR-code, of ga naar <b>{location.host}{location.pathname.replace(/\/$/, '')}</b> en typ:</p>
            <p className="code">{spel.code}</p>
          </div>
          <div className="qr" role="img" aria-label="QR-code om mee te doen" dangerouslySetInnerHTML={{ __html: qr }} />
        </div>
        <ul className="namen">{spelers.map((s) => <li key={s.id}>{s.naam}</li>)}</ul>
      </main>
    )
  if (spel.status === 'ronde_actief')
    return (
      <main className="tv midden">
        <p>{ronde.naam}</p>
        <h1>Vraag {toonVraag(data, spel.vraag_open ? spel.huidige_vraag : spel.huidige_vraag - 1).nummer}</h1>
        <p>{isStemronde(spel)
          ? spel.vraag_open ? 'Stem op je telefoon.' : 'Wie kreeg de meeste stemmen? Kijk op je telefoon.'
          : spel.vraag_open ? 'Vul je antwoord in op je telefoon.' : 'Goed of fout? Kijk op je telefoon.'}</p>
        <p>Later binnen? De code is <b className="accent">{spel.code}</b></p>
      </main>
    )
  if (spel.status === 'ronde_nakijken')
    return <main className="tv midden"><h1>{ronde.naam} zit erop</h1><p>De stand komt eraan.</p></main>
  if (spel.status === 'ronde_klaar')
    return <main className="tv"><h1>Stand na {ronde.naam}</h1><Ranglijst spelers={spelers} /></main>
  return (
    <main className="tv einde">
      <h1>{winnaars(spelers)}</h1>
      <Podium spelers={spelers} />
      {spelers.length > 3 && <Ranglijst spelers={spelers} />}
    </main>
  )
}
