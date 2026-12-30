export const MAX_VRAGEN = 100
export const STANDAARD_PER_RONDE = 10

export interface Marge { van: number; tot: number }

export interface Vraag {
  regel: number
  vraag: string
  antwoorden: string[]
  /** Bij inschattingsvragen: elk getal van en tot en met deze grenzen is ook goed. */
  marge?: Marge
  waarschuwing?: string
}

export interface Ronde {
  naam: string
  vragen: Vraag[]
  /** Spelers stemmen op elkaar; de vragen hebben geen antwoord. */
  stemmen?: true
  /** Punten per goed antwoord; zonder is het 1. */
  punten?: number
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

/**
 * Haalt een eigen nummer van de host van de vraag af: `2.1 Hoeveel…` of `5. Hoeveel…`.
 * Een los getal zonder punt, zoals in `7 dwergen: wie mist er?`, hoort bij de vraag.
 */
export function splitsNummer(vraag: string): { eigen?: string; tekst: string } {
  const [, lang, kort, tekst] = /^(?:(\d{1,2}\.\d{1,2})[.):]?|(\d{1,2})[.):])\s+(\S[^]*)$/.exec(vraag) ?? []
  return tekst ? { eigen: lang ?? kort, tekst } : { tekst: vraag }
}

/** De vraag met een nummer ervoor: dat van de host zelf, of anders het volgnummer. */
export const metNummer = (nummer: number, vraag: string) => (splitsNummer(vraag).eigen ? vraag : `${nummer}. ${vraag}`)

const schoon = (t: string) => t.replace(/\\([;/])/g, '$1').trim()

const STEMMEN = /\[\s*stem(?:men|ronde)?\s*\]/i
const PUNTEN = /\[\s*(\d+)\s*(?:punt(?:en)?|pt)\s*\]/i

// Blokhaken met een cijfer erin. Zo blijft een antwoord als `Help! [album]` gewoon tekst.
const MARGE = /\[(?=[^\]]*\d)[^\]]*\]?/g
const GRENZEN = /^\[\s*(?:€\s*)?(-?\d[\d.,]*)\s*%?\s*(?:-|–|—|t\/m|tot(?: en met)?)\s*(?:€\s*)?(-?\d[\d.,]*)\s*%?\s*\]$/i

/** Leest getallen zoals schema.sql dat doet: `3,5` en `3.5` zijn gelijk, `10.000` is tienduizend. */
function leesGetal(t: string): number {
  // Geen lookbehind: daarop loopt de hele app vast op oudere iPhones.
  const zonderPunten = /^-?0\./.test(t) ? t : t.replace(/\.(?=\d{3}(?!\d))/g, '')
  return Number(zonderPunten.replace(',', '.'))
}

function leesMarge(t: string): Marge | null {
  const [, van, tot] = GRENZEN.exec(t) ?? []
  const marge = { van: leesGetal(van ?? ''), tot: leesGetal(tot ?? '') }
  return van && tot && Number.isFinite(marge.van) && Number.isFinite(marge.tot) ? marge : null
}

const toonGetal = (n: number) => n.toLocaleString('nl-NL', { useGrouping: Math.abs(n) >= 10_000, maximumFractionDigits: 10 })
export const toonMarge = (m: Marge) => `${toonGetal(m.van)} t/m ${toonGetal(m.tot)}`

/**
 * Eén vraag per regel: `vraag ; antwoord / alternatief`.
 * Bij een inschattingsvraag mag er een marge achter: `vraag ; 99% [95-100]`.
 * Een regel als `# Muziek` begint een ronde. Zonder zulke regels krijgt elke ronde `perRonde` vragen.
 * Na `# Muziek [2 punten]` levert elk goed antwoord in die ronde 2 punten op.
 * Na `# Who's most likely to [stemmen]` is elke regel een vraag waarbij spelers op elkaar stemmen.
 */
