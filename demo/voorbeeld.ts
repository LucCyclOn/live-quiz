import type { Server } from './server'

export const VOORBEELDVRAGEN = `# Aardrijkskunde
Wat is de hoofdstad van Australië? ; Canberra
Welke rivier stroomt door Parijs? ; Seine / de Seine
Hoeveel provincies heeft Nederland? ; 12
In welk land ligt Machu Picchu? ; Peru
# Film en muziek
Welke band zong Highway to Hell? ; AC\\/DC
Hoe heet de uil van Harry Potter? ; Hedwig
Hoeveel snaren heeft een viool? ; 4
Wie zong Purple Rain? ; Prince`

const NAMEN = ['Sanne', 'Bram', 'Yara']

// Met typefouten en twijfelgevallen, zodat er iets na te kijken valt.
const ANTWOORDEN: Record<string, string[]> = {
  'Wat is de hoofdstad van Australië?': ['Canberra', 'Sydney', 'canbera'],
  'Welke rivier stroomt door Parijs?': ['de Seine', 'Seine', 'De Loire'],
  'Hoeveel provincies heeft Nederland?': ['twaalf', '12', '12'],
  'In welk land ligt Machu Picchu?': ['Peru, Zuid-Amerika', 'Chili', 'Peru'],
  'Welke band zong Highway to Hell?': ['ACDC', 'AC/DC', 'Kiss'],
  'Hoe heet de uil van Harry Potter?': ['Hedwig', 'Hedwich', 'Hedwig'],
  'Hoeveel snaren heeft een viool?': ['vier', '6', '4'],
  'Wie zong Purple Rain?': ['Prins', 'Prince', 'Prince'],
}

/** Eén stap van de voorbeeldspelers: eerst aansluiten, daarna beetje bij beetje antwoorden. */
export function speelVoorbeeldspelers(server: Server, gameId: string) {
  const spel = server.games.find((g) => g.id === gameId)
  const spelers = server.players.filter((p) => p.game_id === gameId)
  if (!spel || spel.status === 'klaar' || !spelers.some((p) => p.user_id.startsWith('telefoon'))) return

  const nieuw = NAMEN.findIndex((_, i) => !spelers.some((p) => p.user_id === `voorbeeld-${i}`))
  if (nieuw >= 0) {
    const bezet = spelers.some((p) => p.naam.toLowerCase() === NAMEN[nieuw].toLowerCase())
    server.rpc(`voorbeeld-${nieuw}`, 'doe_mee', { p_code: spel.code, p_naam: NAMEN[nieuw] + (bezet ? ' (voorbeeld)' : '') })
    return
  }
  if (spel.status !== 'ronde_actief') return

  const vragen = server.questions.filter((q) => q.game_id === gameId && q.ronde === spel.huidige_ronde)
  const open = vragen.flatMap((q) => NAMEN.map((_, i) => ({ q, i }))).filter(({ q, i }) => {
    const speler = spelers.find((p) => p.user_id === `voorbeeld-${i}`)!
    return !server.answers.some((a) => a.player_id === speler.id && a.nummer === q.nummer)
  })
  for (const { q, i } of open.slice(0, Math.ceil(vragen.length / 2)))
    server.rpc(`voorbeeld-${i}`, 'geef_antwoord', {
      p_game: gameId, p_nummer: q.nummer,
      p_tekst: ANTWOORDEN[q.vraagtekst]?.[i] ?? ((q.nummer + i) % 3 ? q.antwoorden[0] : 'Geen idee'),
    })
}
