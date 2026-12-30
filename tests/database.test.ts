import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { fuzzystrmatch } from '@electric-sql/pglite/contrib/fuzzystrmatch'
import { beforeAll, beforeEach, describe, expect, test } from 'vitest'

// Draait het echte schema.sql in een lokale Postgres, met een nagebootste auth-laag van Supabase.
let db: PGlite
const HOST = '00000000-0000-0000-0000-000000000001'
const ANNA = '00000000-0000-0000-0000-00000000000a'
const BRAM = '00000000-0000-0000-0000-00000000000b'
const VREEMDE = '00000000-0000-0000-0000-00000000000f'
const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8')

async function als(user: string | null, sql: string, params: unknown[] = []): Promise<any[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('test.uid', $1, true)`, [user ?? ''])
    await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`)
    return (await tx.query(sql, params)).rows as any[]
  })
}
const beheer = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as any[]

beforeAll(async () => {
  db = await PGlite.create({ extensions: { fuzzystrmatch } })
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    create publication supabase_realtime;
  `)
  await db.exec(schema)
  await db.exec(schema) // opnieuw uitvoeren moet kunnen
}, 60_000)

describe('antwoordcontrole', () => {
  test.each<[string, string[], boolean]>([
    ['parijs', ['Parijs'], true],
    ['  PARIJS!! ', ['Parijs'], true],
    ['Paris', ['Parijs', 'Paris'], true],
    ['Pariijs', ['Parijs'], true],
    ['Parys', ['Parijs'], false],
    ['Rmoe', ['Rome'], false],
    ['Romee', ['Rome'], false],
    ['5', ['vijf'], true],
    ['vijf', ['5'], true],
    ['Tweeëntwintig', ['22'], true],
    ['één', ['1'], true],
    ['vijf broers', ['5 broers'], true],
    ['6', ['5'], false],
    ['10001', ['10000'], false],
    ['10.000', ['10000'], true],
    ['1.000.000', ['1000000'], true],
    ['3,5', ['3.5'], true],
    ['0.125', ['0,125'], true],
    ['35', ['3,5'], false],
    ['-5', ['5'], false],
    ['1939 - 1945', ['1939-1945'], true],
    ['1939-1946', ['1939-1945'], false],
    ['apolo 11', ['Apollo 11'], true],
    ['apollo 12', ['Apollo 11'], false],
    ['new-york', ['New York'], true],
    ['newyork', ['New York'], true],
    ['fotos maken', ["foto's maken"], true],
    ['Citroen', ['Citroën'], true],
    ['twalf', ['twaalf'], true],
    ['en hond', ['een hond'], true],
    ['acdc', ['AC/DC'], true],
    ['C', ['C++'], false],
    ['?', ['!'], false],
    ['50', ['50%'], true],
    ['x'.repeat(200), ['Parijs'], false],
  ])('%s bij %j is %s', async (antwoord, goede, verwacht) => {
    const [r] = await beheer('select intern.is_goed($1, $2) as goed', [antwoord, goede])
    expect(r.goed).toBe(verwacht)
  })
})

describe('marge bij inschattingsvragen', () => {
  test.each<[string, number, number, boolean]>([
    ['95', 95, 100, true],
    ['100%', 95, 100, true],
    ['95,5', 95, 100, true],
    ['95 procent', 95, 100, true],
    ['ongeveer 96', 95, 100, true],
    ['vijfennegentig', 95, 100, true],
    ['94,9', 95, 100, false],
    ['101', 95, 100, false],
    ['geen idee', 95, 100, false],
    ['', 95, 100, false],
    ['90 of 96', 95, 100, false],
    ['95-100', 95, 100, false],
    ['96 is een gok', 95, 100, true],
    ['300km2', 250, 350, true],
    ['10 000', 9000, 11000, true],
    ['10.000', 9000, 11000, true],
    ['1,5 miljoen', 1000000, 2000000, true],
    ['twee miljoen', 1000000, 2000000, true],
    ['miljoen', 1000000, 2000000, true],
    ['ongeveer duizend', 900, 1100, true],
    ['5 miljoen', 1, 10, false],
    ['-5', -10, -1, true],
    ['5', -10, -1, false],
  ])('%s binnen %d t/m %d is %s', async (antwoord, van, tot, verwacht) => {
    const [r] = await beheer('select intern.in_marge($1, $2, $3) as goed', [antwoord, van, tot])
    expect(r.goed).toBe(verwacht)
  })

  test('zonder marge keurt hij niets goed', async () => {
    expect((await beheer(`select intern.in_marge('95', null, null) as goed`))[0].goed).toBe(false)
  })
})

describe('spelverloop en beveiliging', () => {
  let game: any
  const doeMee = (u: string, naam: string) => als(u, 'select * from doe_mee($1, $2)', [game.code, naam])
  const start = (n: number, u = HOST) => als(u, 'select * from start_ronde($1, $2)', [game.id, n])
  const open = (n: number, u = HOST) => als(u, 'select * from open_vraag($1, $2)', [game.id, n])
  const sluit = (n: number, u = HOST) => als(u, 'select * from sluit_vraag($1, $2)', [game.id, n])
  const wachtOp = async (naam: string, wacht: boolean, u = HOST) => {
    const [p] = await beheer('select id from players where game_id = $1 and naam = $2', [game.id, naam])
    return als(u, 'select wacht_op_speler($1, $2, $3)', [game.id, p.id, wacht])
  }
  const stand = async () => {
    const [g] = await als(ANNA, 'select status, huidige_vraag, vraag_open from games where id = $1', [game.id])
    return [g.status, g.huidige_vraag, g.vraag_open]
  }
  const toon = (u = HOST) => als(u, 'select * from toon_uitslag($1)', [game.id])
  const antwoord = (u: string, n: number, t: string) => als(u, 'select geef_antwoord($1, $2, $3)', [game.id, n, t])
  const zieAntwoorden = (u: string) => als(u, 'select * from answers where game_id = $1 order by nummer', [game.id])
  const zieVragen = async (u: string) => (await als(u, 'select * from questions where game_id = $1', [game.id])).length
  const scores = async () => Object.fromEntries(
    (await als(ANNA, 'select naam, totaalscore from players where game_id = $1', [game.id])).map((p) => [p.naam, p.totaalscore]))

  beforeEach(async () => {
    ;[game] = await als(HOST, 'select * from maak_spel($1::jsonb)', [JSON.stringify([
      { naam: 'Aardrijkskunde', vragen: [
        { vraag: 'Hoofdstad van Frankrijk', antwoorden: ['Parijs', 'Paris'] },
        { vraag: 'Hoofdstad van Italië', antwoorden: ['Rome'] },
      ] },
      { vragen: [{ vraag: 'Vingers aan een hand', antwoorden: ['5'] }] },
    ])])
    await doeMee(ANNA, 'Anna')
    await doeMee(BRAM, 'Bram')
  })

  test('maakt spel met leesbare code en rondes', () => {
    expect(game.code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/)
    expect(game.rondes).toEqual([
      { naam: 'Aardrijkskunde', van: 1, tot: 2 },
      { naam: 'Ronde 2', van: 3, tot: 3 },
    ])
  })

  test('weigert ongeldige spellen', async () => {
    await expect(als(HOST, `select maak_spel('[]')`)).rejects.toThrow('minstens één ronde')
    await expect(als(HOST, `select maak_spel('[{"vragen":[]}]')`)).rejects.toThrow('geen vragen')
    await expect(als(HOST, `select maak_spel('[{"vragen":[{"vraag":"x","antwoorden":[" "]}]}]')`)).rejects.toThrow('geen antwoord')
    await expect(als(null, `select maak_spel('[]')`)).rejects.toThrow('permission denied')
  })

  test('antwoord binnen de marge levert een punt op; de marge blijft geheim tot de vraag dicht is', async () => {
    const maak = (marge: unknown) => als(HOST, 'select * from maak_spel($1::jsonb)',
      [JSON.stringify([{ vragen: [{ vraag: 'Hoeveel procent?', antwoorden: ['99%'], marge }] }])])
    await expect(maak({ van: 95 })).rejects.toThrow('marge van vraag 1')
    await expect(maak({ van: 100, tot: 95 })).rejects.toThrow('marge van vraag 1')
    ;[game] = await maak({ van: 95, tot: 100 })
    await doeMee(ANNA, 'Anna')
    await doeMee(BRAM, 'Bram')
    await start(1)
    await antwoord(ANNA, 1, '95%')
    expect(await zieVragen(ANNA)).toBe(0)
    await antwoord(BRAM, 1, '94')
    await sluit(1)
    expect(await scores()).toEqual({ Anna: 1, Bram: 0 })
    const [v] = await als(BRAM, 'select marge_van::int, marge_tot::int from questions where game_id = $1', [game.id])
    expect(v).toEqual({ marge_van: 95, marge_tot: 100 })
    const afwijking = async () => (await als(ANNA, 'select afwijking::float from answers where game_id = $1 order by afwijking', [game.id])).map((a) => a.afwijking)
    expect(await afwijking()).toEqual([4, 5])

    ;[game] = await maak({ van: 95, tot: 100 })
    await doeMee(ANNA, 'Anna')
    await doeMee(BRAM, 'Bram')
    await start(1)
    await antwoord(ANNA, 1, 'negentig procent')
    expect(await afwijking()).toEqual([null]) // open vraag verraadt niets
    await antwoord(BRAM, 1, '')
    await sluit(1)
    expect(await afwijking()).toEqual([9, null])
  })

  test('stemronde: telt anoniem en zonder punten, tot de host de vraag sluit', async () => {
    ;[game] = await als(HOST, 'select * from maak_spel($1::jsonb)', [JSON.stringify([
      { naam: 'Wie', stemmen: true, vragen: [{ vraag: 'Wie komt te laat?', antwoorden: [] }, { vraag: 'Wie zingt vals?' }] },
      { vragen: [{ vraag: 'Vingers aan een hand', antwoorden: ['5'] }] },
    ])])
    expect(game.rondes).toEqual([{ naam: 'Wie', van: 1, tot: 2, stemmen: true }, { naam: 'Ronde 2', van: 3, tot: 3 }])
    const [anna] = await doeMee(ANNA, 'Anna')
    const [bram] = await doeMee(BRAM, 'Bram')
    const uitslag = async (u: string) =>
      (await als(u, 'select stemmen from questions where game_id = $1 and nummer < 3 order by nummer', [game.id])).map((v) => v.stemmen)

    await start(1)
    await expect(antwoord(ANNA, 1, 'Bram')).rejects.toThrow('Kies een speler')
    await expect(antwoord(ANNA, 1, VREEMDE)).rejects.toThrow('Kies een speler')
    await antwoord(ANNA, 1, bram.id)
    await antwoord(ANNA, 1, anna.id) // een stem staat vast
    expect(await uitslag(ANNA)).toEqual([])
    expect((await zieAntwoorden(HOST)).map((a) => a.tekst)).toEqual(['']) // ook de host ziet geen keuze
    await antwoord(BRAM, 1, bram.id) // op jezelf mag
    expect(await stand()).toEqual(['ronde_actief', 1, true]) // iedereen stemde, toch nog open
    expect(await uitslag(ANNA)).toEqual([])
    await sluit(1)
    expect(await stand()).toEqual(['ronde_actief', 2, false])
    expect(await uitslag(ANNA)).toEqual([{ [bram.id]: 2 }])
    expect((await zieAntwoorden(ANNA)).map((a) => [a.tekst, a.correct])).toEqual([['', null], ['', null]])
    for (const u of [HOST, ANNA])
      await expect(als(u, 'select * from intern.stemmen')).rejects.toThrow('permission denied')

    await open(2)
    await sluit(2)
    expect(await uitslag(BRAM)).toEqual([{ [bram.id]: 2 }, {}])
    await toon()
    expect(await scores()).toEqual({ Anna: 0, Bram: 0 })
    await start(2)
    await antwoord(ANNA, 3, '5')
    await antwoord(BRAM, 3, '4')
    await sluit(3)
    expect(await scores()).toEqual({ Anna: 1, Bram: 0 })
  })

  test('ronde met 2 punten per goed antwoord telt dubbel, andere rondes niet', async () => {
    const maak = (punten: number) => als(HOST, 'select * from maak_spel($1::jsonb)', [JSON.stringify([
      { naam: 'Gewoon', vragen: [{ vraag: 'Hoofdstad van Italië', antwoorden: ['Rome'] }] },
      { naam: 'AI slop', punten, vragen: [{ vraag: 'Vingers aan een hand', antwoorden: ['5'] }] },
    ])])
    await expect(maak(0)).rejects.toThrow('1 tot 10 punten')
    ;[game] = await maak(2)
    expect(game.rondes).toEqual([{ naam: 'Gewoon', van: 1, tot: 1 }, { naam: 'AI slop', van: 2, tot: 2, punten: 2 }])
    await doeMee(ANNA, 'Anna')
    await doeMee(BRAM, 'Bram')
    await start(1)
    await antwoord(ANNA, 1, 'Rome')
    await antwoord(BRAM, 1, 'Rome')
    await sluit(1)
    await toon()
    await start(2)
    await antwoord(ANNA, 2, '5')
    await antwoord(BRAM, 2, '4')
    await sluit(2)
    expect(await scores()).toEqual({ Anna: 3, Bram: 1 })
    const fout = (await zieAntwoorden(HOST)).find((a) => a.tekst === '4')
    await als(HOST, 'select beoordeel($1, $2, true)', [game.id, [fout.id]])
    expect(await scores()).toEqual({ Anna: 3, Bram: 3 })
  })

  test('deelnemen: opnieuw laden behoudt speler, namen zijn uniek', async () => {
    const [weer] = await doeMee(ANNA, 'Iets anders')
    expect(weer.naam).toBe('Anna')
    await expect(doeMee(VREEMDE, 'anna')).rejects.toThrow('al bezet')
    await expect(doeMee(HOST, 'Host')).rejects.toThrow('host van dit spel')
    await expect(als(VREEMDE, `select doe_mee('NOPE', 'X')`)).rejects.toThrow('bestaat niet')
  })

  test('vraag blijft open als iedereen heeft geantwoord; pas als de host sluit ziet iedereen goed of fout', async () => {
    expect(await zieVragen(HOST)).toBe(3)
    await start(1)
    expect(await stand()).toEqual(['ronde_actief', 1, true])
    await antwoord(ANNA, 1, 'Parijs')
    expect(await stand()).toEqual(['ronde_actief', 1, true])
    expect(await zieVragen(ANNA)).toBe(0)
    expect((await zieAntwoorden(ANNA)).map((a) => [a.tekst, a.correct])).toEqual([['Parijs', null]])
    expect(await zieAntwoorden(BRAM)).toHaveLength(0)
    await antwoord(BRAM, 1, 'Lyon')
    expect(await stand()).toEqual(['ronde_actief', 1, true])
    expect(await zieVragen(ANNA)).toBe(0)
    expect((await zieAntwoorden(ANNA)).map((a) => a.correct)).toEqual([null])
    await sluit(1)
    expect((await zieAntwoorden(ANNA)).map((a) => a.afwijking)).toEqual([null, null]) // geen marge
    expect(await stand()).toEqual(['ronde_actief', 2, false])
    expect(await zieVragen(ANNA)).toBe(1) // vraag 2 blijft geheim
    expect((await zieAntwoorden(BRAM)).map((a) => [a.tekst, a.correct])).toEqual([['Parijs', true], ['Lyon', false]])
    expect(await scores()).toEqual({ Anna: 1, Bram: 0 })
    for (const t of ['games', 'players', 'questions', 'answers'])
      expect(await als(VREEMDE, `select * from ${t}`)).toEqual([])
  })

  test('spelers lezen de tekst van alleen de open vraag, zonder het antwoord', async () => {
    const lees = (u: string | null) => als(u, 'select * from lees_open_vraag($1)', [game.id])
    expect(await lees(ANNA)).toEqual([]) // nog niet gestart
    await start(1)
    for (const u of [ANNA, HOST]) expect(await lees(u)).toEqual([{ nummer: 1, vraagtekst: 'Hoofdstad van Frankrijk' }])
    expect(await zieVragen(ANNA)).toBe(0) // de rij met het antwoord blijft dicht
    expect(await lees(VREEMDE)).toEqual([])
    await expect(lees(null)).rejects.toThrow('permission denied')
    await sluit(1)
    expect(await lees(ANNA)).toEqual([]) // vraag 2 blijft geheim tot de host hem opent
    await open(2)
    expect(await lees(ANNA)).toEqual([{ nummer: 2, vraagtekst: 'Hoofdstad van Italië' }])
  })

  test('niemand kan vooruit: de host opent elke volgende vraag', async () => {
    await start(1)
    await expect(antwoord(ANNA, 2, 'Rome')).rejects.toThrow('niet open')
    await expect(open(2)).rejects.toThrow('kan nu niet open')
    await antwoord(ANNA, 1, 'Parijs')
    await antwoord(BRAM, 1, '') // weet ik niet
    await sluit(1)
    await expect(antwoord(ANNA, 2, 'Rome')).rejects.toThrow('niet open')
    await expect(open(2, ANNA)).rejects.toThrow('Alleen de host')
    await open(2)
    await open(2) // dubbele klik is onschadelijk
    await antwoord(ANNA, 2, 'Rome')
    await antwoord(BRAM, 2, 'Rome')
    await sluit(2)
    expect(await stand()).toEqual(['ronde_nakijken', 3, false])
    expect(await zieVragen(ANNA)).toBe(2) // vraag 3 hoort bij de volgende ronde
    await expect(open(3)).rejects.toThrow('kan nu niet open')
    await toon()
    await start(2)
    expect(await stand()).toEqual(['ronde_actief', 3, true])
  })

  test('host sluit voordat iedereen klaar is; een dubbele klik slaat geen vraag over', async () => {
    await start(1)
    await expect(sluit(1, ANNA)).rejects.toThrow('Alleen de host')
    await sluit(1)
    await sluit(1)
    expect(await stand()).toEqual(['ronde_actief', 2, false])
    await expect(antwoord(BRAM, 1, 'Parijs')).rejects.toThrow('niet open')
  })

  test('wie weg is doet niet mee tot die weer antwoordt; de vraag blijft open', async () => {
    const doetMee = async () => (await beheer(`select wacht_op from players where game_id = $1 and naam = 'Bram'`, [game.id]))[0].wacht_op
    await start(1)
    await expect(wachtOp('Bram', false, ANNA)).rejects.toThrow('Alleen de host')
    await antwoord(ANNA, 1, 'Parijs')
    await wachtOp('Bram', false) // was de laatste
    expect(await doetMee()).toBe(false)
    expect(await stand()).toEqual(['ronde_actief', 1, true])
    await antwoord(BRAM, 1, 'Rome')
    expect(await doetMee()).toBe(true)
    expect(await stand()).toEqual(['ronde_actief', 1, true])
  })

  test('wie als eerste goed antwoordt, deelt één slok uit', async () => {
    const id = async (naam: string) => (await beheer('select id from players where game_id = $1 and naam = $2', [game.id, naam]))[0].id
    const anna = await id('Anna'), bram = await id('Bram')
    const slok = (u: string, n: number, voor: string) => als(u, 'select geef_slok($1, $2, $3)', [game.id, n, voor])
    const gegeven = async (n: number) => (await zieAntwoorden(ANNA)).filter((a) => a.nummer === n && a.slok_voor).map((a) => [a.player_id, a.slok_voor])

    await start(1)
    await antwoord(BRAM, 1, 'Parijs')
    await expect(slok(BRAM, 1, anna)).rejects.toThrow('geen slok meer') // nog open: verraadt niets
    await antwoord(ANNA, 1, 'Parijs')
    await sluit(1)
    await expect(slok(ANNA, 1, bram)).rejects.toThrow('als eerste')
    await expect(slok(VREEMDE, 1, bram)).rejects.toThrow('doet niet mee')
    await expect(slok(BRAM, 1, bram)).rejects.toThrow('Kies een andere')
    await expect(slok(BRAM, 1, VREEMDE)).rejects.toThrow('Kies een andere')
    await slok(BRAM, 1, anna)
    await slok(BRAM, 1, anna) // dubbele tik is onschadelijk
    expect(await gegeven(1)).toEqual([[bram, anna]])

    // Alsnog afgekeurd na het uitdelen: er komt geen tweede slok.
    const [b] = (await zieAntwoorden(HOST)).filter((a) => a.player_id === bram)
    await als(HOST, 'select beoordeel($1, $2, false)', [game.id, [b.id]])
    await expect(slok(ANNA, 1, bram)).rejects.toThrow('al een slok')

    await open(2)
    await antwoord(BRAM, 2, 'Milaan')
    await antwoord(ANNA, 2, 'Rome') // de eerste goede, niet de eerste
    await sluit(2)
    await expect(slok(BRAM, 2, anna)).rejects.toThrow('als eerste')
    await slok(ANNA, 2, bram) // ook na de laatste vraag van de ronde
    expect(await gegeven(2)).toEqual([[anna, bram]])
  })

  test('geen slok uitdelen bij een inschattingsvraag of als de volgende vraag open is', async () => {
    await start(1)
    await antwoord(ANNA, 1, 'Parijs')
    await antwoord(BRAM, 1, '')
    await sluit(1)
    const [bram] = await beheer(`select id from players where game_id = $1 and naam = 'Bram'`, [game.id])
    const slok = () => als(ANNA, 'select geef_slok($1, 1, $2)', [game.id, bram.id])
    await beheer('update questions set marge_van = 1, marge_tot = 2 where game_id = $1 and nummer = 1', [game.id])
    await expect(slok()).rejects.toThrow('als eerste')
    await beheer('update questions set marge_van = null, marge_tot = null where game_id = $1 and nummer = 1', [game.id])
    await open(2)
    await expect(slok()).rejects.toThrow('geen slok meer')
  })

  test('niemand kan rechtstreeks schrijven', async () => {
    for (const u of [HOST, ANNA]) {
      await expect(als(u, 'update players set totaalscore = 9999')).rejects.toThrow('permission denied')
      await expect(als(u, 'delete from answers')).rejects.toThrow('permission denied')
      await expect(als(u, `select intern.is_goed('a', array['a'])`)).rejects.toThrow('permission denied')
    }
    await expect(als(null, 'select * from games')).rejects.toThrow('permission denied')
  })

  test('een antwoord staat vast; opnieuw versturen is onschadelijk', async () => {
    await expect(antwoord(ANNA, 1, 'Parijs')).rejects.toThrow('niet open')
    await start(1)
    await expect(antwoord(VREEMDE, 1, 'Parijs')).rejects.toThrow('doet niet mee')
    await antwoord(ANNA, 1, 'Lyon')
    await antwoord(ANNA, 1, 'Parijs')
    await antwoord(BRAM, 1, 'Parijs')
    await antwoord(BRAM, 1, 'Parijs') // antwoord kwam aan, bevestiging niet
    expect((await zieAntwoorden(HOST)).map((a) => a.tekst).sort()).toEqual(['Lyon', 'Parijs'])
  })

  test('alleen de host stuurt het spel, in de juiste volgorde', async () => {
    await expect(start(1, ANNA)).rejects.toThrow('Alleen de host')
    await expect(start(2)).rejects.toThrow('kan nu niet')
    await start(1)
    await start(1) // dubbele klik is onschadelijk
    await expect(toon()).rejects.toThrow('nog bezig')
    await sluit(1)
    await expect(start(2)).rejects.toThrow('kan nu niet')
    await open(2)
    await sluit(2)
    await expect(toon(ANNA)).rejects.toThrow('Alleen de host')
    await toon()
    await expect(start(3)).rejects.toThrow('kan nu niet')
  })

  test('alsnog goedkeuren werkt direct door in de score; afronden', async () => {
    const beoordeel = (u: string, ids: string[], goed: boolean) =>
      als(u, 'select beoordeel($1, $2, $3)', [game.id, ids, goed])
    await start(1)
    await antwoord(ANNA, 1, 'Lichtstad')
    const ids = async () => (await zieAntwoorden(HOST)).filter((a) => a.nummer === 1).map((a) => a.id)
    await beoordeel(HOST, await ids(), true) // open vraag: nog niets te beoordelen
    expect((await zieAntwoorden(ANNA))[0].correct).toBeNull()
    await antwoord(BRAM, 1, 'lichtstad')
    await sluit(1)
    expect(await scores()).toEqual({ Anna: 0, Bram: 0 })
    await expect(beoordeel(ANNA, await ids(), true)).rejects.toThrow('Alleen de host')
    await beoordeel(HOST, await ids(), true)
    expect(await scores()).toEqual({ Anna: 1, Bram: 1 })
    await open(2)
    await antwoord(BRAM, 2, 'Rome')
    await antwoord(ANNA, 2, '')
    await sluit(2)
    expect(await scores()).toEqual({ Anna: 1, Bram: 2 })
    await beoordeel(HOST, await ids(), false)
    expect(await scores()).toEqual({ Anna: 0, Bram: 1 })
    await toon()

    await start(2)
    await antwoord(ANNA, 3, 'vijf')
    await expect(als(HOST, 'select rond_spel_af($1)', [game.id])).rejects.toThrow('Toon eerst')
    await sluit(3)
    await toon()
    const [g] = await als(HOST, 'select * from rond_spel_af($1)', [game.id])
    expect(g.status).toBe('klaar')
    expect(await scores()).toEqual({ Anna: 1, Bram: 1 })
  })
})