export function parseVragen(
  invoer: string,
  perRonde = STANDAARD_PER_RONDE,
): { vragen: Vraag[]; rondes: Ronde[]; fouten: Fout[] } {
  const vragen: Vraag[] = []
  const fouten: Fout[] = []
  const koppen: { naam: string; vanaf: number; stemmen?: true; punten?: number }[] = []
  const gezien = new Map<string, number>()

  invoer.split(/\r?\n/).forEach((tekst, i) => {
    const regel = i + 1
    if (!tekst.trim()) return
    if (/^\s*#/.test(tekst)) {
      const punten = Number(PUNTEN.exec(tekst)?.[1] ?? 1)
      const stemmen = STEMMEN.test(tekst)
      if (punten < 1 || punten > 10) fouten.push({ regel, tekst: tekst.trim(), melding: 'Een goed antwoord levert 1 tot 10 punten op.' })
      const naam = tekst.replace(/^[\s#]+/, '').replace(STEMMEN, ' ').replace(PUNTEN, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
      koppen.push({ naam, vanaf: vragen.length, ...(stemmen && { stemmen: true as const }), ...(!stemmen && punten > 1 && punten <= 10 && { punten }) })
      return
    }
    const fout = (melding: string) => fouten.push({ regel, tekst: tekst.trim(), melding })

    const delen = splits(tekst, ';')
    if (koppen.at(-1)?.stemmen) {
      while (delen.length > 1 && !delen.at(-1)!.trim()) delen.pop()
      const vraag = schoon(delen.join(';'))
      if (!vraag) return fout('De vraag is leeg.')
      if (vraag.length > 500) return fout('De vraag is langer dan 500 tekens.')
      if (vragen.length === MAX_VRAGEN) return fout(`Een spel heeft maximaal ${MAX_VRAGEN} vragen.`)
      const eerder = gezien.get(vraag.toLowerCase())
      gezien.set(vraag.toLowerCase(), eerder ?? regel)
      vragen.push({
        regel, vraag, antwoorden: [],
        waarschuwing: eerder ? `Deze vraag staat ook op regel ${eerder}.`
          : delen.length > 1 ? 'Dit is een stemronde: de hele regel telt als vraag, ook het deel na de puntkomma.' : undefined,
      })
      return
    }
    if (delen.length < 2)
      return fout(`Er ontbreekt een puntkomma tussen vraag en antwoord.${koppen.length ? ' Is dit een stemronde? Zet dan [stemmen] achter de naam van de ronde.' : ''}`)

    const metMarge = delen.pop()!
    const marges = metMarge.match(MARGE) ?? []
    const antwoordDeel = metMarge.replace(MARGE, ' ')
    const vraag = schoon(delen.join(';'))
    const antwoorden = [...new Set(splits(antwoordDeel, '/').map(schoon).filter(Boolean))]

    if (!vraag) return fout('De vraag is leeg.')
    if (!antwoorden.length) return fout('Het antwoord is leeg.')
    if (marges.length > 1) return fout('Een vraag kan maar één marge hebben.')
    const marge = marges[0] ? leesMarge(marges[0]) : undefined
    if (marge === null) return fout('De marge klopt niet. Schrijf hem zo: 99% [95-100].')
    if (marge && marge.van > marge.tot) return fout('De marge staat andersom. Zet het laagste getal eerst.')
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
    else if (marge) {
      const precies = leesGetal(antwoorden[0].replace(/[€%\s]/g, ''))
      if (precies < marge.van || precies > marge.tot) waarschuwing = 'Het antwoord zelf valt buiten de marge.'
    }

    gezien.set(vraag.toLowerCase(), eerder ?? regel)
    vragen.push({ regel, vraag, antwoorden, ...(marge && { marge }), waarschuwing })
  })

  // Vragen boven de eerste kop vormen hun eigen ronde.
  const grenzen = koppen.length
    ? [{ naam: '', vanaf: 0, stemmen: undefined, punten: undefined }, ...koppen]
    : Array.from({ length: Math.ceil(vragen.length / perRonde) }, (_, i) => ({ naam: '', vanaf: i * perRonde, stemmen: undefined, punten: undefined }))
  const rondes = grenzen
    .map((g, i) => ({ naam: g.naam, vragen: vragen.slice(g.vanaf, grenzen[i + 1]?.vanaf), ...(g.stemmen && { stemmen: g.stemmen }), ...(g.punten && { punten: g.punten }) }))
    .filter((r) => r.vragen.length)
    .map((r, i) => ({ ...r, naam: r.naam || `Ronde ${i + 1}` }))

  return { vragen, rondes, fouten }
}
