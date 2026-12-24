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

describe('spelverloop en beveiliging', () => {
  let game: any
  const doeMee = (u: string, naam: string) => als(u, 'select * from doe_mee($1, $2)', [game.code, naam])
  const start = (n: number, u = HOST) => als(u, 'select * from start_ronde($1, $2)', [game.id, n])
  const sluit = (n: number, u = HOST) => als(u, 'select * from sluit_ronde($1, $2)', [game.id, n])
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

  test('deelnemen: opnieuw laden behoudt speler, namen zijn uniek', async () => {
    const [weer] = await doeMee(ANNA, 'Iets anders')
    expect(weer.naam).toBe('Anna')
    await expect(doeMee(VREEMDE, 'anna')).rejects.toThrow('al bezet')
    await expect(doeMee(HOST, 'Host')).rejects.toThrow('host van dit spel')
    await expect(als(VREEMDE, `select doe_mee('NOPE', 'X')`)).rejects.toThrow('bestaat niet')
  })

  test('vragen, goede antwoorden en andermans antwoord pas zichtbaar bij de uitslag', async () => {
    expect(await zieVragen(HOST)).toBe(3)
    await start(1)
    await antwoord(ANNA, 1, 'Parijs')
    expect(await zieVragen(ANNA)).toBe(0)
    expect(await zieAntwoorden(ANNA)).toHaveLength(1)
    expect(await zieAntwoorden(BRAM)).toHaveLength(0)
    await sluit(1)
    expect(await zieVragen(ANNA)).toBe(0)
    expect(await zieAntwoorden(ANNA)).toHaveLength(0) // anders lekt 'correct' voor een heropening
    expect(await scores()).toEqual({ Anna: 0, Bram: 0 })
    await toon()
    expect(await zieVragen(ANNA)).toBe(2)
    expect(await zieAntwoorden(BRAM)).toHaveLength(1)
    expect(await scores()).toEqual({ Anna: 1, Bram: 0 })
    await start(2)
    expect(await zieVragen(ANNA)).toBe(2)
    for (const t of ['games', 'players', 'questions', 'answers'])
      expect(await als(VREEMDE, `select * from ${t}`)).toEqual([])
  })

  test('niemand kan rechtstreeks schrijven', async () => {
    for (const u of [HOST, ANNA]) {
      await expect(als(u, 'update players set totaalscore = 9999')).rejects.toThrow('permission denied')
      await expect(als(u, 'delete from answers')).rejects.toThrow('permission denied')
      await expect(als(u, `select intern.is_goed('a', array['a'])`)).rejects.toThrow('permission denied')
    }
    await expect(als(null, 'select * from games')).rejects.toThrow('permission denied')
  })

  test('antwoord aanpassen kan alleen in de open ronde en blijft één rij', async () => {
    await expect(antwoord(ANNA, 1, 'Parijs')).rejects.toThrow('gesloten')
    await start(1)
    await antwoord(ANNA, 1, 'Lyon')
    await antwoord(ANNA, 1, 'Parijs')
    expect((await zieAntwoorden(ANNA)).map((a) => a.tekst)).toEqual(['Parijs'])
    await expect(antwoord(ANNA, 3, '5')).rejects.toThrow('gesloten')
    await expect(antwoord(VREEMDE, 1, 'Parijs')).rejects.toThrow('doet niet mee')
    await sluit(1)
    await expect(antwoord(BRAM, 1, 'Parijs')).rejects.toThrow('gesloten')
  })

  test('gewist antwoord is fout', async () => {
    await start(1)
    await antwoord(ANNA, 1, 'Parijs')
    await antwoord(ANNA, 1, '  ')
    await sluit(1)
    await toon()
    expect(await scores()).toEqual({ Anna: 0, Bram: 0 })
  })

  test('alleen de host stuurt het spel, in de juiste volgorde', async () => {
    await expect(start(1, ANNA)).rejects.toThrow('Alleen de host')
    await expect(start(2)).rejects.toThrow('kan nu niet')
    await start(1)
    await start(1) // dubbele klik is onschadelijk
    await expect(sluit(1, ANNA)).rejects.toThrow('Alleen de host')
    await expect(toon()).rejects.toThrow('Sluit eerst')
    await sluit(1)
    await expect(toon(ANNA)).rejects.toThrow('Alleen de host')
    await als(HOST, 'select heropen_ronde($1)', [game.id])
    await antwoord(BRAM, 2, 'Rome')
    expect((await zieAntwoorden(BRAM))[0].correct).toBeNull()
    await sluit(1)
    await toon()
    await expect(als(HOST, 'select heropen_ronde($1)', [game.id])).rejects.toThrow('niet meer open')
    await expect(start(3)).rejects.toThrow('kan nu niet')
  })

  test('handmatig beoordelen past de score direct aan; afronden', async () => {
    const beoordeel = (u: string, ids: string[], goed: boolean) =>
      als(u, 'select beoordeel($1, $2, $3)', [game.id, ids, goed])
    await start(1)
    await antwoord(ANNA, 1, 'Lichtstad')
    await antwoord(BRAM, 1, 'lichtstad')
    await antwoord(BRAM, 2, 'Rome')
    const ids = (await zieAntwoorden(HOST)).filter((a) => a.nummer === 1).map((a) => a.id)
    await sluit(1)
    await expect(beoordeel(ANNA, ids, true)).rejects.toThrow('Alleen de host')
    await beoordeel(HOST, ids, true)
    expect(await scores()).toEqual({ Anna: 0, Bram: 0 }) // nog geheim
    await toon()
    expect(await scores()).toEqual({ Anna: 1, Bram: 2 })
    await beoordeel(HOST, ids, false)
    expect(await scores()).toEqual({ Anna: 0, Bram: 1 })

    await start(2)
    await antwoord(ANNA, 3, 'vijf')
    await expect(als(HOST, 'select rond_spel_af($1)', [game.id])).rejects.toThrow('Toon eerst')
    await sluit(2)
    await toon()
    const [g] = await als(HOST, 'select * from rond_spel_af($1)', [game.id])
    expect(g.status).toBe('klaar')
    expect(await scores()).toEqual({ Anna: 1, Bram: 1 })
  })
})
