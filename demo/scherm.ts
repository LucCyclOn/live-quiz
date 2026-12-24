import { apparaat, location } from './omgeving'
import '../src/main'

// Links in de app wisselen van scherm binnen het nagebootste apparaat.
document.addEventListener('click', (e) => {
  const link = (e.target as Element).closest('a')
  const doel = link?.getAttribute('href')
  if (!link || !doel?.startsWith('#')) return
  e.preventDefault()
  if (link.target === '_blank') parent.postMessage({ soort: 'tv', user: apparaat.user }, '*')
  else location.hash = doel
})

// Een telefoon kent geen muisaanwijzer, dus ook geen kleur bij aanwijzen.
if (apparaat.user.startsWith('telefoon'))
  for (const blad of document.styleSheets) {
    const wis = (regels: CSSRuleList, weg: (i: number) => void) => {
      for (let i = regels.length - 1; i >= 0; i--) {
        const r = regels[i]
        if (r instanceof CSSStyleRule && r.selectorText.includes(':hover')) weg(i)
        else if (r instanceof CSSMediaRule) wis(r.cssRules, (j) => r.deleteRule(j))
      }
    }
    wis(blad.cssRules, (i) => blad.deleteRule(i))
  }
