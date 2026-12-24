import { expect, test } from 'vitest'
import { parseVragen } from '../src/lib/parser'

test('leest vraag en meerdere antwoorden, slaat lege regels over', () => {
  const { vragen, fouten } = parseVragen('Hoofdstad van Frankrijk ; Parijs / Paris\r\n\n2+2? ; 4')
  expect(fouten).toEqual([])
  expect(vragen).toEqual([
    { regel: 1, vraag: 'Hoofdstad van Frankrijk', antwoorden: ['Parijs', 'Paris'] },
    { regel: 3, vraag: '2+2?', antwoorden: ['4'] },
  ])
})

test('meldt kapotte regels met het juiste regelnummer', () => {
  const { vragen, fouten } = parseVragen('geen scheiding\n ; antwoord\nvraag ; \nvraag ; / ')
  expect(vragen).toEqual([])
  expect(fouten.map((f) => f.regel)).toEqual([1, 2, 3, 4])
})

test('splitst op de laatste puntkomma en waarschuwt', () => {
  const [v] = parseVragen('Kies; rood of blauw? ; blauw').vragen
  expect(v.vraag).toBe('Kies; rood of blauw?')
  expect(v.antwoorden).toEqual(['blauw'])
  expect(v.waarschuwing).toBeTruthy()
})

test('escapes voor / en ;', () => {
  const [v] = parseVragen('Band van Highway to Hell ; AC\\/DC / ACDC').vragen
  expect(v.antwoorden).toEqual(['AC/DC', 'ACDC'])
  expect(v.waarschuwing).toBeUndefined()
  expect(parseVragen('Leesteken? ; \\;').vragen[0].antwoorden).toEqual([';'])
})

test('waarschuwt bij AC/DC zonder escape en bij dubbele vragen', () => {
  const { vragen } = parseVragen('Band? ; AC/DC\nband? ; Queen')
  expect(vragen[0].waarschuwing).toMatch(/losse antwoorden/)
  expect(vragen[1].waarschuwing).toMatch(/regel 1/)
})

test('30 vragen, en maximaal 100', () => {
  const maak = (n: number) => Array.from({ length: n }, (_, i) => `Vraag ${i} ; ${i}`).join('\n')
  expect(parseVragen(maak(30)).vragen).toHaveLength(30)
  expect(parseVragen(maak(101)).fouten).toHaveLength(1)
})

test('verdeelt in rondes, automatisch of met kopregels', () => {
  const lijst = Array.from({ length: 25 }, (_, i) => `Vraag ${i} ; ${i}`)
  const vorm = (t: string, n?: number) => parseVragen(t, n).rondes.map((r) => [r.naam, r.vragen.length])
  expect(vorm(lijst.join('\n'))).toEqual([['Ronde 1', 10], ['Ronde 2', 10], ['Ronde 3', 5]])
  expect(vorm(lijst.join('\n'), 25)).toEqual([['Ronde 1', 25]])
  expect(vorm(['# Muziek', lijst[0], '#', lijst[1], lijst[2], '# Leeg'].join('\n'))).toEqual([['Muziek', 1], ['Ronde 2', 2]])
  expect(vorm('')).toEqual([])
})
