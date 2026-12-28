const DUUR = 1300
const VONKEN = 34

interface Vonk { x: number; y: number; vx: number; vy: number; kleur: string; start: number }

let doek: HTMLCanvasElement | null = null
let vonken: Vonk[] = []

/**
 * Kort vuurwerk over de pagina. Het doek vangt geen tikken op en haalt zichzelf weg,
 * dus de speler kan meteen verder typen. Snel achter elkaar aanroepen mag.
 */
export function vuurwerk() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const nieuw = !doek
  if (!doek) {
    doek = document.createElement('canvas')
    doek.className = 'vuurwerk'
    doek.setAttribute('aria-hidden', 'true')
    document.body.append(doek)
  }
  // Met het toetsenbord open is alleen het bovenste deel van de pagina zichtbaar.
  const breed = innerWidth
  const hoog = visualViewport?.height ?? innerHeight
  const schaal = Math.min(devicePixelRatio || 1, 2)
  doek.width = breed * schaal
  doek.height = hoog * schaal
  doek.style.height = `${hoog}px`

  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  const nu = performance.now()
  const kracht = Math.min(breed, hoog) * 0.6
  const pijlen = [[0.25, 0.3, accent, 0], [0.75, 0.22, '#ff7aa8', 160], [0.5, 0.5, '#7fe3ff', 320]] as const
  for (const [x, y, kleur, wacht] of pijlen)
    for (let i = 0; i < VONKEN; i++) {
      const hoek = (i / VONKEN) * 2 * Math.PI
      const snelheid = kracht * (0.45 + Math.random() * 0.55)
      vonken.push({
        x: x * breed, y: y * hoog, vx: Math.cos(hoek) * snelheid, vy: Math.sin(hoek) * snelheid,
        kleur: i % 4 ? kleur : '#fff', start: nu + wacht,
      })
    }
  if (nieuw) requestAnimationFrame(teken)
}

function teken(nu: number) {
  const ctx = doek?.getContext('2d')
  vonken = vonken.filter((v) => nu < v.start + DUUR)
  if (!doek || !ctx || !vonken.length) {
    doek?.remove()
    doek = null
    vonken = []
    return
  }
  const schaal = doek.width / innerWidth
  ctx.setTransform(schaal, 0, 0, schaal, 0, 0)
  ctx.clearRect(0, 0, innerWidth, doek.height)
  ctx.lineWidth = 3
  ctx.lineCap = 'round'
  for (const v of vonken) {
    const t = (nu - v.start) / DUUR
    if (t < 0) continue
    // Snel naar buiten, daarna afremmen en vallen.
    const plek = (t: number) => {
      const weg = (1 - (1 - t) ** 3) * 0.6
      return [v.x + v.vx * weg, v.y + v.vy * weg + 90 * t * t] as const
    }
    ctx.globalAlpha = 1 - t ** 2
    ctx.strokeStyle = v.kleur
    ctx.beginPath()
    ctx.moveTo(...plek(Math.max(0, t - 0.12)))
    ctx.lineTo(...plek(t))
    ctx.stroke()
  }
  requestAnimationFrame(teken)
}
