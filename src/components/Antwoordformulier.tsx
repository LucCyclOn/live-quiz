import { useEffect, useRef, useState, type FormEvent } from 'react'
import { isStemronde, rpc, toonVraag, type SpelData } from '../lib/spel'
import { foutmelding } from '../lib/supabase'
import { vuurwerk } from '../lib/vuurwerk'

interface Props { data: SpelData; spelerId: string; ververs: () => void }

/** Eén open vraag. Een verstuurd antwoord staat vast; zonder verbinding blijft de app het proberen. */
export function Antwoordformulier({ data, spelerId, ververs }: Props) {
  const { spel, spelers, antwoorden } = data
  const stemmen = isStemronde(spel) // dan is `tekst` het id van de gekozen speler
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

  const vraag = toonVraag(data, nummer)
  const vraagtekst = vraag.tekst && <p className="vraagtekst">{vraag.tekst}</p>
  const kop = <>
    <p className="ronde-naam">{spel.rondes[spel.huidige_ronde - 1].naam} · vraag {vraag.nummer}</p>
    {vraagtekst}
  </>

  const gekozen = spelers.find((s) => s.id === (verstuurd ?? tekst))

  if (antwoord !== null && stemmen)
    return (
      <main className="telefoon">
        {kop}
        <h1>{opServer || opgeslagen ? 'Je stem is binnen' : 'Versturen…'}</h1>
        {gekozen && <p>Je stemde op <b>{gekozen.naam}</b>. Dat ziet niemand anders.</p>}
        {fout && !opServer
          ? <p className="balk" role="alert">Geen verbinding. Laat deze pagina open, je stem wordt vanzelf verstuurd.</p>
          : <p role="status">Zodra de host de vraag sluit, zie je wie de meeste stemmen kreeg.</p>}
      </main>
    )

  if (stemmen)
    return (
      <main className="telefoon">
        {kop}
        <h1 id="stemvraag">Op wie stem je?</h1>
        <form onSubmit={verstuur}>
          <div className="keuzes" role="radiogroup" aria-labelledby="stemvraag">
            {spelers.filter((s) => s.wacht_op || s.id === spelerId).map((s) => (
              <label key={s.id}>
                <input type="radio" name="stem" value={s.id} checked={tekst === s.id} onChange={() => setTekst(s.id)} />
                {s.naam}{s.id === spelerId && ' (jij)'}
              </label>
            ))}
          </div>
          {fout && <p className="balk" role="alert">{fout}</p>}
          <button className="vast" disabled={!gekozen}>{gekozen ? `Stem op ${gekozen.naam}` : 'Kies een naam'}</button>
        </form>
      </main>
    )

  if (antwoord !== null)
    return (
      <main className="telefoon">
        {kop}
        <h1>{opServer || opgeslagen ? 'Je antwoord is binnen' : 'Versturen…'}</h1>
        <p>{antwoord ? <>Jouw antwoord: <b>{antwoord}</b></> : 'Je hebt geen antwoord ingevuld.'}</p>
        {fout && !opServer
          ? <p className="balk" role="alert">Geen verbinding. Laat deze pagina open, je antwoord wordt vanzelf verstuurd.</p>
          : <p role="status">Zodra de host de vraag sluit, zie je of het goed is.</p>}
      </main>
    )

  return (
    <main className="telefoon">
      <p className="ronde-naam">{spel.rondes[spel.huidige_ronde - 1].naam}</p>
      <form onSubmit={verstuur}>
        <label htmlFor="antwoord"><h1>Vraag {vraag.nummer}</h1>{vraagtekst}</label>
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
