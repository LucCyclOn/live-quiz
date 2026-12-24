import '@fontsource-variable/bricolage-grotesque'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { isIngesteld } from './lib/supabase'
import { Host } from './pages/Host'
import { Maken } from './pages/Maken'
import { Begin, Speler } from './pages/Speler'
import { Tv } from './pages/Tv'
import './stijl.css'

// Routes achter een # werken op elke statische host, zonder serverinstellingen.
function useRoute(): string[] {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const wissel = () => setHash(location.hash)
    window.addEventListener('hashchange', wissel)
    return () => window.removeEventListener('hashchange', wissel)
  }, [])
  return hash.replace(/^#\/?/, '').split('/')
}

function App() {
  const [pagina, id] = useRoute()
  if (!isIngesteld)
    return (
      <main className="midden">
        <h1>Supabase is nog niet ingesteld</h1>
        <p>Kopieer <code>.env.example</code> naar <code>.env</code>, vul je gegevens in en start de app opnieuw.</p>
      </main>
    )
  if (pagina === 'spel' && id) return <Speler key={id} code={id} />
  if (pagina === 'host') return id ? <Host key={id} gameId={id} /> : <Maken />
  if (pagina === 'tv' && id) return <Tv key={id} gameId={id} />
  return <Begin />
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
