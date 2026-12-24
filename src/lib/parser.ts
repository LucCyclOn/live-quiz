export const MAX_VRAGEN = 100
export const STANDAARD_PER_RONDE = 10

export interface Vraag {
  regel: number
  vraag: string
  antwoorden: string[]
  waarschuwing?: string
}

export interface Ronde {
  naam: string
  vragen: Vraag[]
}

export interface Fout {
  regel: number
  tekst: string
  melding: string
}

/** Splitst op een teken, behalve als er een \ voor staat. */
function splits(tekst: string, teken: string): string[] {
  const delen = ['']
  for (let i = 0; i < tekst.length; i++) {
    if (tekst[i] === '\\' && tekst[i + 1] === teken) {
      delen[delen.length - 1] += '\\' + teken
      i++
    } else if (tekst[i] === teken) delen.push('')
    else delen[delen.length - 1] += tekst[i]
  }
  return delen
}

const schoon = (t: string) => t.replace(/\\([;/])/g, '$1').trim()

/**
 * Eén vraag per regel: `vraag ; antwoord / alternatief`.
 * Een regel als `# Muziek` begint een ronde. Zonder zulke regels krijgt elke ronde `perRonde` vragen.
 */
export function parseVragen(
  invoer: string,
  perRonde = STANDAARD_PER_RONDE,
): { vragen: Vraag[]; rondes: Ronde[]; fouten: Fout[] } {
  const vragen: Vraag[] = []
  const fouten: Fout[] = []
  const koppen: { naam: string; vanaf: number }[] = []
  const gezien = new Map<string, number>()

  invoer.split(/\r?\n/).forEach((tekst, i) => {
    const regel = i + 1
    if (!tekst.trim()) return
    if (/^\s*#/.test(tekst)) {
      koppen.push({ naam: tekst.replace(/^[\s#]+/, '').trim().slice(0, 60), vanaf: vragen.length })
      return
    }
    const fout = (melding: string) => fouten.push({ regel, tekst: tekst.trim(), melding })

    const delen = splits(tekst, ';')
    if (delen.length < 2) return fout('Er ontbreekt een puntkomma tussen vraag en antwoord.')

    const antwoordDeel = delen.pop()!
    const vraag = schoon(delen.join(';'))
    const antwoorden = [...new Set(splits(antwoordDeel, '/').map(schoon).filter(Boolean))]

    if (!vraag) return fout('De vraag is leeg.')
    if (!antwoorden.length) return fout('Het antwoord is leeg.')
    if (vraag.length > 500) return fout('De vraag is langer dan 500 tekens.')
    if (antwoorden.some((a) => a.length > 200)) return fout('Een antwoord is langer dan 200 tekens.')
    if (antwoorden.length > 20) return fout('Er zijn meer dan 20 goede antwoorden.')
    if (vragen.length === MAX_VRAGEN) return fout(`Een spel heeft maximaal ${MAX_VRAGEN} vragen.`)

    const eerder = gezien.get(vraag.toLowerCase())
    let waarschuwing: string | undefined
    if (eerder) waarschuwing = `Deze vraag staat ook op regel ${eerder}.`
    else if (delen.length > 1)
      waarschuwing = 'Er staan meerdere puntkomma’s. Alles na de laatste telt als antwoord.'
    else if (/[^\s\\]\/\S/.test(antwoordDeel.trim()))
      waarschuwing = `Dit telt als ${antwoorden.length} losse antwoorden. Is het er één? Typ dan \\/ in plaats van /.`

    gezien.set(vraag.toLowerCase(), eerder ?? regel)
    vragen.push({ regel, vraag, antwoorden, waarschuwing })
  })

  // Vragen boven de eerste kop vormen hun eigen ronde.
  const grenzen = koppen.length
    ? [{ naam: '', vanaf: 0 }, ...koppen]
    : Array.from({ length: Math.ceil(vragen.length / perRonde) }, (_, i) => ({ naam: '', vanaf: i * perRonde }))
  const rondes = grenzen
    .map((g, i) => ({ naam: g.naam, vragen: vragen.slice(g.vanaf, grenzen[i + 1]?.vanaf) }))
    .filter((r) => r.vragen.length)
    .map((r, i) => ({ ...r, naam: r.naam || `Ronde ${i + 1}` }))

  return { vragen, rondes, fouten }
}
