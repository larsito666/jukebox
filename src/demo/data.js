// Fictieve demo-data: teams, nummers en voorbeeldantwoorden.
// Alleen titels/artiesten/jaartallen als feitelijke gegevens; geen muziek in de broncode.

export const TEAMS = [
  { id: 0, name: 'Vinyl Vandalen', members: ['Sanne', 'Joost'], color: '#ffc24a', emblem: '★' },
  { id: 1, name: 'De Naaldjes', members: ['Mila', 'Thijs'], color: '#ff3d9a', emblem: '♥' },
  { id: 2, name: 'Neon Ninjas', members: ['Fleur', 'Daan'], color: '#2ee6d6', emblem: '✦' },
  { id: 3, name: 'B-kanters', members: ['Noor', 'Bram'], color: '#ff5a3c', emblem: '♦' },
]

// Fictieve nummers (bedacht, bestaan niet). Volgorde = speelvolgorde (bewust niet chronologisch).
// Een lokaal gekozen bestand in de demo hoort altijd bij nummer 1.
export const ALL_SONGS = [
  { artist: 'The Velvet Comets', title: 'Satellite Heart', year: 1980, color: '#1f6feb' },
  { artist: 'Luna Vesper', title: 'Middernachtexpress', year: 2013, color: '#c9a227' },
  { artist: 'De Zilveren Snaren', title: 'Neonlicht in Vegas', year: 1975, color: '#b91c1c' },
  { artist: 'Mira & de Maanvissers', title: 'Zomer op Zandvoort', year: 1996, color: '#ec4899' },
  { artist: 'Polar Echo', title: 'Northern Signal', year: 1985, color: '#0ea5e9' },
  { artist: 'Ruby Calloway', title: 'Paper Crown', year: 2006, color: '#7c3aed' },
  { artist: 'Johnny Chrome', title: 'Diamond Highway', year: 1982, color: '#111827' },
  { artist: 'Nova Sterling', title: 'Gravity Waltz', year: 2020, color: '#a855f7' },
  { artist: 'Static Orchard', title: 'Rust & Roses', year: 1991, color: '#16a34a' },
  { artist: 'Kid Kaleidoscope', title: 'Jump the Moon', year: 2003, color: '#f97316' },
  { artist: 'Les Paillettes', title: 'Disco Domino', year: 1977, color: '#e11d48' },
  { artist: 'Ivy Marlowe', title: 'Silver Lining Street', year: 2010, color: '#334155' },
  { artist: 'Sunny Delacroix', title: 'Dance Me Home', year: 1987, color: '#db2777' },
  { artist: 'The Penny Lanterns', title: 'Harbour Lights', year: 1968, color: '#65a30d' },
  { artist: 'Pixie Pop', title: 'Bubblegum Rocket', year: 1998, color: '#f472b6' },
].map((s, i) => ({ ...s, id: i, seed: 1000 + i * 77 }))

export function songsFor(count) {
  return ALL_SONGS.slice(0, count)
}

// ───── Deterministische pseudo-random ─────
export function rng(seed) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return ((s >>> 0) % 100000) / 100000
  }
}

const DECOY_ARTISTS = ['De Glitterbende', 'Marco Moonshine', 'The Lemon Sisters', 'Captain Cassette', 'Elektra Blue', 'Los Flamingos', 'Tante Toetertje', 'The Jukeboys', 'Velvet Underpass', 'Robbie Rimpel']
const DECOY_TITLES = ['Dansvloerkoorts', 'Rock & Rol', 'Geen idee…', 'Midnight Mambo', 'Toffee Love', 'Zandkasteel', 'Radio Romance', 'Wolkenkrabber']

function typo(str, r) {
  if (str.length < 4) return str.toLowerCase()
  const i = 1 + Math.floor(r() * (str.length - 2))
  const kind = Math.floor(r() * 3)
  if (kind === 0) return (str.slice(0, i) + str.slice(i + 1)).toLowerCase() // letter weg
  if (kind === 1) return str.slice(0, i) + str[i + 1] + str[i] + str.slice(i + 2) // letters omgewisseld
  return str.toLowerCase().replace(/[^a-z0-9 ]/gi, '')
}

/** Voorbeeldantwoord van een team; `skill` bepaalt de kans op een goed antwoord. */
function sampleField(value, decoys, r, skill) {
  const x = r()
  if (x < skill * 0.55) return value
  if (x < skill) return typo(value, r)
  if (x < skill + 0.12) return ''
  return decoys[Math.floor(r() * decoys.length)]
}

const SKILL = [0.8, 0.7, 0.6, 0.5]

/** answers[song][team] = { artist, title } */
export function sampleAnswers(songs) {
  return songs.map((s, si) =>
    TEAMS.map((t) => {
      const r = rng(s.seed * 31 + t.id * 7 + 3)
      return {
        artist: sampleField(s.artist, DECOY_ARTISTS, r, SKILL[t.id]),
        title: sampleField(s.title, DECOY_TITLES, r, SKILL[t.id] - 0.1),
        submitted: true,
        at: 1.2 + r() * 3.5 + si * 0, // seconden tot bevestiging (simulatie)
      }
    }),
  )
}

// ───── Fuzzy vergelijking (suggestie voor de organisatie) ─────
export function normalize(s) {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function levenshtein(a, b) {
  const m = a.length
  const n = b.length
  if (!m) return n
  if (!n) return m
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[n]
}

/** Gelijkenis 0..1 tussen antwoord en juiste waarde. */
export function similarity(answer, correct) {
  const a = normalize(answer)
  const c = normalize(correct)
  if (!a) return 0
  if (a === c) return 1
  if (c.includes(a) && a.length >= Math.min(4, c.length)) return 0.85
  const d = levenshtein(a, c)
  return Math.max(0, 1 - d / Math.max(a.length, c.length))
}

export const suggest = (answer, correct) => similarity(answer, correct) >= 0.75

/** Is plaatsing op `slot` (0..timeline.length) juist? timeline = gesorteerde lijst songs. */
export function placementCorrect(timelineSongs, slot, song) {
  const before = timelineSongs[slot - 1]
  const after = timelineSongs[slot]
  return (!before || before.year <= song.year) && (!after || song.year <= after.year)
}

export function correctSlot(timelineSongs, song) {
  let i = 0
  while (i < timelineSongs.length && timelineSongs[i].year <= song.year) i++
  return i
}
