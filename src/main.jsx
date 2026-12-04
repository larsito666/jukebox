import { Component, StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import AudioTest from './AudioTest.jsx'
import DemoApp from './demo/DemoApp.jsx'
import GameApp from './v2/GameApp.jsx'
import PrepApp from './prep/PrepApp.jsx'
import './audiotest.css'

// Eenvoudige hash-routing:
//   (leeg) of #/  → organisatiescherm met de voorbereide quiz (zelfde als #/organisatie)
//   #/demo        → demo: volledig spel op de 3D-jukebox met gesimuleerde teams (niet gelinkt)
//   #/spel        → (oud adres) gaat naar #/organisatie
//   #/voorbereiding → voorbereidingsmodule voor de organisatie
//   #/organisatie → multiplayer: deze computer is de organisatie (voorbereide quiz)
//   #/organisatie/demo → idem met de demonummers (zonder eigen muziek)
//   #/team/CODE   → multiplayer: telefoon van een team (via QR-code)
//   ?team=CODE    → uitnodigingslink (WhatsApp/QR, zonder #); wordt omgezet naar #/team/CODE
//   #/v1          → eerste visuele demo (fase 2, CSS)
//   #/audiotest   → technische audiotest (fase 1)
const invite = new URLSearchParams(location.search).get('team')
if (invite) history.replaceState(null, '', `${location.pathname}#/team/${encodeURIComponent(invite)}`)

function getRoute() {
  const h = location.hash
  if (h.startsWith('#/audiotest')) return 'audiotest'
  if (h.startsWith('#/v1')) return 'v1'
  if (h.startsWith('#/voorbereiding')) return 'prep'
  // De voorbereide quiz speel je altijd online (echte teams), nooit meer met gesimuleerde teams
  if (h.startsWith('#/spel')) {
    history.replaceState(null, '', '#/organisatie')
    return 'org'
  }
  if (h.startsWith('#/organisatie/demo')) return 'org-demo'
  if (h.startsWith('#/organisatie')) return 'org'
  if (h.startsWith('#/team')) return 'team'
  if (h.startsWith('#/demo')) return 'v2'
  return 'org' // hoofdadres: het echte organisatiescherm
}

function useRoute() {
  const [route, setRoute] = useState(getRoute)
  useEffect(() => {
    const on = () => setRoute(getRoute() + (getRoute() === 'team' ? location.hash : ''))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  useEffect(() => {
    const r = route.replace(/#.*$/, '')
    document.body.className = `route-${r === 'v1' ? 'demo' : r === 'org' || r === 'org-demo' || r === 'team' ? 'spel' : r}`
  }, [route])
  return route
}

function Root() {
  const route = useRoute().replace(/#.*$/, '')
  if (route === 'audiotest') return <AudioTest />
  if (route === 'v1') return <DemoApp />
  if (route === 'prep') return <PrepApp />
  if (route === 'spel') return <GameApp key="spel" source="quiz" />
  if (route === 'org') return <GameApp key="org" mode="host" source="quiz" />
  if (route === 'org-demo') return <GameApp key="org-demo" mode="host" source="demo" />
  if (route === 'team') {
    const room = (location.hash.split('/')[2] ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '') || null
    return <GameApp key={`team-${room}`} mode="team" room={room} />
  }
  return <GameApp key="demo" source="demo" />
}

// Een fout tijdens het tekenen geeft de opstartbewaking uit index.html een concrete melding,
// in plaats van een leeg scherm.
class Guard extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error, info) {
    window.__bootFail?.('weergave', { name: error?.name, message: error?.message ?? String(error), stack: `${error?.stack ?? ''}${info?.componentStack ?? ''}` })
  }
  render() {
    return this.state.failed ? <div style={{ minHeight: '100vh' }} /> : this.props.children
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Guard>
      <Root />
    </Guard>
  </StrictMode>,
)
window.__jukeboxBooted = true
