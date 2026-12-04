// Realistische 3D-jukebox (three.js) met fysiek gebaseerde materialen, omgevingsreflecties,
// binnenverlichting in de koepel en een filmische camera. Eenheden ≈ meters; de jukebox is
// 1,0 breed en 1,62 hoog, de single is een echte 7-inch (straal 0,1).
import * as THREE from 'three'
import gsap from 'gsap'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import {
  VINYL,
  brushedTexture,
  columnTexture,
  displayTexture,
  fabricTexture,
  floorTexture,
  glowTexture,
  keyTexture,
  labelTexture,
  matTexture,
  stripsTexture,
  sunburstTexture,
  vinylTextures,
  vinylV,
  wallTexture,
  woodTexture,
} from './textures.js'

const TAU = Math.PI * 2
const ARCH_Y = 1.12 // middelpunt van de boog
const WIN = { r: 0.355, bottom: 0.965 } // koepelvenster (ook de doorsnede van de koepel)
const FRONT = 0.295 // voorkant van de kast
// Draaitafel gekanteld naar de kijker (zoals bij Seeburg/AMI-mechanieken)
const PLATTER = { x: 0, y: 1.03, z: 0.07, r: 0.108, tilt: 0.5 }
const REC_R = 0.1 // 7-inch single
const HOLE = REC_R * VINYL.hole // groot 45-toerengat
const REC_T = { label: 0.00115, groove: 0.0008, rim: 0.00112 } // halve diktes
const MAT_TOP = 0.008 // bovenkant rubber mat (deck-lokaal)
const REC_Y = MAT_TOP + REC_T.label // middenvlak van de plaat op de mat
const GROOVE_TOP = REC_Y + REC_T.groove
const RACK = { y: 1.215, z: -0.13, rot: 0.95 }
const RAIL_Y = 1.38
const CLAW_DROP = 0.026 // van armeind tot grijppunt
const ARM = { x: 0.168, z: -0.098, len: 0.19, tip: 0.0135 }
const PIV_Y = GROOVE_TOP + ARM.tip // toonarm horizontaal = naald in de groef
const SPIN = 4.712 // 45 toeren per minuut in rad/s
const LABEL_STYLES = ['#5e0f1b', '#0f2a4a', '#173a29', '#4a3010', '#2d1440', '#5a1a0e', '#0d3a3a', '#4a1020', '#23324f', '#402515', '#3d0d2c', '#10303f', '#3b2b0b', '#2a1038', '#11331f']

export class JukeboxScene {
  constructor(container, { songCount = 10, sfx = () => {}, getLevel = () => 0 } = {}) {
    this.container = container
    this.songCount = songCount
    this.sfx = sfx
    this.getLevel = getLevel
    this.spin = 0 // rad/s van de draaitafel
    this.manualSpin = false // plaat wordt door een animatie gedraaid (stoppen op het label)
    this.armCreep = 0
    this.playing = false // naald in de groef
    this.current = -1
    this.cameraTween = null
    this.framing = 'full'
    this.clock = new THREE.Clock()
    this.idle = 0
    this.perf = { n: 0, t: 0 }
    this.power = 1 // 0 = uit, 1 = volle verlichting
    this.party = 0 // feestverlichting (fase 2, finale)
    this.orbit = 0
    this.init()
  }

