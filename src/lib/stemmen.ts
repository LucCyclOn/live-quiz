import type { Speler, Vraagrij } from './spel'

/** Wie stemmen kreeg, de meeste eerst. Wie geen stemmen kreeg staat er niet in. */
export function telStemmen(vraag: Vraagrij, spelers: Speler[]): { speler: Speler; aantal: number }[] {
  return spelers
    .map((speler) => ({ speler, aantal: vraag.stemmen?.[speler.id] ?? 0 }))
    .filter((r) => r.aantal > 0)
    .sort((a, b) => b.aantal - a.aantal || a.speler.naam.localeCompare(b.speler.naam, 'nl'))
}
