import { VOORBEELDVRAGEN } from './voorbeeld'

/** Vervangt `location` en `localStorage` in de app: elk nagebootst apparaat heeft zijn eigen adres en opslag. */
export const apparaat = (window as unknown as { apparaat: { user: string; route: string } }).apparaat

let hash = apparaat.route
export const location = {
  origin: 'https://jouw-quiz.example', host: 'jouw-quiz.example', pathname: '/',
  get hash() { return hash },
  set hash(nieuw: string) {
    hash = nieuw
    parent.postMessage({ soort: 'route', user: apparaat.user, route: nieuw }, '*')
    window.dispatchEvent(new Event('hashchange'))
  },
}

const opslag = new Map<string, string>([['quiz-concept', JSON.stringify({ tekst: VOORBEELDVRAGEN })]])
export const localStorage = {
  getItem: (k: string) => opslag.get(k) ?? null,
  setItem: (k: string, v: string) => { opslag.set(k, v) },
}
