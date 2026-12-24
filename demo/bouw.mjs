// Bouwt de demo tot één los HTML-bestand: npm run demo
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { build } from 'vite'

const pad = (p) => fileURLToPath(new URL(p, import.meta.url))
const src = pad('../src/')

/** Geeft de echte app een nagebootste database, adresbalk en opslag. */
const nabootsing = {
  name: 'demo-nabootsing',
  enforce: 'pre',
  resolveId: (id, van) => (van?.startsWith(src) && /\/supabase$/.test(id) ? pad('supabase.ts') : null),
  transform: (code, id) =>
    id.startsWith(src) && /\.tsx?$/.test(id)
      ? `import { location, localStorage } from ${JSON.stringify(pad('omgeving.ts'))}\n${code}`
      : null,
}

async function bundel(entry) {
  const uit = await build({
    configFile: false, root: pad('..'), logLevel: 'warn', plugins: [nabootsing, react()],
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      write: false, assetsInlineLimit: () => true, cssCodeSplit: false,
      lib: { entry: pad(entry), formats: ['iife'], name: 'demo', fileName: 'demo' },
    },
  })
  const delen = [uit].flat()[0].output
  const js = delen.find((d) => d.type === 'chunk').code.replace(/<\/script/gi, '<\\/script')
  const css = delen.filter((d) => d.fileName.endsWith('.css')).map((d) => d.source).join('\n')
  return { js, css }
}

const pagina = (titel, { js, css }, voor) => `<!doctype html>
<html lang="nl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titel}</title><style>${css}</style></head><body><div id="root"></div>${voor}<script>${js}</script></body></html>`

const scherm = pagina('Live Quiz', await bundel('scherm.ts'), '<script>/*apparaat*/</script>')
const html = pagina('Demo pubquiz', await bundel('demo.tsx'),
  `<script type="application/json" id="scherm">${JSON.stringify(scherm).replace(/</g, '\\u003c')}</script>`)
mkdirSync(pad('../dist'), { recursive: true })
writeFileSync(pad('../dist/pubquiz-demo.html'), html)
console.log(`dist/pubquiz-demo.html (${Math.round(html.length / 1024)} kB)`)
