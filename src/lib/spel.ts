import { useCallback, useEffect, useRef, useState } from 'react'
import { splitsNummer, toonMarge } from './parser'
import { foutmelding, meldAan, supabase } from './supabase'

export interface Spel {
  id: string
  code: string
  host_id: string
  status: 'lobby' | 'ronde_actief' | 'ronde_nakijken' | 'ronde_klaar' | 'klaar'
  huidige_ronde: number
  /** De open of eerstvolgende vraag. Alle vragen met een lager nummer zijn dicht en nagekeken. */
  huidige_vraag: number
  vraag_open: boolean
  rondes: { naam: string; van: number; tot: number; stemmen?: boolean; punten?: number }[]
  aangemaakt_op: string
}
export interface Speler { id: string; user_id: string; naam: string; totaalscore: number; wacht_op: boolean }
export interface Vraagrij {
  nummer: number; vraagtekst: string; antwoorden: string[]; marge_van?: number | null; marge_tot?: number | null
  /** Alleen bij gesloten stemvragen: aantal stemmen per speler-id. */
  stemmen?: Record<string, number> | null
}
export interface Antwoord {
  id: string; nummer: number; player_id: string; tekst: string; correct: boolean | null
  /** Alleen bij gesloten inschattingsvragen: afstand tot het precieze antwoord. */
  afwijking?: number | null
  ingediend_op: string
  /** Aan wie deze speler, als snelste met het goede antwoord, een slok gaf. */
  slok_voor?: string | null
}

export interface SpelData {
  spel: Spel
  spelers: Speler[]
  /** Vragen en antwoorden van de huidige ronde, voor zover je ze mag zien. Snelste antwoord per vraag eerst. */
  vragen: Vraagrij[]
  antwoorden: Antwoord[]
  /** De tekst van de open vraag, zonder het antwoord. Leeg bij een database met een ouder schema.sql. */
  openVraag?: { nummer: number; vraagtekst: string }
}

export async function rpc<T = unknown>(functie: string, args: Record<string, unknown>): Promise<T> {
  await meldAan()
  const { data, error } = await supabase.rpc(functie, args)
  if (error) throw error
  return data as T
}

export async function mijnId(): Promise<string> {
  await meldAan()
  const { data } = await supabase.auth.getSession()
  return data.session!.user.id
}

export async function zoekSpel(code: string): Promise<Spel | null> {
  await meldAan()
  const { data, error } = await supabase.from('games').select('*').eq('code', code.toUpperCase()).limit(1)
  if (error) throw error
  return data[0] ?? null
}

export async function mijnSpellen(): Promise<Spel[]> {
  const { data, error } = await supabase
    .from('games').select('*').eq('host_id', await mijnId())
    .order('aangemaakt_op', { ascending: false }).limit(5)
  if (error) throw error
  return data
}

async function haalOp(gameId: string): Promise<SpelData | null> {
  await meldAan()
  const g = await supabase.from('games').select('*').eq('id', gameId).limit(1)
  if (g.error) throw g.error
  const spel = g.data[0] as Spel | undefined
  if (!spel) return null
  const ronde = spel.rondes[spel.huidige_ronde - 1] ?? { van: 0, tot: 0 }
  const [s, v, a, o] = await Promise.all([
    supabase.from('players').select('id,user_id,naam,totaalscore,wacht_op').eq('game_id', gameId).order('toegetreden_op'),
    supabase.from('questions').select('*').eq('game_id', gameId)
      .gte('nummer', ronde.van).lte('nummer', ronde.tot).order('nummer'),
    supabase.from('answers').select('*').eq('game_id', gameId)
      .gte('nummer', ronde.van).lte('nummer', ronde.tot).order('nummer').order('ingediend_op'),
    spel.vraag_open ? supabase.rpc('lees_open_vraag', { p_game: gameId }) : { data: [], error: null },
  ])
  // Zonder deze functie (ouder schema.sql) werkt de quiz gewoon door, alleen zonder vraagtekst.
  const fout = s.error ?? v.error ?? a.error ?? (o.error?.code === 'PGRST202' ? null : o.error)
  if (fout) throw fout
  return { spel, spelers: s.data!, vragen: v.data!, antwoorden: a.data!, openVraag: o.data?.[0] }
}

