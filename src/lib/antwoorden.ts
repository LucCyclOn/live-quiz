import { useEffect, useRef, useState } from 'react'
import { rpc, type Antwoord } from './spel'

type Teksten = Record<number, string>
export type Opslag = 'leeg' | 'bezig' | 'opgeslagen' | 'offline'

/**
 * Bewaart antwoorden tijdens het typen: direct op de telefoon, een halve seconde later op de server.
 * Zonder verbinding blijft de app het proberen, dus er raakt niets kwijt.
 */
export function useAntwoorden(
  gameId: string,
  ronde: { van: number; tot: number },
  vanServer: Antwoord[],
  opGesloten: () => void,
) {
  const sleutel = `quiz-antwoorden-${gameId}`
  const [teksten, setTeksten] = useState<Teksten>(() => {
    const server = Object.fromEntries(vanServer.map((a) => [a.nummer, a.tekst]))
    try {
      const lokaal: Teksten = JSON.parse(localStorage.getItem(sleutel) ?? '{}')
      const dezeRonde = Object.entries(lokaal).filter(([n]) => +n >= ronde.van && +n <= ronde.tot)
      return { ...server, ...Object.fromEntries(dezeRonde) }
    } catch {
      return server
    }
  })
  const bewaard = useRef<Teksten>(Object.fromEntries(vanServer.map((a) => [a.nummer, a.tekst])))
  const [opslag, setOpslag] = useState<Opslag>('leeg')
  const gesloten = useRef(opGesloten)
  gesloten.current = opGesloten
  const rij = useRef(Promise.resolve(true))

  function zet(nummer: number, tekst: string) {
    setTeksten((t) => {
      const nieuw = { ...t, [nummer]: tekst }
      try { localStorage.setItem(sleutel, JSON.stringify(nieuw)) } catch { /* privémodus */ }
      return nieuw
    })
  }

  useEffect(() => {
    let gestopt = false
    let timer: ReturnType<typeof setTimeout>
    const open = () => Object.entries(teksten).filter(([n, t]) => t.trim() !== (bewaard.current[Number(n)] ?? ''))
    if (open().length) setOpslag('bezig')
    const probeer = () => {
      // In één rij, zodat een oud antwoord nooit een nieuwer overschrijft.
      rij.current = rij.current.then(async () => {
        const teDoen = open()
        for (const [n, t] of teDoen) {
          if (gestopt) return false
          try {
            await rpc('geef_antwoord', { p_game: gameId, p_nummer: Number(n), p_tekst: t })
            bewaard.current[Number(n)] = t.trim()
          } catch (e) {
            if ((e as { code?: string }).code === 'P0001') {
              // De server weigert: de ronde is dicht.
              bewaard.current[Number(n)] = t.trim()
              gesloten.current()
              continue
            }
            if (!gestopt) {
              setOpslag('offline')
              timer = setTimeout(probeer, 2000)
            }
            return false
          }
        }
        if (!gestopt) setOpslag((o) => (teDoen.length || o === 'bezig' ? 'opgeslagen' : o))
        return true
      })
    }
    timer = setTimeout(probeer, 500)
    return () => {
      gestopt = true
      clearTimeout(timer)
    }
  }, [teksten, gameId])

  return { teksten, zet, opslag }
}
