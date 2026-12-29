import { expect, test } from 'vitest'
import { verstErnaast } from '../src/lib/verst'

const verst = (...afwijkingen: (number | null)[]) =>
  verstErnaast(afwijkingen.map((afwijking, i) => ({ id: `${i}`, nummer: 1, player_id: `${i}`, tekst: 'x', correct: false, afwijking, ingediend_op: '' })))
    .map((a) => a.id)

test('vindt wie er het verst naast zit', () => {
  expect(verst(4, 9, null)).toEqual(['1'])
  expect(verst(9, 4, 9)).toEqual(['0', '2'])
  expect(verst(0, 0)).toEqual([])
  expect(verst(null, null)).toEqual([])
  expect(verst()).toEqual([])
})
