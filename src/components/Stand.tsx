import { punten, ranglijst, type Speler } from '../lib/spel'

export function Ranglijst({ spelers, mijn, top }: { spelers: Speler[]; mijn?: string; top?: number }) {
  const lijst = ranglijst(spelers)
  const zichtbaar = lijst.slice(0, top)
  const ik = lijst.find((s) => s.id === mijn)
  if (ik && !zichtbaar.includes(ik)) zichtbaar.push(ik)
  return (
    <ol className="stand">
      {zichtbaar.map((s) => (
        <li key={s.id} className={s.id === mijn ? 'ik' : ''}>
          <span className="plaats">{s.plaats}</span>
          <span className="naam">{s.naam}</span>
          <strong aria-label={punten(s.totaalscore)}>{s.totaalscore}</strong>
        </li>
      ))}
    </ol>
  )
}

/** Wie gelijk staat deelt een trede, zodat niemand van het podium valt. */
export function Podium({ spelers }: { spelers: Speler[] }) {
  const lijst = ranglijst(spelers)
  const treden = [1, 2, 3].map((p) => lijst.filter((s) => s.plaats === p)).filter((t) => t.length)
  return (
    <ol className="podium">
      {treden.map((t) => (
        <li key={t[0].plaats} className={`trede-${t[0].plaats}`}>
          <span className="naam">{t.map((s) => s.naam).join(', ')}</span>
          <span className="blok"><b>{t[0].plaats}</b>{punten(t[0].totaalscore)}</span>
        </li>
      ))}
    </ol>
  )
}

export function winnaars(spelers: Speler[]): string {
  const namen = ranglijst(spelers).filter((s) => s.plaats === 1).map((s) => s.naam)
  if (!namen.length) return 'De quiz is afgelopen'
  if (namen.length === 1) return `${namen[0]} wint!`
  return `${namen.slice(0, -1).join(', ')} en ${namen.at(-1)} winnen samen!`
}
