import { useEffect, useRef, useState, type FormEvent } from 'react'
import { rpc, type SpelData } from '../lib/spel'
import { foutmelding } from '../lib/supabase'
import { vuurwerk } from '../lib/vuurwerk'

interface Props { data: SpelData; spelerId: string; ververs: () => void }

/** Eén open vraag. Een verstuurd antwoord staat vast; zonder verbinding blijft de app het proberen. */
export function Antwoordformulier({ data, spelerId, ververs }: Props) {
  const { spel, antwoorden } = data
  const nummer = spel.huidige_vraag
  const [tekst, setTekst] = useState('')
  const [verstuurd, setVerstuurd] = useState<string | null>(null) // leeg = 'weet ik niet'
  const [opgeslagen, setOpgeslagen] = useState(false)
  const [fout, setFout] = useState('')
  const klaar = useRef(ververs)
  klaar.current = ververs

  const opServer = antwoorden.find((a) => a.nummer === nummer && a.player_id === spelerId)
  const antwoord = opServer ? opServer.tekst : verstuurd

  useEffect(() => {
    if (verstuurd === null || opgeslagen) return
    let gestopt = false
    let timer: ReturnType<typeof setTimeout>
    const probeer = async () => {
      try {
        await rpc('geef_antwoord', { p_game: spel.id, p_nummer: nummer, p_tekst: verstuurd })
        if (gestopt) return
        setFout('')
        setOpgeslagen(true)
        klaar.current()
      } catch (e) {
        if (gestopt) return
        setFout(foutmelding(e))
        if ((e as { code?: string }).code === 'P0001') {
          // De server weigert, meestal omdat de vraag net dicht is.
          setVerstuurd(null)
          klaar.current()
        } else timer = setTimeout(probeer, 2000)
      }
    }
    void probeer()
    return () => {
      gestopt = true
      clearTimeout(timer)
    }
  }, [verstuurd, opgeslagen, spel.id, nummer])

  function verstuur(e: FormEvent) {
    e.preventDefault()
    if (!tekst.trim()) return
    vuurwerk()
    setVerstuurd(tekst.trim())
  }

  const kop = <p className="ronde-naam">{spel.rondes[spel.huidige_ronde - 1].naam} · vraag {nummer}</p>

  if (antwoord !== null)
    return (
      <main className="telefoon">
        {kop}
        <h1>{opServer || opgeslagen ? 'Je antwoord is binnen' : 'Versturen…'}</h1>
        <p>{antwoord ? <>Jouw antwoord: <b>{antwoord}</b></> : 'Je hebt geen antwoord ingevuld.'}</p>
        {fout && !opServer
          ? <p className="balk" role="alert">Geen verbinding. Laat deze pagina open, je antwoord wordt vanzelf verstuurd.</p>
          : <p role="status">Zodra de vraag sluit, zie je of het goed is.</p>}
      </main>
    )

  return (
    <main className="telefoon">
      <p className="ronde-naam">{spel.rondes[spel.huidige_ronde - 1].naam}</p>
      <form onSubmit={verstuur}>
        <label htmlFor="antwoord"><h1>Vraag {nummer}</h1></label>
        <input
          id="antwoord" autoFocus type="text" maxLength={200} placeholder="Jouw antwoord"
          autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="send"
          value={tekst} onChange={(e) => setTekst(e.target.value)}
        />
        <p className="status">Na het versturen kun je je antwoord niet meer aanpassen.</p>
        {fout && <p className="balk" role="alert">{fout}</p>}
        <button disabled={!tekst.trim()}>Verstuur antwoord</button>
        <button type="button" className="tweede" disabled={Boolean(tekst.trim())} onClick={() => setVerstuurd('')}>Weet ik niet</button>
      </form>
    </main>
  )
}
