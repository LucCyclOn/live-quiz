import { expect, test } from 'vitest'
import { telStemmen } from '../src/lib/stemmen'

test('zet de meeste stemmen bovenaan en laat wie niets kreeg weg', () => {
  const spelers = ['Cas', 'Anna', 'Bram', 'Daan'].map((naam) => ({ id: naam, user_id: naam, naam, totaalscore: 0, wacht_op: true }))
  const tel = (stemmen?: Record<string, number>) =>
    telStemmen({ nummer: 1, vraagtekst: 'Wie?', antwoorden: [], stemmen }, spelers).map((r) => [r.speler.naam, r.aantal])
  expect(tel({ Cas: 2, Anna: 2, Bram: 3 })).toEqual([['Bram', 3], ['Anna', 2], ['Cas', 2]])
  expect(tel({})).toEqual([])
  expect(tel()).toEqual([])
})
