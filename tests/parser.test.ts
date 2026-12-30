import { expect, test } from 'vitest'
import { metNummer, parseVragen, splitsNummer, toonMarge } from '../src/lib/parser'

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

test('leest de marge bij een inschattingsvraag', () => {
  const lees = (a: string) => parseVragen(`Vraag ; ${a}`)
  expect(lees('99% [95-100]').vragen).toEqual([{ regel: 1, vraag: 'Vraag', antwoorden: ['99%'], marge: { van: 95, tot: 100 } }])
  for (const [a, van, tot] of [
    ['99% [95% t/m 100%]', 95, 100], ['3,5 [3,25 – 4]', 3.25, 4], ['€ 12.000 [€ 10.000 - € 15.000]', 10000, 15000],
    ['-5 [-10--1]', -10, -1], ['0.125 [0.100 tot 0.2]', 0.1, 0.2],
  ] as const) {
    expect(lees(a).vragen[0].marge, a).toEqual({ van, tot })
    expect(lees(a).vragen[0].waarschuwing, a).toBeUndefined()
  }
  expect(lees('Help! [album]').vragen[0]).toMatchObject({ antwoorden: ['Help! [album]'] })
  expect(lees('9 [95-100]').vragen[0].waarschuwing).toMatch(/buiten de marge/)
  for (const kapot of ['99 [100-95]', '99 [95]', '99 [95-100', '[95-100]', '99 [1-2] / 98 [3-4]', '9 [1,2,3-4]'])
    expect(lees(kapot).fouten, kapot).toHaveLength(1)
})

test('toont de marge zonder punt in jaartallen', () => {
  expect(toonMarge({ van: 1940, tot: 1950 })).toBe('1940 t/m 1950')
  expect(toonMarge({ van: 0.5, tot: 10000 })).toBe('0,5 t/m 10.000')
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

test('stemronde: alleen vragen, zonder antwoord', () => {
  const { rondes, fouten } = parseVragen("# Muziek\nBand? ; Queen\n# Who's most likely to [stemmen]\nWie komt te laat?\nWie wordt beroemd? ;\nWie lacht ; Anna\n# Slot\nVraag ; 1")
  expect(fouten).toEqual([])
  expect(rondes.map((r) => [r.naam, r.vragen.length, r.stemmen])).toEqual([
    ['Muziek', 1, undefined], ["Who's most likely to", 3, true], ['Slot', 1, undefined]])
  const v = rondes[1].vragen
  expect(v[0]).toEqual({ regel: 4, vraag: 'Wie komt te laat?', antwoorden: [] })
  expect(v[1].vraag).toBe('Wie wordt beroemd?')
  expect(v[2].waarschuwing).toMatch(/hele regel/)
  expect(parseVragen('# Stemmen\nWie komt te laat?').fouten[0].melding).toMatch(/\[stemmen\]/)
})

test('punten per ronde staan achter de naam', () => {
  const { rondes, fouten } = parseVragen('# Muziek\nBand? ; Queen\n# Ronde 3: AI slop [2 punten]\nEcht of AI? ; AI\n# Slot [1 punt]\nVraag ; 1')
  expect(fouten).toEqual([])
  expect(rondes.map((r) => [r.naam, r.punten])).toEqual([['Muziek', undefined], ['Ronde 3: AI slop', 2], ['Slot', undefined]])
  expect(parseVragen('# AI [0 punten]\nEcht of AI? ; AI').fouten[0]).toMatchObject({ regel: 1, melding: expect.stringMatching(/1 tot 10 punten/) })
})

test('eigen nummer van de host vooraan de vraag', () => {
  expect(splitsNummer('2.1 Hoeveel procent?')).toEqual({ eigen: '2.1', tekst: 'Hoeveel procent?' })
  expect(splitsNummer('5. Twee moeders')).toEqual({ eigen: '5', tekst: 'Twee moeders' })
  for (const t of ['7 dwergen: wie mist er?', '10.000 meter schaatsen: wie won?', '3,5 is de helft van?', '2.1', 'Wie won in 2.1 seconden?', ''])
    expect(splitsNummer(t), t).toEqual({ tekst: t })
  expect(metNummer(7, '2.1 Hoeveel?')).toBe('2.1 Hoeveel?')
  expect(metNummer(7, 'Hoeveel?')).toBe('7. Hoeveel?')
})
