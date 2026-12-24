export function Laden({ data, fout }: { data: unknown; fout: string }) {
  return (
    <main className="midden">
      {fout ? <p className="balk" role="alert">{fout}</p>
        : data === null ? <><h1>Dit spel is niet gevonden</h1><p>Open de link in de browser waarmee je het spel hebt gemaakt.</p><a className="knop" href="#/">Naar het begin</a></>
        : <p>Laden…</p>}
    </main>
  )
}