/**
 * Houdt een spel live bij. Realtime geeft een seintje, daarna halen we de stand opnieuw op:
 * zo gelden altijd de RLS-regels en maakt een gemist bericht niet uit.
 * Valt realtime weg, dan vragen we elke 3 seconden zelf.
 */
export function useSpel(gameId: string) {
  const [data, setData] = useState<SpelData | null | undefined>(undefined) // null = niet gevonden
  const [fout, setFout] = useState('')
  const volgnummer = useRef(0)

  const ververs = useCallback(async () => {
    const mijn = ++volgnummer.current
    try {
      const nieuw = await haalOp(gameId)
      if (mijn !== volgnummer.current) return
      setData(nieuw)
      setFout('')
    } catch (e) {
      if (mijn === volgnummer.current) setFout(foutmelding(e))
    }
  }, [gameId])

  useEffect(() => {
    let gestopt = false
    let verbonden = false
    let laatste = 0
    let wacht: ReturnType<typeof setTimeout> | undefined
    let kanaal: ReturnType<typeof supabase.channel> | undefined

    const nu = () => { laatste = Date.now(); void ververs() }
    const seintje = () => { wacht ??= setTimeout(() => { wacht = undefined; nu() }, 200) }

    nu()
    meldAan().then(() => {
      if (gestopt) return
      kanaal = supabase.channel(`spel-${gameId}-${crypto.getRandomValues(new Uint32Array(1))[0]}`)
      for (const [table, kolom] of [['games', 'id'], ['players', 'game_id'], ['answers', 'game_id']])
        kanaal.on('postgres_changes', { event: '*', schema: 'public', table, filter: `${kolom}=eq.${gameId}` }, seintje)
      kanaal.subscribe((status) => {
        verbonden = status === 'SUBSCRIBED'
        if (verbonden) seintje()
      })
    }, () => {})

    const klok = setInterval(() => {
      if (!document.hidden && Date.now() - laatste >= (verbonden ? 15_000 : 3_000)) nu()
    }, 1000)
    const zichtbaar = () => { if (!document.hidden) nu() }
    document.addEventListener('visibilitychange', zichtbaar)
    window.addEventListener('online', nu)
    return () => {
      gestopt = true
      clearInterval(klok)
      clearTimeout(wacht)
      document.removeEventListener('visibilitychange', zichtbaar)
      window.removeEventListener('online', nu)
      if (kanaal) void supabase.removeChannel(kanaal)
    }
  }, [gameId, ververs])

  return { data, fout, ververs }
}

/** Gelijke score = gelijke plaats (1, 2, 2, 4). */
export function ranglijst(spelers: Speler[]): (Speler & { plaats: number })[] {
  const op = [...spelers].sort((a, b) => b.totaalscore - a.totaalscore || a.naam.localeCompare(b.naam, 'nl'))
  return op.map((s) => ({ ...s, plaats: op.findIndex((x) => x.totaalscore === s.totaalscore) + 1 }))
}

/** De tekst en het nummer om te tonen: het eigen nummer van de host ('2.1'), of anders het volgnummer. */
export function toonVraag({ vragen, openVraag }: SpelData, nummer: number): { nummer: string; tekst: string } {
  const vraag = vragen.find((v) => v.nummer === nummer) ?? (openVraag?.nummer === nummer ? openVraag : undefined)
  const { eigen, tekst } = splitsNummer(vraag?.vraagtekst ?? '')
  return { nummer: eigen ?? String(nummer), tekst }
}

/** Speelt het spel nu een ronde waarin spelers op elkaar stemmen? */
export const isStemronde = (spel: Spel) => Boolean(spel.rondes[spel.huidige_ronde - 1]?.stemmen)

/** Punten per goed antwoord in de huidige ronde. */
export const puntenPerVraag = (spel: Spel) => spel.rondes[spel.huidige_ronde - 1]?.punten ?? 1

/** '95 t/m 100', of leeg als alleen het precieze antwoord goed is. */
export const margeVan = (v: Vraagrij) =>
  v.marge_van == null || v.marge_tot == null ? '' : toonMarge({ van: v.marge_van, tot: v.marge_tot })

export const punten = (n: number) => `${n} ${n === 1 ? 'punt' : 'punten'}`
export const speelLink = (code: string) => `${location.origin}${location.pathname}#/spel/${code}`