  // ───────────────────────── Opbouw ─────────────────────────
  init() {
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }))
    this.dpr = Math.min(window.devicePixelRatio, 1.75)
    r.setPixelRatio(this.dpr)
    r.setSize(w, h)
    r.toneMapping = THREE.ACESFilmicToneMapping
    r.toneMappingExposure = 1.0
    r.outputColorSpace = THREE.SRGBColorSpace
    this.container.appendChild(r.domElement)
    RectAreaLightUniformsLib.init()

    const scene = (this.scene = new THREE.Scene())
    scene.background = new THREE.Color(0x050302)
    scene.fog = new THREE.Fog(0x050302, 6, 14)
    this.camera = new THREE.PerspectiveCamera(30, w / h, 0.02, 60)
    this.cam = { pos: new THREE.Vector3(0, 1, 5), target: new THREE.Vector3(0, 0.9, 0), fov: 30 }

    this.buildEnvironment()
    this.buildMaterials()
    this.buildRoom()
    this.buildCabinet()
    this.buildFront()
    this.buildDome()
    this.buildDeck()
    this.buildChanger()
    this.buildLights()

    // Geen bloom-nabewerking: die gaf vlekken en waas op chroom. Gloed van neon en lampen
    // zit in de scène zelf (zachte halo's), wat ook lichter is voor telefoons.
    this.applyFraming('full', 0)
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(this.container)
    r.setAnimationLoop(() => this.tick())
  }

  buildEnvironment() {
    // Warme 'bar' als reflectie-omgeving: lampen en lichtstroken in amber en warm wit,
    // een vleugje flessengroen, zodat chroom niet alleen rood weerkaatst.
    const env = new THREE.Scene()
    env.add(new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10), new THREE.MeshBasicMaterial({ color: 0x070504, side: THREE.BackSide })))
    const box = (w, h, color, pos, rot = [0, 0, 0], k = 1) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }))
      m.position.set(...pos)
      m.rotation.set(...rot)
      env.add(m)
    }
    box(5, 0.5, 0xfff0d8, [0, 2.9, 0.8], [Math.PI / 2, 0, 0], 5) // plafondstrook
    box(0.4, 3.5, 0xffb060, [-4.8, 0.6, 1.2], [0, Math.PI / 2, 0], 3.5) // amber links
    box(0.4, 3.5, 0xffc890, [4.8, 0.6, 0.4], [0, -Math.PI / 2, 0], 3) // warm rechts
    box(3, 1.4, 0xffe6c4, [1.4, 1.4, 4.9], [0, Math.PI, 0], 3) // softbox voor
    box(1, 0.4, 0xffd7a0, [-1.8, 2.1, 4.9], [0, Math.PI, 0], 4)
    box(6, 1.6, 0x1d4a3a, [0, 1.2, -4.9], [0, 0, 0], 1.2) // groene muur achter
    box(0.25, 0.25, 0xffc070, [-1.3, 1.9, -4.85], [0, 0, 0], 8) // wandlampen
    box(0.25, 0.25, 0xffc070, [1.3, 1.9, -4.85], [0, 0, 0], 8)
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.envMap = pmrem.fromScene(env, 0.02).texture
    this.scene.environment = this.envMap
    this.scene.environmentIntensity = 0.45
    pmrem.dispose()
  }

  buildMaterials() {
    const vt = (this.vinylTex = vinylTextures())
    const brushed = brushedTexture(512)
    this.mat = {
      chrome: new THREE.MeshPhysicalMaterial({ color: 0xf2f2f4, metalness: 1, roughness: 0.1 }),
      satin: new THREE.MeshPhysicalMaterial({ color: 0xdcdce2, metalness: 1, roughness: 0.24 }),
      brushed: new THREE.MeshPhysicalMaterial({ color: 0x3c3c42, metalness: 1, roughness: 0.45, roughnessMap: brushed, anisotropy: 0.85 }),
      gold: new THREE.MeshPhysicalMaterial({ color: 0xe2b66c, metalness: 1, roughness: 0.16 }),
      black: new THREE.MeshPhysicalMaterial({ color: 0x0c0c0d, roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.18 }),
      anodized: new THREE.MeshPhysicalMaterial({ color: 0x141416, metalness: 0.7, roughness: 0.32 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.85 }),
      wood: new THREE.MeshPhysicalMaterial({ map: woodTexture(1024), roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.14 }),
      glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, transparent: true, opacity: 0.07, envMapIntensity: 1.4, depthWrite: false }),
      ivory: new THREE.MeshPhysicalMaterial({ color: 0xf0e6d0, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
      vinyl: new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: vt.map,
        roughness: 1,
        roughnessMap: vt.roughnessMap,
        normalMap: vt.normalMap,
        normalScale: new THREE.Vector2(1, 1),
        metalness: 0,
        specularIntensity: 0.6,
        anisotropy: 0.8,
        clearcoat: 0.15,
        clearcoatRoughness: 0.04,
        envMapIntensity: 0.35,
      }),
      vinylEdge: new THREE.MeshPhysicalMaterial({ color: 0x0b0b0b, roughness: 0.22, clearcoat: 0.6 }),
    }
  }

  buildRoom() {
    const s = this.scene
    // Muur van de bar: lambrisering, groen damast, lichtbundels van wandlampen
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(4, 3), new THREE.MeshStandardMaterial({ map: wallTexture(1024, 768), roughness: 0.82 }))
    wall.position.set(0, 1.5, -0.62)
    s.add(wall)
    // Wandlampen (messing met matglas), net buiten het middenbeeld
    for (const sx of [-0.68, 0.68]) {
      const g = new THREE.Group()
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 32), this.mat.gold)
      plate.rotation.x = Math.PI / 2
      const shade = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.035, 0.09, 32, 1, true),
        new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffc890, emissiveIntensity: 2.4, side: THREE.DoubleSide }),
      )
      shade.position.set(0, 0.03, 0.06)
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.07, 12), this.mat.gold)
      arm.rotation.x = Math.PI / 2
      arm.position.z = 0.035
      const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.5, 0.5),
        new THREE.MeshBasicMaterial({ map: glowTexture('rgba(255,190,120,0.55)', 'rgba(255,150,80,0)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      )
      glow.position.set(0, 0.03, 0.03)
      g.add(plate, shade, arm, glow)
      g.position.set(sx, 1.82, -0.61)
      s.add(g)
    }
    // Parketvloer
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshPhysicalMaterial({ map: floorTexture(1024), roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    )
    floor.rotation.x = -Math.PI / 2
    s.add(floor)
    // Contactschaduw onder en achter de kast
    const shadowTex = glowTexture('rgba(0,0,0,0.9)', 'rgba(0,0,0,0)')
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }))
    shadow.rotation.x = -Math.PI / 2
    shadow.position.set(0, 0.002, 0)
    s.add(shadow)
    const wallShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.75 }))
    wallShadow.position.set(0.06, 0.9, -0.615)
    s.add(wallShadow)
    // Warme lichtval van het rooster op de vloer (subtiel)
    this.floorGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 0.9),
      new THREE.MeshBasicMaterial({ map: glowTexture('rgba(255,170,100,0.12)', 'rgba(255,140,80,0)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    )
    this.floorGlow.rotation.x = -Math.PI / 2
    this.floorGlow.position.set(0, 0.004, 0.62)
    s.add(this.floorGlow)
  }

  buildCabinet() {
    const outer = new THREE.Shape()
    outer.moveTo(-0.5, 0.04)
    outer.lineTo(0.5, 0.04)
    outer.lineTo(0.5, ARCH_Y)
    outer.absarc(0, ARCH_Y, 0.5, 0, Math.PI, false)
    outer.lineTo(-0.5, 0.04)
    const hole = new THREE.Path()
    hole.moveTo(-WIN.r, WIN.bottom)
    hole.lineTo(-WIN.r, ARCH_Y)
    hole.absarc(0, ARCH_Y, WIN.r, Math.PI, 0, true)
    hole.lineTo(WIN.r, WIN.bottom)
    hole.lineTo(-WIN.r, WIN.bottom)
    outer.holes.push(hole)
    const geo = new THREE.ExtrudeGeometry(outer, { depth: 0.56, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 5, curveSegments: 72 })
    geo.translate(0, 0, -0.28)
    this.scene.add(new THREE.Mesh(geo, this.mat.wood))

    // Chromen voetplaat
    const kick = new THREE.Mesh(new RoundedBoxGeometry(1.04, 0.07, 0.62, 4, 0.02), this.mat.satin)
    kick.position.set(0, 0.035, 0)
    this.scene.add(kick)
  }

  archCurve(r, yBottom, z, { closedBottom = false } = {}) {
    const pts = []
    const n = 14
    for (let i = 0; i <= n; i++) pts.push(new THREE.Vector3(-r, yBottom + ((ARCH_Y - yBottom) * i) / n, z))
    for (let i = 1; i < 72; i++) {
      const a = Math.PI - (Math.PI * i) / 72
      pts.push(new THREE.Vector3(r * Math.cos(a), ARCH_Y + r * Math.sin(a), z))
    }
    for (let i = 0; i <= n; i++) pts.push(new THREE.Vector3(r, ARCH_Y - ((ARCH_Y - yBottom) * i) / n, z))
    if (closedBottom) for (let i = 1; i < n; i++) pts.push(new THREE.Vector3(r - (2 * r * i) / n, yBottom, z))
    return new THREE.CatmullRomCurve3(pts, closedBottom, 'catmullrom', 0.05)
  }

  tube(curve, radius, mat, segs = 400, radial = 16) {
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, radius, radial, curve.closed), mat)
    this.scene.add(m)
    return m
  }

  /** Echte neonbuis: gloeiende kern in een glazen buis, in een donkere goot, met chromen klemmen. */
  neon(curve, radius, color, { clips = 12 } = {}) {
    const core = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(color), emissiveIntensity: 2.6 })
    const glass = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.6),
      emissive: new THREE.Color(color),
      emissiveIntensity: 0.25,
      roughness: 0.08,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    })
    const backing = new THREE.MeshStandardMaterial({ color: 0x0b0706, roughness: 0.6 })
    const back = new THREE.Mesh(new THREE.TubeGeometry(curve, 300, radius * 1.45, 12, curve.closed), backing)
    back.position.z = -radius * 0.9
    back.scale.z = 0.6
    this.scene.add(back)
    this.tube(curve, radius * 0.38, core, 300, 8)
    const g = this.tube(curve, radius, glass, 300, 16)
    g.renderOrder = 5
    const halo = this.tube(curve, radius * 3.2, glowMaterial(color, 0.5), 300, 12)
    halo.renderOrder = 6
    core.userData.halo = halo.material
    for (let k = 1; k < clips; k++) {
      const t = k / clips
      const p = curve.getPointAt(t)
      const tan = curve.getTangentAt(t)
      const clip = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.15, radius * 0.22, 8, 20), this.mat.chrome)
      clip.position.copy(p)
      clip.lookAt(p.clone().add(tan))
      this.scene.add(clip)
    }
    return core
  }

  buildFront() {
    const s = this.scene
    const m = this.mat
    // Chromen biezen en neonboog
    this.tube(this.archCurve(0.488, 0.07, FRONT + 0.012), 0.016, m.chrome)
    this.neonRose = this.neon(this.archCurve(0.455, 0.1, FRONT + 0.018), 0.0105, 0xff5a5a, { clips: 14 })
    this.tube(this.archCurve(0.37, WIN.bottom, FRONT + 0.012, { closedBottom: true }), 0.012, m.chrome)

    // Verlichte boogband: geribd amberkleurig glas met lopend licht erachter
    const band = new THREE.Shape()
    band.moveTo(-0.44, 0.97)
    band.lineTo(-0.44, ARCH_Y)
    band.absarc(0, ARCH_Y, 0.44, Math.PI, 0, true)
    band.lineTo(0.44, 0.97)
    band.lineTo(0.385, 0.97)
    band.lineTo(0.385, ARCH_Y)
    band.absarc(0, ARCH_Y, 0.385, 0, Math.PI, false)
    band.lineTo(-0.385, 0.97)
    this.bandTex = columnTexture(256)
    this.bandTex.repeat.set(1, 3)
    this.bandMat = new THREE.MeshPhysicalMaterial({ color: 0x2a1206, emissive: 0xffffff, emissiveMap: this.bandTex, emissiveIntensity: 0.8, roughness: 0.12, clearcoat: 1 })
    const bandMesh = new THREE.Mesh(new THREE.ShapeGeometry(band, 72), this.bandMat)
    bandMesh.position.z = FRONT + 0.004
    s.add(bandMesh)

    // Glas voor de koepel (met reflecties van de bar)
    const win = new THREE.Shape()
    win.moveTo(-WIN.r, WIN.bottom)
    win.lineTo(WIN.r, WIN.bottom)
    win.lineTo(WIN.r, ARCH_Y)
    win.absarc(0, ARCH_Y, WIN.r, 0, Math.PI, false)
    win.lineTo(-WIN.r, WIN.bottom)
    const glass = new THREE.Mesh(new THREE.ShapeGeometry(win, 72), m.glass)
    glass.position.z = FRONT + 0.006
    glass.renderOrder = 10
    s.add(glass)

    // Display met plaatcode, in een chromen omlijsting
    const bezel = new THREE.Mesh(new RoundedBoxGeometry(0.17, 0.062, 0.02, 3, 0.008), m.chrome)
    bezel.position.set(0, 0.935, FRONT + 0.01)
    s.add(bezel)
    this.displayMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: displayTexture('A1'), emissiveIntensity: 1.2 })
    const disp = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.046), this.displayMat)
    disp.position.set(0, 0.935, FRONT + 0.021)
    s.add(disp)

    // Titelkaartjes achter glas, van achteren verlicht
    const frame = new THREE.Mesh(new RoundedBoxGeometry(0.66, 0.205, 0.02, 3, 0.01), m.chrome)
    frame.position.set(0, 0.79, FRONT + 0.002)
    s.add(frame)
    this.stripsMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, emissive: 0xffe6c0, emissiveIntensity: 0.45 })
    const strips = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.175), this.stripsMat)
    strips.position.set(0, 0.79, FRONT + 0.0135)
    s.add(strips)
    const stripsGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.175), m.glass)
    stripsGlass.position.set(0, 0.79, FRONT + 0.016)
    s.add(stripsGlass)
    this.setStrips(Array.from({ length: this.songCount }, (_, i) => ({ code: songNo(i, this.songCount) })))

    // Keuzetoetsen
    this.keys = []
    const letters = ['A', 'B', 'C', 'D', 'E', '1', '2', '3', '4', '5']
    const keyGeo = new RoundedBoxGeometry(0.044, 0.034, 0.026, 3, 0.008)
    const bezelGeo = new RoundedBoxGeometry(0.054, 0.044, 0.014, 3, 0.008)
    letters.forEach((l, i) => {
      const x = -0.29 + i * 0.0644
      const bz = new THREE.Mesh(bezelGeo, m.chrome)
      bz.position.set(x, 0.648, FRONT + 0.006)
      s.add(bz)
      const key = new THREE.Group()
      key.add(new THREE.Mesh(keyGeo, m.ivory))
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.026), new THREE.MeshPhysicalMaterial({ map: keyTexture(l), roughness: 0.3, clearcoat: 0.8 }))
      face.position.z = 0.0131
      key.add(face)
      key.position.set(x, 0.648, FRONT + 0.02)
      key.userData = { letter: l, z: FRONT + 0.02 }
      s.add(key)
      this.keys.push(key)
    })

    // Luidsprekerrooster: geweven stof met warme achtergloed, chromen spijlen en medaillon
    this.fabricMat = new THREE.MeshStandardMaterial({ map: fabricTexture(512), roughness: 0.92, emissive: 0xffa060, emissiveMap: glowTexture('rgba(255,210,170,1)', 'rgba(40,20,10,1)'), emissiveIntensity: 0.05 })
    const grille = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.44), this.fabricMat)
    grille.position.set(0, 0.36, FRONT + 0.001)
    s.add(grille)
    const gframe = new THREE.CatmullRomCurve3(
      [
        [-0.33, 0.13],
        [0.33, 0.13],
        [0.33, 0.59],
        [-0.33, 0.59],
      ].map(([x, y]) => new THREE.Vector3(x, y, FRONT + 0.008)),
      true,
      'catmullrom',
      0.02,
    )
    this.tube(gframe, 0.009, m.chrome, 120)
    const barGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.44, 16)
    for (let i = 0; i < 13; i++) {
      const bar = new THREE.Mesh(barGeo, m.chrome)
      bar.position.set(-0.3 + i * 0.05, 0.36, FRONT + 0.016)
      s.add(bar)
    }
    const hband = new THREE.Mesh(new RoundedBoxGeometry(0.66, 0.03, 0.02, 3, 0.008), m.gold)
    hband.position.set(0, 0.36, FRONT + 0.026)
    s.add(hband)
    const med = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 64), m.chrome)
    med.rotation.x = Math.PI / 2
    med.position.set(0, 0.36, FRONT + 0.03)
    s.add(med)
    const ring = new THREE.CatmullRomCurve3(
      Array.from({ length: 64 }, (_, k) => new THREE.Vector3(Math.cos((k / 64) * TAU) * 0.083, 0.36 + Math.sin((k / 64) * TAU) * 0.083, FRONT + 0.036)),
      true,
    )
    this.neonAmber = this.neon(ring, 0.0065, 0xffa040, { clips: 6 })
    const medInner = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.022, 48), m.gold)
    medInner.rotation.x = Math.PI / 2
    medInner.position.set(0, 0.36, FRONT + 0.033)
    s.add(medInner)

    // Lichtzuilen: geribd acrylaat met bubbelbuizen
    this.colTex = columnTexture(256)
    this.colTex.repeat.set(1, 2)
    this.colMat = new THREE.MeshPhysicalMaterial({ color: 0x1e0c04, emissive: 0xffffff, emissiveMap: this.colTex, emissiveIntensity: 0.9, roughness: 0.1, clearcoat: 1 })
    this.bubbles = []
    const bubbleGeo = new THREE.SphereGeometry(0.0042, 10, 8)
    const bubbleMat = (this.bubbleMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xfff0d8, emissiveIntensity: 1.6 }))
    ;[-1, 1].forEach((side) => {
      const x = side * 0.425
      const col = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.8, 0.02, 3, 0.008), this.colMat)
      col.position.set(x, 0.53, FRONT + 0.004)
      s.add(col)
      const tubeGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.76, 24, 1, true), m.glass)
      tubeGlass.position.set(x, 0.53, FRONT + 0.032)
      s.add(tubeGlass)
      const liquid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0085, 0.0085, 0.76, 16),
        new THREE.MeshPhysicalMaterial({ color: 0x000000, emissive: side < 0 ? 0xff8a3a : 0xffb050, emissiveIntensity: 1.1, roughness: 0.1, clearcoat: 1 }),
      )
      liquid.position.copy(tubeGlass.position)
      s.add(liquid)
      ;[0.145, 0.915].forEach((y) => {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 24), m.chrome)
        cap.position.set(x, y, FRONT + 0.032)
        s.add(cap)
      })
      for (let k = 0; k < 9; k++) {
        const b = new THREE.Mesh(bubbleGeo, bubbleMat)
        b.position.set(x + (Math.random() - 0.5) * 0.008, 0.16 + Math.random() * 0.74, FRONT + 0.036)
        b.userData.speed = 0.06 + Math.random() * 0.05
        s.add(b)
        this.bubbles.push(b)
      }
    })
  }

  // ───────────────────────── Binnenkant koepel ─────────────────────────
  buildDome() {
    const s = this.scene
    // Gelakte achterwand met geborsteld gouden stralen
    const sun = sunburstTexture(1024)
    const back = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.56), new THREE.MeshPhysicalMaterial({ map: sun, roughness: 0.35, metalness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.2 }))
    back.position.set(0, 1.2, -0.236)
    s.add(back)
    // Geborstelde vloerplaat van het mechaniek
    const floor = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.006, 0.54), this.mat.brushed)
    floor.position.set(0, 0.968, 0.0)
    s.add(floor)
    // Lamp in de koepel: matglazen lichtbak, uit het zicht achter de bovenrand
    this.lampMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffe2b8, emissiveIntensity: 2.2 })
    const lamp = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.012, 0.07, 2, 0.004), this.lampMat)
    lamp.position.set(0, 1.448, 0.02)
    s.add(lamp)
    const housing = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.02, 0.09, 2, 0.006), this.mat.satin)
    housing.position.set(0, 1.46, 0.02)
    s.add(housing)
  }

  // ───────────────────────── Platenspeler ─────────────────────────
  vinylGeometry() {
    if (this._vinylGeo) return this._vinylGeo
    // Oppervlak als omwentelingslichaam met polaire uv (u = hoek, v = straal):
    // verhoogd labelplateau, dunner groefgebied, opstaande rand, afgeronde kant.
    const seg = 192
    const radial = []
    const add = (a, b, n) => {
      for (let k = 0; k < n; k++) radial.push(a + ((b - a) * k) / n)
    }
    add(VINYL.label, VINYL.label + 0.04, 6)
    add(VINYL.label + 0.04, 0.97, 14)
    add(0.97, 1, 10)
    radial.push(1)
    const ss = (a, b, x) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
      return t * t * (3 - 2 * t)
    }
    const hAt = (rn) => {
      let h = REC_T.label + (REC_T.groove - REC_T.label) * ss(VINYL.label, VINYL.label + 0.035, rn)
      h += (REC_T.rim - REC_T.groove) * ss(0.972, 0.988, rn)
      h -= REC_T.rim * 0.4 * ss(0.992, 1, rn)
      return h
    }
    const pos = []
    const nor = []
    const uv = []
    const tan = []
    const idx = []
    radial.forEach((rn, i) => {
      const r = rn * REC_R
      const h = hAt(rn)
      const dh = (hAt(Math.min(1, rn + 0.002)) - hAt(Math.max(VINYL.label, rn - 0.002))) / (0.004 * REC_R)
      const nl = Math.hypot(dh, 1)
      for (let j = 0; j <= seg; j++) {
        const th = (j / seg) * TAU
        const c = Math.cos(th)
        const sn = Math.sin(th)
        pos.push(r * c, h, -r * sn)
        nor.push((-dh * c) / nl, 1 / nl, (dh * sn) / nl)
        uv.push(j / seg, vinylV(rn))
        tan.push(-sn, 0, -c, -1)
      }
      if (i < radial.length - 1) {
        for (let j = 0; j < seg; j++) {
          const a = i * (seg + 1) + j
          const b = a + seg + 1
          idx.push(a, b, a + 1, b, b + 1, a + 1)
        }
      }
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('tangent', new THREE.Float32BufferAttribute(tan, 4))
    g.setIndex(idx)
    this._vinylGeo = {
      top: g,
      edge: new THREE.CylinderGeometry(REC_R * 0.9995, REC_R * 0.9995, REC_T.rim * 1.2, 192, 1, true),
      hole: new THREE.CylinderGeometry(HOLE, HOLE, REC_T.label * 2, 64, 1, true),
      label: new THREE.RingGeometry(HOLE, REC_R * VINYL.label, 128, 1),
    }
    return this._vinylGeo
  }

  makeRecord(i) {
    const G = this.vinylGeometry()
    const g = new THREE.Group()
    g.rotation.order = 'YXZ'
    const disc = new THREE.Group()
    disc.rotation.z = 0.0025 // licht kromgetrokken: de plaat 'zwabbert' heel subtiel
    g.add(disc)
    const top = new THREE.Mesh(G.top, this.mat.vinyl)
    const bottom = new THREE.Mesh(G.top, this.mat.vinyl)
    bottom.rotation.x = Math.PI
    const edge = new THREE.Mesh(G.edge, this.mat.vinylEdge)
    const holeEdge = new THREE.Mesh(G.hole, this.mat.vinylEdge)
    const labelMat = new THREE.MeshPhysicalMaterial({ map: labelTexture({ base: LABEL_STYLES[i % LABEL_STYLES.length], code: songNo(i, this.songCount) }), roughness: 0.62, clearcoat: 0.15, clearcoatRoughness: 0.4 })
    const lt = new THREE.Mesh(G.label, labelMat)
    lt.rotation.x = -Math.PI / 2
    lt.position.y = REC_T.label + 0.00003
    const lb = new THREE.Mesh(G.label, labelMat)
    lb.rotation.x = Math.PI / 2
    lb.position.y = -REC_T.label - 0.00003
    disc.add(top, bottom, edge, holeEdge, lt, lb)
    g.userData = { disc, labelMat, index: i }
    return g
  }

  buildDeck() {
    const m = this.mat
    const deck = (this.deck = new THREE.Group())
    deck.position.set(PLATTER.x, PLATTER.y, PLATTER.z)
    deck.rotation.x = PLATTER.tilt
    this.scene.add(deck)
    // Geborstelde montageplaat met schroeven en een steun naar de vloer
    const plate = new THREE.Mesh(new RoundedBoxGeometry(0.4, 0.01, 0.31, 3, 0.004), m.brushed)
    plate.position.set(0.04, -0.021, -0.005)
    deck.add(plate)
    const screwGeo = new THREE.CylinderGeometry(0.0035, 0.0035, 0.002, 16)
    ;[
      [-0.15, -0.15],
      [0.23, -0.15],
      [-0.15, 0.13],
      [0.23, 0.13],
    ].forEach(([x, z]) => {
      const sc = new THREE.Mesh(screwGeo, m.satin)
      sc.position.set(x, -0.015, z)
      deck.add(sc)
    })
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.09, 32), m.anodized)
    post.position.set(0, -0.07, 0)
    deck.add(post)
    // Lager en motorhuis
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.012, 64), m.anodized)
    plinth.position.y = -0.012
    deck.add(plinth)

    // Plateau: gedraaid aluminium met stroboscooprand, rubber mat, chromen 45-naaf
    this.platterSpin = new THREE.Group()
    deck.add(this.platterSpin)
    const strobe = (() => {
      const c = document.createElement('canvas')
      c.width = 1024
      c.height = 32
      const g = c.getContext('2d')
      g.fillStyle = '#bdbdc2'
      g.fillRect(0, 0, 1024, 32)
      for (let k = 0; k < 90; k++) {
        g.fillStyle = '#1a1a1c'
        g.fillRect((k / 90) * 1024 + 2, 6, 1024 / 90 / 2, 9)
        g.fillRect((k / 90) * 1024 + 2 + 1024 / 180, 18, 1024 / 90 / 2, 9)
      }
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.SRGBColorSpace
      t.anisotropy = 8
      return t
    })()
    const platter = new THREE.Mesh(new THREE.CylinderGeometry(PLATTER.r, PLATTER.r * 0.985, 0.012, 128), [
      new THREE.MeshPhysicalMaterial({ map: strobe, metalness: 1, roughness: 0.2 }),
      m.satin,
      m.satin,
    ])
    this.platterSpin.add(platter)
    const mat = new THREE.Mesh(new THREE.CylinderGeometry(REC_R * 1.01, REC_R * 1.01, 0.002, 128), [
      m.rubber,
      new THREE.MeshStandardMaterial({ map: matTexture(512), roughness: 0.9 }),
      m.rubber,
    ])
    mat.position.y = MAT_TOP - 0.001
    this.platterSpin.add(mat)
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(HOLE * 0.97, HOLE * 0.99, 0.0075, 64), m.chrome)
    hub.position.y = MAT_TOP + 0.0035
    const hubCap = new THREE.Mesh(new THREE.SphereGeometry(HOLE * 0.97, 48, 12, 0, TAU, 0, Math.PI * 0.18), m.chrome)
    hubCap.position.y = MAT_TOP + 0.0072 - HOLE * 0.97 * Math.cos(Math.PI * 0.18)
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.016, 16), m.chrome)
    pin.position.y = MAT_TOP + 0.01
    // drie veerballetjes in de naaf (45-adapter)
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 12, 8), m.chrome)
      ball.position.set(Math.cos(a) * HOLE * 0.98, MAT_TOP + 0.004, Math.sin(a) * HOLE * 0.98)
      this.platterSpin.add(ball)
    }
    this.platterSpin.add(hub, hubCap, pin)

    deck.updateMatrixWorld(true)
    this.recPos = deck.localToWorld(new THREE.Vector3(0, REC_Y, 0))
    this.buildTonearm()
  }

  buildTonearm() {
    const m = this.mat
    const base = new THREE.Group()
    base.position.set(ARM.x, 0, ARM.z)
    this.deck.add(base)
    // Voet: geborstelde schijf met zwarte ring, chromen kolom
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.006, 48), m.satin)
    foot.position.y = -0.013
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 0.0062, 48), m.anodized)
    ring.position.y = -0.0128
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, PIV_Y + 0.01, 24), m.chrome)
    column.position.y = (PIV_Y - 0.02) / 2
    base.add(foot, ring, column)
    // Armsteun met U-klem (de arm rust evenwijdig aan de zijkant)
    const restPost = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, PIV_Y + 0.004, 12), m.chrome)
    restPost.position.set(0, (PIV_Y - 0.014) / 2, 0.112)
    const cradle = new THREE.Mesh(new THREE.TorusGeometry(0.0045, 0.0012, 8, 16, Math.PI), m.anodized)
    cradle.rotation.set(0, Math.PI / 2, Math.PI)
    cradle.position.set(0, PIV_Y - 0.0045, 0.112)
    base.add(restPost, cradle)
    // Liftbediening
    const cue = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.016, 16), m.satin)
    cue.position.set(0.026, -0.004, 0.03)
    const cueLever = new THREE.Mesh(new RoundedBoxGeometry(0.003, 0.003, 0.02, 2, 0.001), m.chrome)
    cueLever.position.set(0.026, 0.005, 0.038)
    cueLever.rotation.x = -0.4
    base.add(cue, cueLever)

    // Draaiend lagerhuis (yaw) met gimbal (pitch)
    const yaw = (this.armYaw = new THREE.Group())
    yaw.position.y = PIV_Y
    base.add(yaw)
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.012, 32), m.satin)
    housing.position.y = -0.008
    yaw.add(housing)
    ;[-1, 1].forEach((sx) => {
      const ear = new THREE.Mesh(new RoundedBoxGeometry(0.003, 0.012, 0.01, 2, 0.001), m.chrome)
      ear.position.set(sx * 0.008, 0, 0)
      yaw.add(ear)
    })
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.02, 8), m.chrome)
    axle.rotation.z = Math.PI / 2
    yaw.add(axle)
    const pitch = (this.armPitch = new THREE.Group())
    yaw.add(pitch)
    const L = ARM.len
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0032, L + 0.02, 20), m.chrome)
    tube.rotation.x = Math.PI / 2
    tube.position.z = (L - 0.02) / 2 - 0.012
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.008, 20), m.anodized)
    collar.rotation.x = Math.PI / 2
    collar.position.z = L - 0.03
    // Headshell met offsethoek, element, naaldhouder en vingerlift
    const head = new THREE.Group()
    head.position.set(0, 0, L)
    head.rotation.y = 0.38
    const shell = new THREE.Mesh(new RoundedBoxGeometry(0.017, 0.0035, 0.032, 2, 0.0012), m.anodized)
    shell.position.set(0, -0.0022, -0.004)
    const cart = new THREE.Mesh(new RoundedBoxGeometry(0.011, 0.0085, 0.017, 2, 0.0012), m.black)
    cart.position.set(0, -0.0082, 0)
    const cartTrim = new THREE.Mesh(new RoundedBoxGeometry(0.0112, 0.0018, 0.0172, 2, 0.0005), m.gold)
    cartTrim.position.set(0, -0.0045, 0)
    const cant = new THREE.Mesh(new THREE.CylinderGeometry(0.0004, 0.0004, 0.006, 6), m.satin)
    cant.rotation.x = Math.PI / 2 + 0.5
    cant.position.set(0, -ARM.tip + 0.0015, 0.007)
    const lift = new THREE.Mesh(new THREE.CylinderGeometry(0.0008, 0.0008, 0.014, 8), m.chrome)
    lift.rotation.set(0.3, 0, Math.PI / 2)
    lift.position.set(0.013, -0.0015, 0.006)
    head.add(shell, cart, cartTrim, cant, lift)
    // Contragewicht met kartelringen
    const cw = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.022, 40), m.satin)
    cw.rotation.x = Math.PI / 2
    cw.position.z = -0.042
    pitch.add(tube, collar, head, cw)
    for (let k = 0; k < 7; k++) {
      const kn = new THREE.Mesh(new THREE.TorusGeometry(0.0116, 0.0005, 6, 40), m.chrome)
      kn.position.z = -0.051 + k * 0.003
      pitch.add(kn)
    }
    const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.03, 12), m.chrome)
    stub.rotation.x = Math.PI / 2
    stub.position.z = -0.03
    pitch.add(stub)
    this.armHome()
  }

  /** Toonarmhoek waarbij de naald op straal r (m) van de spil staat. */
  armYawFor(r) {
    let lo = -1.4
    let hi = 0
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2
      const x = ARM.x + Math.sin(mid) * ARM.len
      const z = ARM.z + Math.cos(mid) * ARM.len
      if (Math.hypot(x, z) > r) hi = mid
      else lo = mid
    }
    return (lo + hi) / 2
  }

  armHome() {
    this.armYaw.rotation.y = 0
    this.armPitch.rotation.x = -0.012
  }

  // ───────────────────────── Platenwisselaar ─────────────────────────
  rackPose(i) {
    const n = this.songCount
    const spacing = Math.min(0.036, 0.36 / Math.max(1, n - 1))
    const x = -((n - 1) * spacing) / 2 + i * spacing
    return { x, y: RACK.y, z: RACK.z, rx: Math.PI / 2, ry: RACK.rot }
  }

  buildChanger() {
    const s = this.scene
    const m = this.mat
    // Platenrek met chromen geleiders en geborstelde wangen
    this.records = []
    for (let i = 0; i < this.songCount; i++) {
      const rec = this.makeRecord(i)
      const p = this.rackPose(i)
      rec.position.set(p.x, p.y, p.z)
      rec.rotation.set(p.rx, p.ry, 0)
      s.add(rec)
      this.records.push(rec)
    }
    ;[-0.035, 0.035].forEach((dz) => {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.48, 16), m.chrome)
      rail.rotation.z = Math.PI / 2
      rail.position.set(0, RACK.y - REC_R - 0.006, RACK.z + dz)
      s.add(rail)
    })
    ;[-1, 1].forEach((sx) => {
      const cheek = new THREE.Mesh(new RoundedBoxGeometry(0.006, 0.06, 0.12, 2, 0.002), m.brushed)
      cheek.position.set(sx * 0.24, RACK.y - REC_R + 0.01, RACK.z)
      s.add(cheek)
    })

    // Portaal: twee zijgeleiders (z), een brug met dubbele rail en draadspil (x), een slede
    // met telescooparm en een klauw met rubberen vingers.
    ;[-1, 1].forEach((sx) => {
      const g = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.32, 12), m.chrome)
      g.rotation.x = Math.PI / 2
      g.position.set(sx * 0.225, RAIL_Y + 0.012, -0.08)
      s.add(g)
    })
    const bridge = (this.bridge = new THREE.Group())
    bridge.position.set(0, RAIL_Y, RACK.z)
    s.add(bridge)
    ;[-0.016, 0.016].forEach((dz) => {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.46, 16), m.chrome)
      r.rotation.z = Math.PI / 2
      r.position.z = dz
      bridge.add(r)
    })
    const screwTex = (() => {
      const c = document.createElement('canvas')
      c.width = 64
      c.height = 256
      const g = c.getContext('2d')
      g.fillStyle = '#b8b8bc'
      g.fillRect(0, 0, 64, 256)
      g.strokeStyle = '#3a3a3e'
      g.lineWidth = 3
      for (let y = -64; y < 320; y += 8) {
        g.beginPath()
        g.moveTo(0, y)
        g.lineTo(64, y + 16)
        g.stroke()
      }
      const t = new THREE.CanvasTexture(c)
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.repeat.set(1, 6)
      t.colorSpace = THREE.SRGBColorSpace
      return t
    })()
    this.screw = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.44, 16), new THREE.MeshPhysicalMaterial({ map: screwTex, metalness: 1, roughness: 0.3 }))
    this.screw.rotation.z = Math.PI / 2
    this.screw.position.y = 0.012
    bridge.add(this.screw)
    ;[-1, 1].forEach((sx) => {
      const end = new THREE.Mesh(new RoundedBoxGeometry(0.014, 0.034, 0.05, 2, 0.003), m.anodized)
      end.position.set(sx * 0.225, 0.006, 0)
      bridge.add(end)
    })

    const carriage = (this.carriage = new THREE.Group())
    bridge.add(carriage)
    carriage.add(new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.03, 0.052, 3, 0.006), m.satin))
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.024, 24), m.anodized)
    motor.position.set(0, 0.026, 0)
    carriage.add(motor)
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.03, 20), m.chrome)
    sleeve.position.y = -0.028
    carriage.add(sleeve)
    const rod = (this.gripRod = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 1, 16), m.chrome))
    rod.position.y = -0.5
    this.gripRodPivot = new THREE.Group()
    this.gripRodPivot.add(rod)
    carriage.add(this.gripRodPivot)
    const claw = (this.claw = new THREE.Group())
    const head = new THREE.Mesh(new RoundedBoxGeometry(0.018, 0.012, 0.03, 2, 0.003), m.anodized)
    claw.add(head)
    this.fingers = [-1, 1].map((sz) => {
      const f = new THREE.Group()
      const blade = new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.03, 0.0035, 2, 0.001), m.chrome)
      blade.position.y = -0.014
      const pad = new THREE.Mesh(new RoundedBoxGeometry(0.01, 0.01, 0.002, 2, 0.0008), m.rubber)
      pad.position.set(0, -0.022, -sz * 0.0025)
      f.add(blade, pad)
      f.position.z = sz * 0.012
      f.userData.open = sz * 0.012
      f.userData.closed = sz * 0.0045
      claw.add(f)
      return f
    })
    this.holder = new THREE.Group() // grijppunt (bovenrand van de plaat)
    this.holder.position.y = -CLAW_DROP + 0.006
    claw.add(this.holder)
    carriage.add(claw)
    carriage.position.x = 0.2
    this.setArmLength(0.04)
  }

  setArmLength(len) {
    this.gripArmLen = len
    this.gripRodPivot.scale.y = len
    this.claw.position.y = -len - 0.006
  }

  /** Waar het portaal moet staan zodat het grijppunt op `p` (wereld) komt. */
  gantryFor(p) {
    return { x: p.x, z: p.z, len: RAIL_Y - p.y - 0.006 - (CLAW_DROP - 0.006) }
  }

  fingersTo(tl, closed, at) {
    this.fingers.forEach((f) => tl.to(f.position, { z: closed ? f.userData.closed : f.userData.open, duration: 0.16, ease: 'power2.inOut' }, at))
  }

  // ───────────────────────── Licht ─────────────────────────
  buildLights() {
    const s = this.scene
    s.add(new THREE.HemisphereLight(0xffe2c2, 0x0c0806, 0.35))
    // Hoofdlicht schuin van boven-rechts, zachte rand zodat er geen harde vlek op de kast valt
    const key = new THREE.SpotLight(0xffdcb4, 13, 12, 0.5, 0.95, 1.6)
    key.position.set(1.5, 3.3, 3.2)
    key.target.position.set(0, 0.85, 0)
    s.add(key, key.target)
    const fill = new THREE.SpotLight(0xffc49a, 4, 10, 0.6, 1, 1.6)
    fill.position.set(-2.4, 1.5, 2.6)
    fill.target.position.set(0, 0.8, 0)
    s.add(fill, fill.target)
    // Muurlicht achter de jukebox: maakt het silhouet los van de achtergrond
    const wash = new THREE.SpotLight(0xffc88a, 16, 6, 0.75, 1, 1.3)
    wash.position.set(0, 3.0, 0.6)
    wash.target.position.set(0, 1.7, -0.62)
    s.add(wash, wash.target)
    // Binnenverlichting koepel: zacht vlak licht van de lamp + een gericht spotje voor de groefglans
    this.domeArea = new THREE.RectAreaLight(0xffe4c0, 3.5, 0.24, 0.07)
    this.domeArea.position.set(0, 1.44, 0.02)
    this.domeArea.lookAt(0, 1.0, 0.04)
    s.add(this.domeArea)
    this.domeSpot = new THREE.SpotLight(0xfff0dc, 2.2, 1.2, 0.45, 0.6, 1.4)
    this.domeSpot.position.set(-0.17, 1.38, -0.16)
    this.domeSpot.target.position.copy(this.recPos)
    s.add(this.domeSpot, this.domeSpot.target)
    // Feestverlichting: twee gekleurde spots die over de muur zwaaien (alleen in fase 2/finale)
    this.partySpots = [-1, 1].map((sx) => {
      const sp = new THREE.SpotLight(0xffffff, 0, 7, 0.32, 0.7, 1.2)
      sp.position.set(sx * 1.3, 2.7, 1.2)
      sp.target.position.set(0, 1.6, -0.62)
      s.add(sp, sp.target)
      return sp
    })
    // Gloed van het rooster naar voren
    this.grilleLight = new THREE.PointLight(0xffa060, 0.3, 1.4, 1.6)
    this.grilleLight.position.set(0, 0.36, 0.55)
    s.add(this.grilleLight)
  }

  // ───────────────────────── Camera ─────────────────────────
  /**
   * Kaders. Met `fit` wordt de hele jukebox ingepast (de bovenkant op `margin` van de
   * bovenrand). Met `focus` kijkt de camera naar een punt vanaf `pitch`/`yaw`, met een
   * zichtbare breedte `width` (m) en het brandpunt op schermhoogte `ndcY` (−1..1).
   */
  static FRAMES = {
    full: { fit: true, width: 1.2, minH: 1.9, top: 1.68, margin: 0.09, pitch: -0.1, fov: 30 },
    close: { fit: true, width: 0.86, minH: 1.25, top: 1.62, margin: 0.06, pitch: -0.18, fov: 28 },
    dome: { focus: [0, 1.2, 0.04], width: 0.9, pitch: -0.12, yaw: 0, ndcY: 0.12, fov: 28 },
    present: { focus: [0, 1.22, 0.04], width: 0.44, pitch: -0.04, yaw: 0.12, ndcY: 0.1, fov: 24 },
    deck: { focus: 'record', width: 0.29, pitch: -0.2, yaw: -0.36, ndcY: 0.26, fov: 24 },
    label: { focus: 'record', width: 0.135, pitch: -0.86, yaw: 0, ndcY: 0.22, fov: 20 },
  }

  frameCamera(name) {
    const f = JukeboxScene.FRAMES[name] ?? JukeboxScene.FRAMES.full
    const aspect = this.camera.aspect
    const th = Math.tan(THREE.MathUtils.degToRad(f.fov / 2))
    const d = Math.max(f.width / (2 * th * aspect), (f.minH ?? f.width * 0.75) / (2 * th))
    const yaw = f.yaw ?? 0
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(f.pitch), Math.sin(-f.pitch), Math.cos(yaw) * Math.cos(f.pitch))
    const target = new THREE.Vector3()
    const pos = new THREE.Vector3()
    if (f.focus) {
      const focus = f.focus === 'record' ? this.recPos.clone().add(new THREE.Vector3(0, 0.004, 0)) : new THREE.Vector3(...f.focus)
      pos.copy(focus).addScaledVector(dir, d)
      // brandpunt hoger of lager in beeld: richtpunt langs de 'omhoog'-as van de camera verschuiven
      const up = new THREE.Vector3(0, 1, 0).addScaledVector(dir, -dir.y).normalize()
      target.copy(focus).addScaledVector(up, -(f.ndcY ?? 0) * d * th)
    } else {
      // Zoek de kijkhoogte waarbij de bovenkant van de jukebox precies op de gewenste plek valt
      const cam = (this.tmpCam ??= new THREE.PerspectiveCamera())
      cam.fov = f.fov
      cam.aspect = aspect
      cam.updateProjectionMatrix()
      const top = new THREE.Vector3(0, f.top, 0)
      const want = 1 - 2 * f.margin
      let ty = f.top - d * th
      for (let k = 0; k < 8; k++) {
        target.set(0, ty, 0)
        cam.position.copy(target).addScaledVector(dir, d)
        cam.lookAt(target)
        cam.updateMatrixWorld()
        ty += (top.clone().project(cam).y - want) * d * th * 0.9
      }
      target.set(0, ty, 0)
      pos.copy(target).addScaledVector(dir, d)
    }
    return { pos, target, fov: f.fov, d }
  }

  /** Vloeiende camerabeweging naar een kader (filmisch: langzaam op gang, zacht landen). */
  applyFraming(name, duration = 1.6, ease = 'power2.inOut') {
    this.framing = name
    const to = this.frameCamera(name)
    this.camDist = to.d
    this.cameraTween?.kill()
    if (!duration) {
      this.cam.pos.copy(to.pos)
      this.cam.target.copy(to.target)
      this.cam.fov = to.fov
      return
    }
    const s = { p: 0 }
    const fromPos = this.cam.pos.clone()
    const fromTarget = this.cam.target.clone()
    const fromFov = this.cam.fov
    // lichte boog in de baan, zodat de camera niet in een rechte lijn 'schuift'
    const lift = Math.min(0.12, fromPos.distanceTo(to.pos) * 0.08)
    this.cameraTween = gsap.to(s, {
      p: 1,
      duration,
      ease,
      onUpdate: () => {
        const k = s.p
        this.cam.pos.lerpVectors(fromPos, to.pos, k)
        this.cam.pos.y += Math.sin(k * Math.PI) * lift
        this.cam.target.lerpVectors(fromTarget, to.target, k)
        this.cam.fov = fromFov + (to.fov - fromFov) * k
      },
    })
  }

  // ───────────────────────── Weergave-API ─────────────────────────
  setStrips(strips, active = -1) {
    const t = stripsTexture(strips, active)
    this.stripsMat.map?.dispose()
    this.stripsMat.map = t
    this.stripsMat.emissiveMap = t
    this.stripsMat.needsUpdate = true
  }

  setDisplay(text) {
    this.displayMat.emissiveMap?.dispose()
    this.displayMat.emissiveMap = displayTexture(text)
    this.displayMat.needsUpdate = true
  }

  setRecordLabel(i, opts) {
    const rec = this.records[i]
    if (!rec) return
    const lm = rec.userData.labelMat
    lm.map?.dispose()
    lm.map = labelTexture({ base: LABEL_STYLES[i % LABEL_STYLES.length], code: songNo(i, this.songCount), ...opts })
    lm.needsUpdate = true
  }

  pressKeys(codeStr) {
    const tl = gsap.timeline()
    ;[...codeStr].forEach((ch, k) => {
      const key = this.keys.find((kk) => kk.userData.letter === ch)
      if (!key) return
      tl.call(() => this.sfx('key'), null, k * 0.38)
      tl.to(key.position, { z: key.userData.z - 0.012, duration: 0.08, ease: 'power2.in' }, k * 0.38)
      tl.to(key.position, { z: key.userData.z, duration: 0.25, ease: 'back.out(3)' }, k * 0.38 + 0.18)
    })
    return tl
  }

  /** Portaal en arm tegelijk naar een grijppunt bewegen. */
  gantryTo(tl, p, at, duration = 0.9, ease = 'power2.inOut') {
    const g = this.gantryFor(p)
    tl.to(this.bridge.position, { z: g.z, duration, ease }, at)
    tl.to(this.carriage.position, { x: g.x, duration, ease }, at)
    tl.to(this, { gripArmLen: g.len, duration, ease, onUpdate: () => this.setArmLength(this.gripArmLen) }, at)
  }

  /** Grijppunt (wereld) waarop de plaat in de draaitafelstand hangt. */
  platterGrip() {
    return this.deck.localToWorld(new THREE.Vector3(0, REC_Y, -REC_R))
  }

  /**
   * Plaat uit het rek pakken en op de draaitafel leggen; resolved zodra de naald in de
   * groef zit. Met `cinematic` volgt de camera de handeling: koepel → plaat in de klauw →
   * laag over de draaitafel. `speed` > 1 = sneller (zelfde bewegingen, ook de camera).
   */
  loadRecord(i, { cinematic = false, play = true, speed = 1 } = {}) {
    const rec = this.records[i]
    this.current = i
    this.playing = false
    const home = this.rackPose(i)
    const tl = gsap.timeline().timeScale(speed)
    this.seq?.kill()
    this.seq = tl
    const grip = new THREE.Vector3(home.x, home.y + REC_R, home.z)
    const above = grip.clone().setY(grip.y + 0.07)
    const present = new THREE.Vector3(0, 1.33, 0.045)
    const tilt = PLATTER.tilt - Math.PI / 2
    const final = this.platterGrip()

    if (cinematic) tl.call(() => this.applyFraming('dome', 2.2 / speed), null, 0)
    tl.add(this.pressKeys(code(i)), 0.3)
    // 1. Portaal naar de plaat; klauw draait mee met de stand van het rek
    tl.call(() => this.sfx('motor', 1.0), null, 1.0)
    this.gantryTo(tl, above, 1.0, 1.0)
    tl.to(this.claw.rotation, { y: home.ry, duration: 0.6, ease: 'power2.inOut' }, 1.3)
    // 2. Arm zakt, vingers sluiten om de rand
    this.gantryTo(tl, grip, 2.05, 0.4, 'power2.out')
    this.fingersTo(tl, true, 2.45)
    tl.call(() => {
      this.sfx('click', 0, 1.4)
      this.holder.attach(rec)
    }, null, 2.62)
    // 3. Optillen, naar de camera draaien en naar voren brengen (label in beeld)
    this.gantryTo(tl, above.clone().setY(above.y - 0.01), 2.7, 0.55)
    if (cinematic) tl.call(() => this.applyFraming('present', 1.7 / speed), null, 2.8)
    tl.call(() => this.sfx('motor', 0.9), null, 3.2)
    this.gantryTo(tl, present, 3.2, 1.0)
    tl.to(this.claw.rotation, { y: 0, duration: 0.9, ease: 'power2.inOut' }, 3.25)
    // 4. Plaat kantelt in de klauw en zakt op de spil
    tl.to(this.holder.rotation, { x: tilt, duration: 0.9, ease: 'power2.inOut' }, 4.55)
    if (cinematic) tl.call(() => this.applyFraming('deck', 3.0 / speed, 'power2.inOut'), null, 4.6)
    tl.call(() => this.sfx('motor', 0.9), null, 5.2)
    this.gantryTo(tl, final.clone().setY(final.y + 0.03), 5.2, 0.7)
    this.gantryTo(tl, final, 5.9, 0.45, 'power1.inOut')
    this.fingersTo(tl, false, 6.4)
    tl.call(() => {
      this.sfx('click', 0, 0.6)
      this.scene.attach(rec)
      rec.position.copy(this.recPos)
      rec.rotation.set(PLATTER.tilt, 0, 0)
      rec.userData.disc.rotation.y = 0 // label rechtop
      this.holder.rotation.set(0, 0, 0)
    }, null, 6.55)
    this.gantryTo(tl, above.clone().set(0.18, RAIL_Y - 0.08, RACK.z), 6.6, 0.9)
    if (!play) return new Promise((res) => tl.call(res, null, 7.0))
    // 5. Draaitafel op toeren, toonarm erin, naald zakt
    tl.to(this, { spin: SPIN, duration: 1.3, ease: 'power1.in' }, 6.6)
    this.armIn(tl, 7.0)
    return new Promise((res) => tl.call(res, null, 8.85))
  }

  /** Toonarm optillen, inzwenken en laten zakken (begint op `at`, duurt ±1,8 s). */
  armIn(tl, at) {
    const start = this.armYawFor(REC_R * 0.962)
    tl.call(() => this.sfx('motor', 0.9), null, at)
    tl.to(this.armPitch.rotation, { x: -0.075, duration: 0.3, ease: 'power2.out' }, at)
    tl.to(this.armYaw.rotation, { y: start, duration: 1.0, ease: 'power2.inOut' }, at + 0.3)
    tl.to(this.armPitch.rotation, { x: 0.0, duration: 0.5, ease: 'power2.in' }, at + 1.35)
    tl.call(() => {
      this.armCreep = 0
      this.playR = REC_R * 0.962
      this.playing = true
      this.sfx('needle')
    }, null, at + 1.85)
  }

  armOut(tl, at, { home = true } = {}) {
    tl.call(() => (this.playing = false), null, at)
    tl.to(this.armPitch.rotation, { x: -0.075, duration: 0.3, ease: 'power2.out' }, at)
    tl.to(this.armYaw.rotation, { y: home ? 0 : -0.25, duration: 0.8, ease: 'power2.inOut' }, at + 0.3)
    if (home) tl.to(this.armPitch.rotation, { x: -0.012, duration: 0.3 }, at + 1.1)
  }

  /**
   * Onthulling op het label: naald omhoog, plaat remt af tot het label rechtop staat,
   * camera recht boven het label, nieuw label. Resolved zodra het label te lezen is.
   */
  presentLabel(opts) {
    const i = this.current
    const rec = this.records[i]
    if (!rec) return Promise.resolve()
    const tl = gsap.timeline()
    this.seq?.kill()
    this.seq = tl
    this.armOut(tl, 0, { home: false })
    tl.call(() => this.sfx('motor', 1.2), null, 0.2)
    // remmen tot een veelvoud van 2π (label rechtop voor de camera)
    tl.call(() => {
      const disc = rec.userData.disc
      const a = disc.rotation.y
      const still = this.spin < 0.3
      const target = still ? Math.round(a / TAU) * TAU : Math.floor((a - 2.4) / TAU) * TAU
      const D = a - target
      const w = Math.max(1.5, this.spin)
      this.spin = 0
      this.manualSpin = true
      this.brake = gsap.to(disc.rotation, { y: target, duration: still ? 0.5 : (2 * D) / w, ease: 'power1.out' })
    }, null, 0.25)
    tl.call(() => this.applyFraming('label', 2.0), null, 0.35)
    tl.call(() => this.setRecordLabel(i, opts), null, 1.4)
    return new Promise((res) => tl.call(res, null, 2.6))
  }

  /** Na de onthulling: plaat weer op toeren, naald erin, camera terug naar de draaitafel. */
  resumePlay({ frame = 'deck' } = {}) {
    const tl = gsap.timeline()
    this.seq?.kill()
    this.seq = tl
    this.brake?.kill()
    tl.call(() => {
      this.manualSpin = false
      this.spin = 0
    }, null, 0)
    tl.to(this, { spin: SPIN, duration: 0.9, ease: 'power1.in' }, 0)
    tl.call(() => this.applyFraming(frame, 2.2), null, 0.1)
    tl.call(() => this.sfx('motor', 0.6), null, 0.3)
    tl.to(this.armYaw.rotation, { y: this.armYawFor(REC_R * 0.8), duration: 0.8, ease: 'power2.inOut' }, 0.3)
    tl.to(this.armPitch.rotation, { x: 0, duration: 0.45, ease: 'power2.in' }, 1.1)
    tl.call(() => {
      this.armCreep = 0
      this.playR = REC_R * 0.8
      this.playing = true
      this.sfx('needle')
    }, null, 1.55)
    return new Promise((res) => tl.call(res, null, 1.6))
  }

  /** Plaat terug in het rek (`speed` > 1 = sneller, zelfde bewegingen). */
  returnRecord({ speed = 1 } = {}) {
    const i = this.current
    if (i < 0) return Promise.resolve()
    const rec = this.records[i]
    const home = this.rackPose(i)
    this.current = -1
    const tl = gsap.timeline().timeScale(speed)
    this.seq?.kill()
    this.seq = tl
    this.brake?.kill()
    this.manualSpin = false
    const grip = new THREE.Vector3(home.x, home.y + REC_R, home.z)
    const above = grip.clone().setY(grip.y + 0.07)
    const final = this.platterGrip()
    const tilt = PLATTER.tilt - Math.PI / 2
    this.armOut(tl, 0)
    tl.to(this, { spin: 0, duration: 1.0, ease: 'power2.out' }, 0.2)
    tl.set(this.holder.rotation, { x: tilt }, 0)
    tl.call(() => this.sfx('motor', 1.4), null, 0.9)
    this.gantryTo(tl, final.clone().setY(final.y + 0.03), 0.9, 0.8)
    this.gantryTo(tl, final, 1.7, 0.35)
    this.fingersTo(tl, true, 2.05)
    tl.call(() => {
      this.sfx('click', 0, 1.2)
      rec.userData.disc.rotation.y %= TAU
      this.holder.attach(rec)
    }, null, 2.22)
    this.gantryTo(tl, new THREE.Vector3(0, 1.33, 0.045), 2.3, 0.7)
    tl.to(this.holder.rotation, { x: 0, duration: 0.7, ease: 'power2.inOut' }, 2.55)
    tl.call(() => this.sfx('motor', 1.3), null, 3.2)
    this.gantryTo(tl, above, 3.2, 1.0)
    tl.to(this.claw.rotation, { y: home.ry, duration: 0.8, ease: 'power2.inOut' }, 3.4)
    this.gantryTo(tl, grip, 4.25, 0.4)
    this.fingersTo(tl, false, 4.65)
    tl.call(() => {
      this.scene.attach(rec)
      rec.position.set(home.x, home.y, home.z)
      rec.rotation.set(home.rx, home.ry, 0)
      this.sfx('click', 0, 0.5)
    }, null, 4.8)
    this.gantryTo(tl, above.clone().set(0.18, RAIL_Y - 0.08, RACK.z), 4.85, 0.8)
    tl.to(this.claw.rotation, { y: 0, duration: 0.5 }, 4.9)
    return new Promise((res) => tl.call(res, null, 5.0))
  }

  /** Direct in speelstand zetten (bij overslaan van de animatie). */
  placeInstant(i) {
    this.seq?.kill()
    this.brake?.kill()
    this.manualSpin = false
    this.records.forEach((r, k) => {
      if (r.parent !== this.scene) this.scene.attach(r)
      const p = this.rackPose(k)
      r.position.set(p.x, p.y, p.z)
      r.rotation.set(p.rx, p.ry, 0)
    })
    const rec = this.records[i]
    rec.position.copy(this.recPos)
    rec.rotation.set(PLATTER.tilt, 0, 0)
    this.current = i
    this.spin = SPIN
    this.playing = true
    this.playR = REC_R * 0.85
    this.armCreep = 0
    this.armYaw.rotation.y = this.armYawFor(REC_R * 0.85)
    this.armPitch.rotation.x = 0
    this.holder.rotation.set(0, 0, 0)
    this.claw.rotation.set(0, 0, 0)
    this.fingers.forEach((f) => (f.position.z = f.userData.open))
    this.bridge.position.z = RACK.z
    this.carriage.position.x = 0.18
    this.setArmLength(0.054)
  }

  // ───────────────────────── Verlichting ─────────────────────────
  setPower(p, duration = 1) {
    this.powerTween?.kill()
    this.powerTween = gsap.to(this, { power: p, duration, ease: 'power2.inOut' })
  }

  /** Opstarten: verlichting flikkert aan zoals oude tl-buizen en neon. */
  bootUp() {
    this.powerTween?.kill()
    const tl = (this.powerTween = gsap.timeline())
    tl.set(this, { power: 0 })
    ;[[0.35, 0.5], [0.45, 0.05], [0.75, 0.7], [0.85, 0.15], [1.2, 0.55], [1.3, 0.25], [1.7, 0.85], [1.8, 0.6]].forEach(([at, v]) => tl.set(this, { power: v }, at))
    tl.to(this, { power: 1, duration: 0.8, ease: 'power2.out' }, 1.9)
    return new Promise((res) => tl.call(res, null, 2.7))
  }

  setParty(on, duration = 1.5) {
    this.partyTween?.kill()
    this.partyTween = gsap.to(this, { party: on ? 1 : 0, duration, ease: 'power2.inOut' })
  }

  setOrbit(amp, duration = 2) {
    gsap.to(this, { orbit: amp, duration, ease: 'power2.inOut' })
  }

  // ───────────────────────── Lus ─────────────────────────
  tick() {
    const rawDt = this.clock.getDelta()
    const dt = Math.min(0.05, rawDt)
    const t = this.clock.elapsedTime
    const lvl = this.getLevel?.() ?? 0
    this.level = (this.level ?? 0) * 0.85 + lvl * 0.15
    this.adaptQuality(rawDt)

    // Draaien: plateau en plaat samen; bij remmen volgt het plateau de plaat
    const rec = this.current >= 0 ? this.records[this.current] : null
    const disc = rec?.userData.disc
    const onPlatter = rec && rec.parent === this.scene && Math.abs(rec.rotation.x - PLATTER.tilt) < 0.01
    if (this.manualSpin && disc) {
      const prev = this.prevDisc ?? disc.rotation.y
      this.platterSpin.rotation.y += disc.rotation.y - prev
      this.prevDisc = disc.rotation.y
    } else {
      const step = this.spin * dt
      this.platterSpin.rotation.y -= step
      if (onPlatter) disc.rotation.y -= step
      this.prevDisc = disc?.rotation.y
    }
    // Naald volgt de groef (kruipt naar binnen) en veert mee met de kromming van de plaat
    if (this.playing && onPlatter) {
      this.armCreep = Math.min(REC_R * 0.06, this.armCreep + dt * 0.00012)
      const r = (this.playR ?? REC_R * 0.962) - this.armCreep
      const want = this.armYawFor(r)
      this.armYaw.rotation.y += (want - this.armYaw.rotation.y) * Math.min(1, dt * 3)
      this.armPitch.rotation.x = Math.sin(disc.rotation.y) * 0.0012
    }
    // Draadspil draait mee met de slede
    const cx = this.carriage.position.x
    this.screw.rotation.y += (cx - (this.prevCx ?? cx)) * 160
    this.prevCx = cx

    // Licht
    const P = this.power
    const party = this.party
    this.bandTex.offset.y = (this.bandTex.offset.y - dt * (0.06 + party * 0.25)) % 1
    this.colTex.offset.y = (this.colTex.offset.y - dt * (0.1 + party * 0.3)) % 1
    const pulse = 1 + this.level * (0.5 + party * 0.6)
    this.neonRose.emissiveIntensity = (2.6 * pulse + Math.sin(t * 1.3) * 0.1) * P
    this.neonRose.userData.halo.uniforms.uStrength.value = 0.5 * pulse * P
    this.neonAmber.emissiveIntensity = 2.2 * pulse * P
    this.neonAmber.userData.halo.uniforms.uStrength.value = 0.45 * pulse * P
    this.bandMat.emissiveIntensity = 0.8 * pulse * P
    this.colMat.emissiveIntensity = 0.9 * P * (1 + party * 0.4)
    this.bubbleMat.emissiveIntensity = 1.6 * P
    this.lampMat.emissiveIntensity = 2.2 * P
    this.domeArea.intensity = 3.5 * P
    this.domeSpot.intensity = 2.2 * P
    this.stripsMat.emissiveIntensity = 0.45 * P
    this.displayMat.emissiveIntensity = 1.2 * P
    this.fabricMat.emissiveIntensity = (0.04 + this.level * 0.18) * P
    this.grilleLight.intensity = (0.15 + this.level * 0.6) * P
    // Neon: normaal langzaam tussen warm rood en amber; in feeststand door alle kleuren
    const calm = (0.985 + Math.sin(t * 0.13) * 0.035) % 1
    this.neonRose.emissive.setHSL(party > 0.01 ? (calm + party * ((t * 0.09) % 1)) % 1 : calm, 0.92, 0.58)
    this.neonRose.userData.halo.uniforms.uColor.value.copy(this.neonRose.emissive)
    this.colMat.emissive.setHSL(((t * 0.05) % 1) * party + 0.08 * (1 - party), party * 0.8, 0.5 + 0.5 * (1 - party))
    this.partySpots.forEach((sp, k) => {
      sp.intensity = party * 9 * (0.8 + this.level * 0.6)
      sp.color.setHSL((t * 0.07 + k * 0.45) % 1, 0.85, 0.55)
      sp.target.position.x = Math.sin(t * 0.6 + k * Math.PI) * 1.1
      sp.target.position.y = 1.5 + Math.sin(t * 0.43 + k) * 0.5
    })

    for (const b of this.bubbles) {
      b.position.y += b.userData.speed * dt
      if (b.position.y > 0.9) b.position.y = 0.16
    }

    // Camera: zachte, ademende handcamera
    this.idle += dt
    const d = this.camDist ?? 4
    const sway = Math.min(0.012, d * 0.0035)
    this.camera.position.set(
      this.cam.pos.x + Math.sin(this.idle * 0.21) * sway,
      this.cam.pos.y + Math.sin(this.idle * 0.17) * sway * 0.5,
      this.cam.pos.z + Math.sin(this.idle * 0.13) * sway * 0.4,
    )
    if (this.orbit > 0.001) {
      // langzaam om de jukebox heen draaien (overgang, finale)
      const off = this.camera.position.clone().sub(this.cam.target)
      off.applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.sin(this.idle * 0.16) * this.orbit)
      this.camera.position.copy(this.cam.target).add(off)
    }
    if (this.camera.fov !== this.cam.fov) {
      this.camera.fov = this.cam.fov
      this.camera.updateProjectionMatrix()
    }
    this.camera.lookAt(this.cam.target)
    this.renderer.render(this.scene, this.camera)
  }

  /** Verlaag de resolutie op trage toestellen (gemeten over de eerste seconden). */
  adaptQuality(dt) {
    const p = this.perf
    if (p.done || dt > 0.25) return
    p.n++
    p.t += dt
    if (p.n < 90) return
    const avg = p.t / p.n
    p.n = 0
    p.t = 0
    if (avg > 0.024 && this.dpr > 1) {
      this.dpr = Math.max(1, this.dpr - 0.35)
      this.renderer.setPixelRatio(this.dpr)
      this.resize()
    } else p.done = true
  }

  /**
   * Tekenen aan/uit. Uit = geen frames (accu, warmte, audio op een telefoon van de organisatie);
   * de mechaniek (GSAP-tijdlijnen) loopt gewoon door, dus het spelverloop wacht nergens op.
   */
  setRendering(on) {
    if (this.renderingOn === on) return
    this.renderingOn = on
    this.renderer.domElement.style.visibility = on ? '' : 'hidden'
    if (on) {
      this.clock.getDelta() // geen grote sprong na de pauze
      this.renderer.setAnimationLoop(() => this.tick())
    } else this.renderer.setAnimationLoop(null)
  }

  resize() {
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    if (!w || !h) return
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
    this.applyFraming(this.framing, 0)
  }

  dispose() {
    this.ro.disconnect()
    this.renderer.setAnimationLoop(null)
    this.seq?.kill()
    this.brake?.kill()
    this.cameraTween?.kill()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}

/** Zachte gloed rond een buis of lamp: helderst waar je recht op het oppervlak kijkt. */
function glowMaterial(color, strength = 0.5, power = 2.2) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength }, uPower: { value: power } },
    vertexShader: `
      varying vec3 vN; varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uStrength; uniform float uPower;
      varying vec3 vN; varying vec3 vV;
      void main() {
        float f = pow(abs(dot(normalize(vN), normalize(vV))), uPower);
        gl_FragColor = vec4(uColor * f * uStrength, 1.0);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  })
}

/** Nummeraanduiding zoals teams en organisatie die zien: "1/10". */
export const songNo = (i, n) => `${i + 1}/${n}`

/** Toetscode op het bedieningspaneel van de jukebox (alleen voor de toetsanimatie). */
export function code(i) {
  return `${String.fromCharCode(65 + Math.floor(i / 5))}${(i % 5) + 1}`
}
