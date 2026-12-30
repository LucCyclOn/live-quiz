import { Slok } from './Slok'
import { Stemuitslag } from './Stemuitslag'
import { Verst } from './Verst'
import { isStemronde, margeVan, punten, puntenPerVraag, toonVraag, type SpelData } from '../lib/spel'

/** Goed of fout (of de stemmen), direct nadat een vraag dichtgaat. Blijft staan tot de host verdergaat. */
export function Vraaguitslag({ data, spelerId, ververs }: { data: SpelData; spelerId: string; ververs: () => void }) {
  const { spel, spelers, vragen, antwoorden } = data
  const nummer = spel.huidige_vraag - 1
  const vraag = vragen.find((v) => v.nummer === nummer)
  const mijn = antwoorden.find((a) => a.nummer === nummer && a.player_id === spelerId)
  const goed = Boolean(mijn?.correct)
  const stemmen = isStemronde(spel)
  const marge = vraag && margeVan(vraag)
  return (
    <main className="telefoon">
      <p className="ronde-naam">{spel.rondes[spel.huidige_ronde - 1].naam} · vraag {toonVraag(data, nummer).nummer}</p>
      {vraag && stemmen && <Stemuitslag vraag={vraag} spelers={spelers} spelerId={spelerId} />}
      {vraag && !stemmen && (
        <section className={`oordeelkaart ${goed ? 'goed' : 'fout'}`} role="status">
          <h1>{goed ? '✓ Goed!' : mijn?.tekst ? '✗ Fout' : 'Niet ingevuld'}</h1>
          {goed && puntenPerVraag(spel) > 1 && <p><b>+{punten(puntenPerVraag(spel))}</b></p>}
          {mijn?.tekst && <p>Jouw antwoord: <b>{mijn.tekst}</b></p>}
          {marge
            ? <p>Precies: <b>{vraag.antwoorden[0]}</b>. Goed was {marge}.</p>
            : !goed && <p>Goed was: <b>{vraag.antwoorden[0]}</b></p>}
        </section>
      )}
      <Slok key={nummer} data={data} spelerId={spelerId} ververs={ververs} />
      <Verst data={data} spelerId={spelerId} />
      {!stemmen && <p>Je hebt {punten(spelers.find((s) => s.id === spelerId)?.totaalscore ?? 0)}.</p>}
      <p>{spel.status === 'ronde_nakijken'
        ? 'Dit was de laatste vraag van deze ronde. De stand komt eraan.'
        : 'De volgende vraag verschijnt zodra de host hem opent.'}</p>
    </main>
  )
}
