import { Component, StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import AudioTest from './AudioTest.jsx'
import DemoApp from './demo/DemoApp.jsx'
import GameApp from './v2/GameApp.jsx'
import PrepApp from './prep/PrepApp.jsx'
import './audiotest.css'

// Eenvoudige hash-routing:
//   #/            → demo: volledig spel op de realistische 3D-jukebox (three.js)
//   #/spel        → de voorbereide quiz spelen (muziek uit de lokale opslag)
//   #/voorbereiding → voorbereidingsmodule voor de organisatie
//   #/organisatie → multiplayer: deze computer is de organisatie (voorbereide quiz)
//   #/organisatie/demo → idem met de demonummers (zonder eigen muziek)
//   #/team/CODE   → multiplayer: telefoon van een team (via QR-code)
//   #/v1          → eerste visuele demo (fase 2, CSS)
//   #/audiotest   → technische audiotest (fase 1)
function getRoute() {
  const h = location.hash
  if (h.startsWith('#/audiotest')) return 'audiotest'
  if (h.startsWith('#/v1')) return 'v1'
  if (h.startsWith('#/voorbereiding')) return 'prep'
  if (h.startsWith('#/spel')) return 'spel'
  if (h.startsWith('#/organisatie/demo')) return 'org-demo'
  if (h.startsWith('#/organisatie')) return 'org'
  if (h.startsWith('#/team')) return 'team'
  return 'v2'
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
