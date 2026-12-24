import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relatieve paden, zodat de app ook in een submap (GitHub Pages) werkt.
export default defineConfig({ base: './', plugins: [react()] })
