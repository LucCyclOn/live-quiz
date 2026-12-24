import type { Antwoord, Spel, Speler, Vraagrij } from '../src/lib/spel'

/**
 * Nabootsing van supabase/schema.sql in het geheugen, alleen voor de demo.
 * Dezelfde functies, foutmeldingen, leesregels en antwoordcontrole. Wijzigt het schema, pas dit dan ook aan.
 */
type Rij<T> = T & { game_id: string }
export interface Filter { kolom: string; op: 'eq' | 'gte' | 'lte'; waarde: unknown }

const weiger = (message: string): never => { throw { message, code: 'P0001' } }

// ---------- Antwoordcontrole ----------

const KOMMA = '\ue000'
const MIN = '\ue001'
const LETTERS: Record<string, string> = { ø: 'o', Ø: 'o', ł: 'l', Ł: 'l', đ: 'd', Đ: 'd', ß: 'ss', æ: 'ae', œ: 'oe' }

function normaliseer(t: string): string {
  const s = t
    .replace(/['\u2018\u2019\u0060\u00b4]/g, '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[øØłŁđĐßæœ]/g, (c) => LETTERS[c])
    .replace(/(?<=\d)(?<!\b0)\.(?=\d{3}(?!\d))/g, '')
    .replace(/(?<=\d)[.,](?=\d)/g, KOMMA)
    .replace(/^\s*[-\u2212\u2013]\s*(?=\d)/, MIN)
    .replace(/[\u0001-\u0022\u0024-\u002a\u002c-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u00bf\u2000-\u206f\u20a0-\u20cf]+/g, ' ')
    .replace(/\s+/g, ' ').trim()
    .replaceAll(KOMMA, '.').replaceAll(MIN, '-')
  return s || t.trim().toLowerCase()
}

const KLEIN = ['nul', 'een', 'twee', 'drie', 'vier', 'vijf', 'zes', 'zeven', 'acht', 'negen', 'tien', 'elf', 'twaalf',
  'dertien', 'veertien', 'vijftien', 'zestien', 'zeventien', 'achttien', 'negentien']
const GETALLEN = new Map<string, number>([['honderd', 100], ['duizend', 1000], ['miljoen', 1_000_000]])
KLEIN.forEach((w, i) => GETALLEN.set(w, i))
for (let e = 2; e <= 9; e++) GETALLEN.set(`${KLEIN[e]}honderd`, e * 100)
;['twintig', 'dertig', 'veertig', 'vijftig', 'zestig', 'zeventig', 'tachtig', 'negentig'].forEach((w, i) => {
  GETALLEN.set(w, (i + 2) * 10)
  for (let e = 1; e <= 9; e++) GETALLEN.set(`${KLEIN[e]}en${w}`, (i + 2) * 10 + e)
})

const metCijfers = (s: string) => s.split(' ').map((w) => GETALLEN.get(w) ?? w).join(' ')
const compact = (s: string) => s.replace(/ (?!\d)/g, '').replace(/(?<!\d) /g, '')
const cijfers = (s: string) => s.replace(/[^0-9.-]/g, '')

function kaalGetal(s: string): string {
  const [heel, deel = ''] = s.replace('-', '').split('.')
  const kaal = `${heel.replace(/^0+(?=\d)/, '')}.${deel.replace(/0+$/, '')}`
  return s.startsWith('-') && kaal !== '0.' ? `-${kaal}` : kaal
}

function afstand(a: string, b: string): number {
  let rij = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const vorige = rij
    rij = [i]
    for (let j = 1; j <= b.length; j++)
      rij[j] = Math.min(vorige[j] + 1, rij[j - 1] + 1, vorige[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  }
  return rij[b.length]
}

export function isGoed(antwoord: string, goede: string[]): boolean {
  const vorm = /^-?\d+(\.\d+)?$/
  return goede.some((g) => {
    const a = normaliseer(antwoord)
    const b = normaliseer(g)
    const ac = compact(metCijfers(a))
    const bc = compact(metCijfers(b))
    if (ac === bc) return true
    if (vorm.test(ac) && vorm.test(bc)) return kaalGetal(ac) === kaalGetal(bc)
    const x = compact(a).slice(0, 250)
    const y = compact(b).slice(0, 250)
    return y.length >= 5 && cijfers(x) === cijfers(y) && afstand(x, y) <= 1
  })
}

// ---------- Spel ----------

export class Server {
  games: Spel[] = []
  players: Rij<Speler>[] = []
  questions: Rij<Vraagrij & { ronde: number }>[] = []
  answers: Rij<Antwoord>[] = []
  private teller = 0
  private luisteraars = new Set<() => void>()

  luister(f: () => void) {
    this.luisteraars.add(f)
    return () => { this.luisteraars.delete(f) }
  }

  rpc(user: string, functie: string, args: Record<string, any>): unknown {
    const actie = this.acties[functie]
    if (!actie) return weiger(`Onbekende functie ${functie}.`)
    const uit = actie(user, args)
    this.luisteraars.forEach((f) => f())
    return structuredClone(uit)
  }

  /** Leest een tabel met dezelfde regels als de RLS-policies. */
  lees(user: string, tabel: string, filters: Filter[]): unknown[] {
    const isHost = (id: string) => this.games.some((g) => g.id === id && g.host_id === user)
    const isSpeler = (id: string) => this.players.some((p) => p.game_id === id && p.user_id === user)
    const uitslag = (id: string, nummer: number) => {
      if (isHost(id)) return true
      const g = this.games.find((x) => x.id === id)!
      const ronde = this.questions.find((q) => q.game_id === id && q.nummer === nummer)!.ronde
      return isSpeler(id) && (ronde < g.huidige_ronde
        || (ronde === g.huidige_ronde && ['ronde_klaar', 'klaar'].includes(g.status)))
    }
    const eigenOpen = (a: Rij<Antwoord>) =>
      this.players.some((p) => p.id === a.player_id && p.user_id === user)
      && this.games.some((g) => g.id === a.game_id && g.status === 'ronde_actief')
    const zichtbaar: Record<string, () => object[]> = {
      games: () => this.games.filter((g) => g.host_id === user || isSpeler(g.id)),
      players: () => this.players.filter((p) => isHost(p.game_id) || isSpeler(p.game_id)),
      questions: () => this.questions.filter((q) => uitslag(q.game_id, q.nummer)),
      answers: () => this.answers.filter((a) => eigenOpen(a) || uitslag(a.game_id, a.nummer)),
    }
    const past = (rij: any) => filters.every(({ kolom, op, waarde }) =>
      op === 'eq' ? rij[kolom] === waarde : op === 'gte' ? rij[kolom] >= (waarde as number) : rij[kolom] <= (waarde as number))
    return structuredClone(zichtbaar[tabel]().filter(past))
  }

  private id() { return `demo-${++this.teller}` }

  private hostSpel(user: string, id: string): Spel {
    return this.games.find((g) => g.id === id && g.host_id === user) ?? weiger('Alleen de host kan dit doen.')
  }

  private rondeAntwoorden(g: Spel) {
    const { van, tot } = g.rondes[g.huidige_ronde - 1]
    return this.answers.filter((a) => a.game_id === g.id && a.nummer >= van && a.nummer <= tot)
  }

  private herbereken(g: Spel) {
    const getoond = ['ronde_klaar', 'klaar'].includes(g.status) ? g.huidige_ronde : g.huidige_ronde - 1
    const tot = g.rondes[getoond - 1]?.tot ?? 0
    for (const p of this.players.filter((x) => x.game_id === g.id))
      p.totaalscore = this.answers.filter((a) => a.player_id === p.id && a.correct && a.nummer <= tot).length
  }

  private acties: Record<string, (user: string, args: Record<string, any>) => unknown> = {
    maak_spel: (user, { p_rondes }) => {
      const tekens = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
      const code = Array.from({ length: 6 }, () => tekens[Math.floor(Math.random() * tekens.length)]).join('')
      const g: Spel = {
        id: this.id(), code, host_id: user, status: 'lobby', huidige_ronde: 0, rondes: [],
        aangemaakt_op: new Date().toISOString(),
      }
      let nummer = 0
      p_rondes.forEach((r: { naam: string; vragen: { vraag: string; antwoorden: string[] }[] }, i: number) => {
        const van = nummer + 1
        for (const v of r.vragen)
          this.questions.push({ game_id: g.id, nummer: ++nummer, ronde: i + 1, vraagtekst: v.vraag, antwoorden: v.antwoorden })
        g.rondes.push({ naam: r.naam, van, tot: nummer })
      })
      this.games.unshift(g)
      return g
    },
    doe_mee: (user, { p_code, p_naam }) => {
      const g = this.games.find((x) => x.code === p_code.trim().toUpperCase()) ?? weiger('Deze spelcode bestaat niet.')
      const al = this.players.find((p) => p.game_id === g.id && p.user_id === user)
      if (al) return al
      const naam = p_naam.replace(/\s+/g, ' ').trim()
      if (g.host_id === user) weiger('Je bent de host van dit spel. Speel mee op een ander apparaat of in een privévenster.')
      if (g.status === 'klaar') weiger('Dit spel is al afgelopen.')
      if (naam.length < 1 || naam.length > 20) weiger('Kies een naam van 1 tot 20 tekens.')
      if (this.players.some((p) => p.game_id === g.id && p.naam.toLowerCase() === naam.toLowerCase()))
        weiger('Deze naam is al bezet. Kies een andere.')
      const p = { id: this.id(), game_id: g.id, user_id: user, naam, totaalscore: 0 }
      this.players.push(p)
      return p
    },
    start_ronde: (user, { p_game, p_ronde }) => {
      const g = this.hostSpel(user, p_game)
      if (g.huidige_ronde === p_ronde && g.status === 'ronde_actief') return g
      if (!['lobby', 'ronde_klaar'].includes(g.status) || p_ronde !== g.huidige_ronde + 1 || p_ronde > g.rondes.length)
        weiger('Deze ronde kan nu niet gestart worden.')
      g.status = 'ronde_actief'
      g.huidige_ronde = p_ronde
      return g
    },
    geef_antwoord: (user, { p_game, p_nummer, p_tekst }) => {
      const p = this.players.find((x) => x.game_id === p_game && x.user_id === user) ?? weiger('Je doet niet mee aan dit spel.')
      const g = this.games.find((x) => x.id === p_game)!
      const ronde = g.rondes[g.huidige_ronde - 1]
      if (g.status !== 'ronde_actief' || p_nummer < ronde.van || p_nummer > ronde.tot) weiger('Deze ronde is gesloten.')
      const tekst = p_tekst.trim()
      const al = this.answers.find((a) => a.player_id === p.id && a.nummer === p_nummer)
      if (al) al.tekst = tekst
      else this.answers.push({ id: this.id(), game_id: g.id, nummer: p_nummer, player_id: p.id, tekst, correct: null })
      return null
    },
    sluit_ronde: (user, { p_game, p_ronde }) => {
      const g = this.hostSpel(user, p_game)
      if (g.status !== 'ronde_actief' || g.huidige_ronde !== p_ronde) return g
      for (const a of this.rondeAntwoorden(g)) {
        const vraag = this.questions.find((q) => q.game_id === g.id && q.nummer === a.nummer)!
        a.correct = a.tekst !== '' && isGoed(a.tekst, vraag.antwoorden)
      }
      g.status = 'ronde_nakijken'
      return g
    },
    heropen_ronde: (user, { p_game }) => {
      const g = this.hostSpel(user, p_game)
      if (g.status !== 'ronde_nakijken') weiger('Deze ronde kan niet meer open.')
      for (const a of this.rondeAntwoorden(g)) a.correct = null
      g.status = 'ronde_actief'
      return g
    },
    beoordeel: (user, { p_game, p_answers, p_correct }) => {
      const g = this.hostSpel(user, p_game)
      for (const a of this.answers)
        if (a.game_id === g.id && a.correct !== null && p_answers.includes(a.id)) a.correct = p_correct
      this.herbereken(g)
      return null
    },
    toon_uitslag: (user, { p_game }) => {
      const g = this.hostSpel(user, p_game)
      if (g.status === 'ronde_klaar') return g
      if (g.status !== 'ronde_nakijken') weiger('Sluit eerst de ronde.')
      g.status = 'ronde_klaar'
      this.herbereken(g)
      return g
    },
    rond_spel_af: (user, { p_game }) => {
      const g = this.hostSpel(user, p_game)
      if (g.status === 'klaar') return g
      if (g.status !== 'ronde_klaar') weiger('Toon eerst de uitslag van de ronde.')
      g.status = 'klaar'
      return g
    },
  }
}
