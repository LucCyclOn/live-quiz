import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { fuzzystrmatch } from '@electric-sql/pglite/contrib/fuzzystrmatch'
import { expect, test } from 'vitest'
import { isGoed } from '../demo/server'

// De demo kijkt na in TypeScript; dat moet hetzelfde oordeel geven als het echte SQL-script.
test('demo kijkt hetzelfde na als de database', async () => {
  const db = await PGlite.create({ extensions: { fuzzystrmatch } })
  await db.exec(`
    create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create publication supabase_realtime;`)
  await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'))

  const teksten = ['Parijs', ' PARIJS!! ', 'Pariijs', 'Parys', 'Rome', 'Rmoe', 'Romee', '5', 'vijf', '05', '-5', '22', 'Tweeëntwintig',
    'één', '1', 'vijf broers', '5 broers', '10000', '10.000', '10001', '1.000.000', 'miljoen', '3,5', '3.5', '3.50', '35', '0.125', '0,125',
    '1939 - 1945', '1939-1945', '1939-1946', 'Apollo 11', 'apolo 11', 'apollo 12', 'new-york', 'New York', 'fotos maken', "foto's maken",
    'Citroën', 'citroen', 'twaalf', 'twalf', 'AC/DC', 'acdc', 'C', 'C++', 'C#', '?', '!', '50%', '50', 'Bjørk', 'Bjork', 'Straße', 'strasse',
    'de Seine', 'De Sene', 'driehonderd', '300', '12 13', '1213', '€ 5', '²', '', ' ']
  const paren = teksten.flatMap((a) => teksten.filter((g) => g.trim()).map((g) => [a, g]))
  const { rows } = await db.query<{ goed: boolean }>(
    `select intern.is_goed(x->>0, array[x->>1]) as goed from jsonb_array_elements($1::jsonb) with ordinality as t(x, n) order by n`,
    [JSON.stringify(paren)])
  expect(paren.filter(([a, g], i) => isGoed(a, [g]) !== rows[i].goed)).toEqual([])
}, 60_000)
