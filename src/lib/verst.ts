import type { Antwoord } from './spel'

/**
 * De antwoorden die het verst van het precieze antwoord af liggen; meer dan één bij gelijke afstand.
 * Leeg als niemand een getal gaf of iedereen het precies goed had.
 */
export function verstErnaast(antwoorden: Antwoord[]): Antwoord[] {
  const grootste = Math.max(0, ...antwoorden.map((a) => a.afwijking ?? 0))
  return grootste > 0 ? antwoorden.filter((a) => a.afwijking === grootste) : []
}
