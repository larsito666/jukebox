import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relatieve base: de build draait ook vanuit een submap (GitHub Pages: https://<naam>.github.io/jukebox/).
export default defineConfig({
  base: './',
  plugins: [react()],
  // Vaste poort 5180: de voorbereide quiz (IndexedDB) hoort bij http://localhost:5180.
  // Een andere poort = lege opslag. strictPort: liever een foutmelding dan stil uitwijken.
  preview: { port: 5180, strictPort: true },
  server: {
    port: 5180,
    strictPort: true,
    // De muziekbestanden in de projectmap nooit via de ontwikkelserver aanbieden
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/*.m4a', '**/*.mp3', '**/*.wav', '**/*.jbq'] },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.js', 'supabase/**/*.test.js'],
  },
})
