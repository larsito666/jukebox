# Jukebox – projectrichtlijnen

Interactieve multiplayer muziekquiz voor een besloten vriendenuitje.

- **Fase 1 – Audio Proof of Concept**: afgerond. Getest door de gebruiker met een gekocht M4A-bestand; alleen de albumhoes werkte niet (zie hieronder).
- **Fase 2 – Visueel prototype (demo)**: eerste versie in CSS (`#/v1`). Feedback gebruiker: "te simpel en te cartoonesk".
- **Fase 2b – Realistisch spelscherm (`#/`)**: three.js-jukebox met fysieke materialen. Gewenste richting: luxe Wurlitzer/Rock-Ola in een warme bar/Las Vegas-sfeer; minder illustratief, meer realisme, vooral een geloofwaardige vinylplaat. De jukebox moet tijdens het spel centraal en groot blijven.
- **Fase 2c – Filmische versie (`#/`)**: feedback op 2b: plaat groter in beeld, binnenkant koepel te donker, te veel lichtvlekken/gloed, te eentonig rood, invoervelden sluiten niet aan. Gewenst: dynamische camera (wachtkamer = hele jukebox, plaatkeuze = inzoomen op koepel, afspelen = plaat groot), een "WOW-moment" bij selecteren en afspelen.
- **Fase 2d – Definitief spelverloop (`#/`)**: beide spelfases, overgang, organisatiescherm, finale en demomenu op de 3D-jukebox.
- **Fase 3 – Voorbereidingsmodule (`#/voorbereiding` + `#/spel`)**: de echte quiz samenstellen (bestanden, gegevens, hoezen, fragmenten), lokaal opslaan, back-up, en lokaal spelen op de 3D-jukebox.
- **Fase 4 – Lokale multiplayer (wifi)**: werkend, maar gestopt (Windows Firewall/netwerkinstellingen te lastig).
- **Fase 5 – Online (huidig, `#/organisatie` + `#/team/CODE`)**: Supabase (database + realtime) en GitHub Pages. Computer = organisatie (leidend, speelt de muziek lokaal), telefoons = teams via internet.

## Harde uitgangspunten

- Alle projectbestanden staan uitsluitend in `C:\Users\LarsvanDiepen\Projects\Jukebox`. Ook hulpbestanden (bijv. `.claude/launch.json`) niet in de bovenliggende map `Projects`.
- Andere projecten (o.a. Football Score Machine) worden **nooit** gewijzigd of als basis gekopieerd.
- **Geen commits, pushes, GitHub-publicatie of deployment** zonder expliciete toestemming van de gebruiker.
- Muziekbestanden worden lokaal in de browser verwerkt en gespeeld. Enige uitzondering (besluit gebruiker, 4 dec 2026): de voorbereide quiz staat ook in een **privé** Supabase Storage-bucket van de organisator (zie "Quiz in de cloud"). Nooit naar GitHub, telefoons van teams of openbare links; geen externe muziekdiensten.
- Geen muziekbestanden in de broncode/repository (zie `.gitignore`). Uitzondering: het zelf gegenereerde testbestand in `test-fixtures/`.
- **Eigen GitHub-repository en eigen Supabase-project** voor Jukebox. Repository aanmaken, databasewijzigingen, commits, pushes en publicatie alleen na **afzonderlijke** toestemming van de gebruiker. Nooit de Supabase secret/service_role key gebruiken of vragen; alleen URL + publishable key.
- De voorbereiding werkt lokaal (IndexedDB). Online haalt het organisatiescherm na inloggen de quiz uit de privé-cloud (of zet hem erin); de JBQ-back-up blijft als reserve.
- **Geen echte quizgegevens in de broncode, tests, documentatie of build** (de repository is openbaar): titels/artiesten staan alleen in de lokale quiz en in `geheime-titels.local` (niet in Git, gebruikt door `npm run check:publiek`). Demo en tests gebruiken fictieve nummers.
- Muziekbestanden gaan nooit naar telefoons van teams of naar openbare plekken; alleen naar de privébucket van de organisator. `Songs/` (gekochte muziek), `*.jbq` en alle audioformaten staan in `.gitignore`; Vite `server.fs.deny` blokkeert ze ook. Vóór elke commit/publicatie: `npm run check:publiek` (en `-- --dist` na een build).
- Gekochte muziekbestanden komen **nooit** in de programmacode of de projectmap; ze staan alleen in de browseropslag en in back-ups die de gebruiker zelf maakt.
- **Vaste poort 5180** (`server.port` + `preview.port` met `strictPort` in `vite.config.js`). IndexedDB hoort bij de origin inclusief poort: de lokaal voorbereide quiz van de gebruiker staat op `http://localhost:5180`. Nooit een andere poort gebruiken of `--port` meegeven. (Online is een andere origin: daar wordt de quiz via de JBQ-back-up teruggezet.)
- De audiotest van fase 1 blijft bereikbaar via `#/audiotest`.
- Communicatie en UI-teksten in het Nederlands. Zo min mogelijk tekst in de spelinterface.

## Definitieve spelregels (vastgesteld door de gebruiker)

Code: `src/game/rules.js` (zuivere functies + reducer), getest in `src/game/rules.test.js`.

**Uitgangspunten**
- Vier vooraf samengestelde teams van twee personen, één telefoon per team. Twee organisatoren spelen niet mee.
- Muziek speelt centraal. Eén quiz van standaard 10 nummers, uitbreidbaar naar 15.
- Twee spelfases met dezelfde nummers, in dezelfde speelvolgorde. Geen jokers, bonusvragen of extra rondes.

**Verloop**: wachtkamer → opening → fase 1 (alle nummers) → overgang → fase 2 (alle nummers) → finale.

**Fase 1 – Introquiz** (alle nummers volledig achter elkaar)
- Per nummer: de jukebox selecteert een plaat (mechanische animatie), speelt het vooraf ingestelde korte quizfragment, teams vullen artiest en titel in en bevestigen. Beide velden mogen leeg blijven ("weet ik niet"). Na bevestigen ligt het antwoord vast en wacht het team op de anderen.
- De organisatie bepaalt wanneer het volgende nummer begint (en kan de antwoorden sluiten).
- Alleen het vooraf ingestelde **quizfragment** speelt (vrije start/eind, ook heel kort).
- In deze hele fase worden **geen** juiste antwoorden, albumhoezen, jaartallen, punten of tussenstanden aan teams getoond (punten volgen pas per nummer in fase 2).
- De organisatie beoordeelt ondertussen. **Alleen het oordeel van de organisatie telt.** Automatische herkenning (exact/kleine schrijffout, gelijkenis ≥ 75%) is uitsluitend een suggestie; een niet-beoordeeld antwoord levert nooit stilzwijgend punten op (`verdictOf` → `pending`).
- **Fase 2 kan pas beginnen als alle antwoorden beoordeeld zijn** (`allJudged`, ook afgedwongen in de reducer). Het organisatiescherm toont per nummer wat nog open staat.

**Overgang**: na de jukebox-animatie "Klaar voor fase 2"; **geen tussenstand na fase 1** (besluit gebruiker, 4 dec 2026: punten worden pas per nummer in fase 2 uitgedeeld). De organisatie start fase 2 (pas als alles beoordeeld is).

**Fase 2 – per nummer A t/m E**, de organisatie bepaalt wanneer het volgende nummer begint:
- **A. Onthulling**: de jukebox selecteert de plaat; artiest en titel verschijnen op het middenlabel (albumhoes in het paneel, indien beschikbaar); het vooraf ingestelde **onthullingsfragment** (meestal het refrein) start; feestelijke, kleurrijke verlichting.
- **B. Persoonlijke resultaten**: ieder team ziet zijn eigen antwoorden uit fase 1 met goed, half goed of fout. Artiest 1 punt, titel 1 punt; half goed = ½ punt (bijv. één van twee artiesten).
- **C. Tijdlijn**: terwijl de muziek doorspeelt, plaatst ieder team de nieuwe plaat. Die staat eerst los boven de tijdlijn; eerdere platen tonen artiest, titel en jaartal; het jaartal van de nieuwe plaat blijft verborgen. Aanpassen kan tot bevestigen; daarna vergrendeld. Keuzes van andere teams blijven verborgen.
- **D. Jaartal**: zodra alle teams bevestigd hebben (of de organisatie de tijdlijn sluit: niet geplaatst = 0 punten) wordt het jaartal onthuld. Juist 1 punt, fout 0, met positieve/negatieve animatie. Daarna staat de plaat automatisch op de juiste plek, zodat alle teams het volgende nummer met dezelfde correcte tijdlijn beginnen. Het eerste nummer wordt automatisch geplaatst en levert iedereen 1 punt op. Bij gelijke jaartallen is elke gelijkwaardige chronologische positie goed (een juiste eigen keuze blijft staan).
- **E. Tussenstand**: alleen na elke 5 nummers (`standingsAfter`: na 5 en 10, niet na het laatste); na het laatste nummer volgt de eindstand in de finale. Kop alleen "Tussenstand" (zonder maximum). De "+" is het totaal aan punten (artiest, titel, tijdlijn) sinds de vorige stand (`gainSince`). Bij de persoonlijke resultaten (B) staat +1 / +½ / 0 per veld. De muziek speelt door tijdens onthulling, tijdlijn en tussenstand zolang het fragment duurt; schermwissels onderbreken de muziek niet.

**Punten**: artiest 1, titel 1, tijdlijn 1 (artiest/titel ook ½ bij "half goed", oordeel `HALF` in `rules.js`, getoond als "2½" via `fmtPoints`) → maximaal 3 per nummer (30 bij 10, 45 bij 15). Geen oplopende of bonuspunten. Punten tellen pas mee zodra ze onthuld zijn: artiest/titel per nummer bij de persoonlijke resultaten (B) in fase 2, het tijdlijnpunt bij de jaartalonthulling (`revealedParts`).

**Finale**: einduitslag en winnaarsanimatie. Gelijke stand = **gedeelde eerste plaats** (en verder gedeelde plaatsen: 1, 1, 3, 4).

**Fragmenten**: per nummer een quizfragment (fase 1) en een onthullingsfragment (fase 2), elk met vrije start- en eindtijd (minimaal 0,1 s, opgeslagen op 0,01 s). In- en uitfaden: `FADES` in `src/prep/quiz.js` (quiz kort, onthulling zachter). De demonummers gebruiken vaste lengtes (`FRAGMENT` in `GameApp.jsx`).

**Jaartal** = jaar van de eerste officiële release van het nummer (niet de single of een latere remaster); handmatig aan te passen.

## Voorbereidingsmodule (fase 3) – `src/prep/`

- `#/voorbereiding` (`PrepApp.jsx` + `prep.css`): bedoeld voor een computer.
  - **Muzieklijst**: begint leeg (geen quizgegevens in de broncode); de echte lijst komt uit de eigen bestanden of een back-up. Nummers toevoegen (max. 15), verwijderen (bestand gaat naar 'losse bestanden'), verslepen of ▲▼.
  - **Status per nummer**: muziekbestand ontbreekt / fragmenten nog niet ingesteld / gegevens onvolledig / volledig voorbereid (`songStatus`).
  - **Importeren**: meerdere M4A/MP3/WAV tegelijk (knop of slepen op het venster). Metadata via `readMetadata`, duur via het audio-element (zonder decoderen). `autoMatch` koppelt op titel/artiest uit tags en bestandsnaam (toevoegingen als "(feat. …)" of "- Remastered" worden genegeerd). Niet gekoppeld → 'losse bestanden' met keuzelijst "Koppel aan…" of "Nieuw nummer". Nummers waarvan het bestand uit de opslag verdwenen is, doen opnieuw mee bij het koppelen.
  - **Gegevens en hoes**: titel, artiest, jaartal bewerkbaar; tags uit het bestand ter referentie. Hoes uit het bestand of handmatig een afbeelding.
  - **Fragment-editor** (`FragmentEditor.jsx`): echte waveform (min/max-pieken 200/s, ingezoomd per sample), overzichtsbalk, sleepbare begin-/eindmarkeringen, fragment verschuiven, nieuw fragment door te slepen, zoomen (knoppen, scrollwiel, "zoom op fragment"), numerieke invoer (m:ss.cc, ±0,1 s, pijltjestoetsen), afspelen vanaf de cursor, fragment afspelen (met de fades uit het spel), stop, "Start hier"/"Eind hier" op de exacte afspeelpositie van de engine. Sneltoetsen: spatie, F, I, O, Z, Esc. Afspelen via de `AudioEngine` uit fase 1 (stopt op ±10 ms).
- **Opslag** (`db.js`, IndexedDB `jukebox`): stores `quiz` (instellingen, automatisch opgeslagen), `files` (originele bestanden als Blob, niet gedecodeerd) en `covers`. `navigator.storage.persist()` wordt aangevraagd; gebruik/quotum zichtbaar. Ongebruikte bestanden worden opgeruimd na verwijderen/vervangen. Verbindingen sluiten bij `versionchange` (ander tabblad).
- **Geheugen**: alleen het geopende nummer (editor) of het huidige nummer (spel) is gedecodeerd.
- **Back-up** (`encodeBackup`/`decodeBackup`): één `.jbq`-bestand = 'JBXQ' + headerlengte + JSON (quiz + index) + alle muziekbestanden en hoezen. Terugzetten vervangt de quiz in de browser.
- **Spelen** (`#/spel`): `GameApp source="quiz"` laadt de quiz (`toGameSongs`), toont ontbrekende bestanden/onvolledige nummers en start pas als alles klaar is. Muziek via `audio.playClip` (decoderen tijdens de plaatwissel met `audio.loadClip`); `playMusic` speelt per nummer en fase één keer, zodat paneelwissels de muziek nooit herstarten.
- **Les**: een gekocht testbestand bevatte helemaal geen ingebedde hoes (geen `covr`-atom); de Muziek-app bewaart artwork los. Daarom kan de hoes handmatig worden toegevoegd.

## Online multiplayer (fase 5) – Supabase + GitHub Pages

- **Rollen**: `GameApp mode="host"` (organisatie, computer) houdt de enige echte spelstatus bij met de reducer uit `rules.js` en speelt de muziek lokaal. `mode="team"` (telefoon) houdt **geen** eigen status bij: toont de gefilterde kopie van het eigen team plus alleen de eigen, nog niet verwerkte invoer. Geen tweede versie van de spelregels. Op de telefoon staat audio uit.
- **Routes**: hoofdadres (leeg of `#/`) = `#/organisatie` (voorbereide quiz, inlogscherm als je niet ingelogd bent), `#/demo` (demo met gesimuleerde teams; nergens gelinkt in de spelomgeving), `#/organisatie/demo` (demonummers), `#/team/CODE` (telefoon), `#/team` (code intikken). De uitnodigingslink (QR, WhatsApp, kopiëren) is `?team=CODE` zonder #, omdat WhatsApp het deel na een # kan weglaten; `main.jsx` zet dat om naar `#/team/CODE`.
- **Teams**: 1–4 (`g.teams`, `teamsOf(g)`). De organisatie kiest alleen het aantal; elk team kiest zelf zijn naam op de telefoon in de wachtkamer (actie `name`, gecontroleerd met `cleanTeamName`: max. 24 tekens, niet leeg, niet dubbel; daarna vast). Tot dan "Team 1" enz. De organisatie zet de namen ook in `sessions.teams` (teamkeuze). Aantal wijzigen in de wachtkamer houdt gekozen namen; `g.live` = echte teams; `g.online` = geclaimd én nu verbonden (presence). `doneTeams`/`allDone` volgen uit ingediende antwoorden en vergrendelde plaatsingen.
- **Geheimhouding**: `teamView` (`src/game/views.js`) bepaalt per team wat het mag zien (artiest/titel vanaf onthullingsstap `reveal`, jaartal vanaf `result`, antwoorden van anderen zonder inhoud, oordelen/plaatsingen van anderen pas na onthulling, nooit `sample`/bestanden/fragmenten). Alleen díe kopie gaat naar de database: toekomstige gegevens staan nergens in Supabase en zijn dus ook niet via databaseverzoeken te achterhalen. Hoezen pas na onthulling naar `covers`.
- **Database** (`supabase/migrations/20261203120000_jukebox_online.sql`, getest op echte Postgres met PGlite in `supabase/migration.test.js`):
  - `organizers` (wie sessies mag maken; organisator logt in met e-mail + wachtwoord), `sessions` (code, teamnamen, eigenaar; code/eigenaar niet te wijzigen), `members` (teamclaim: PK (sessie, team) = exclusief, uniek (sessie, toestel); alleen via RPC `claim_team`/`leave_team`), `team_views` (per team, alleen leesbaar voor dat team, alleen de organisatie schrijft; `updated_at` = servertijd), `covers`, `actions` (alleen namens eigen team; uniek (sessie, toestel, epoch, seq); type alleen draft/submit/place/name (name: migratie `20261204150000_teamnaam.sql`); max 2 kB; rem 120 per 10 s; dicht bij gesloten sessie).
  - Teams = Supabase **anonymous sign-in** (rol `authenticated`, `is_anonymous`). Rol `anon` (niet ingelogd) mag niets. Alle rechten expliciet (Supabase-standaardrechten ingetrokken) + RLS. RPC's: `join_info`, `claim_team`, `leave_team`, `server_now`, `is_organizer`.
  - Server-side validatie in twee lagen: de database bewaakt wie wat mag (team, type, grootte, tempo, dubbel); de organisatie (gezaghebbend) controleert elke actie met `teamAction` (juiste moment, huidig nummer, niet al ingeleverd/vergrendeld). Punten worden alleen door de organisatie berekend.
- **Code**: `src/net/transport.js` (Supabase-client per rol met eigen opslagsleutel, gedeelde klok `serverNow`, `onWake`), `src/net/session.js` (`useOrganizerAuth`, `createSession`, `useHostSession`, `useTeamSession`). Instellen via `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` (`.env.local`, zie `.env.example`; op GitHub als repository-variabelen).
- **Herstel**: acties staan in de database; de organisatie haalt na (her)verbinden alle gemiste acties op (en elke 10 s een vangnet) en verwerkt ze per toestel op volgorde, elk precies één keer. Acties die vooruitlopen op de organisatie (na hervatten vanaf een iets oudere opslag zag de telefoon al de volgende stap) worden vastgehouden tot het spel die stap bereikt (`actionLater` in `views.js`) en pas dan bevestigd; niets gaat verloren. Spelstatus + verwerkte acties staan in `localStorage` (`jukebox-host`, incl. `net`): na vernieuwen "Sessie … hervatten". Telefoon: login blijft bewaard → zelfde team; acties worden één voor één verstuurd en na verbindingsverlies opnieuw (dubbel = genegeerd). Twee organisatieschermen: het nieuwste neemt over.
- **Gedeelde tijd**: elke teamweergave bevat `stepAt` (servertijd waarop de stap begon); de telefoon berekent `stepLag` en toont bij een te late stap (> 2,5 s, bijv. na herverbinden) direct de eindstand in plaats van de animatie.
- **Organisatie op een telefoon** (iPhone + Bluetooth-speaker, geen laptop): bij een smal scherm (≤ 760 px, `useNarrow`) tekent de 3D-scène niet (`JukeboxScene.setRendering(false)`; de GSAP-mechaniek loopt door, dus het spelverloop wacht nergens op) en is alleen het compacte organisatiescherm zichtbaar (`compact-org`). Scherm blijft aan via de Wake Lock API (organisatie na "Start de show", teams zodra ze een team gekozen hebben; bij elke tik opnieuw geprobeerd); na een iOS-onderbreking hervat de eerstvolgende tik het geluid. Teams houden de volledige 3D-ervaring.
- **Quiz in de cloud** (`src/prep/cloud.js`, migratie `20261204120000_quiz_opslag.sql`, getest in `supabase/storage.test.js` + `src/prep/cloud.test.js`): privébucket `jukebox-quiz` (50 MB per bestand). Per organisator een map `<user-id>/` met `quiz.json` (naam, nummers met gegevens, volgorde, fragmenten, hoes-/bestands-id's + hash), `files/<fileId>` en `covers/<id>`. RLS op `storage.objects`: alleen `is_organizer()` in de eigen map; teams (anoniem) en `anon` zien niets. `useCloudQuiz` (in `HostVeil`, na inloggen) beslist met `syncPlan` op basis van inhoudshash (`quizHash`) en de laatst gesynchroniseerde hash (store `quiz`, sleutel `cloud`): nieuw/leeg toestel → downloaden; volledige quiz en nog niets in de cloud → uploaden; alleen hier gewijzigd → uploaden; alleen elders gewijzigd → downloaden; onvolledig → nooit uploaden ("protect"); beide gewijzigd → organisator kiest. Upload: alleen ontbrekende bestanden, dan pas `quiz.json` (cacheControl 0), dan opruimen. Download: eerst alle bestanden in IndexedDB, dan pas de quiz vervangen (losse bestanden blijven). Starten kan pas als de synchronisatie klaar is; tijdens het spel speelt alles uit IndexedDB. Gratis abonnement: 1 GB opslag, 50 MB per bestand, 5 GB verkeer per maand; een project pauzeert na een week zonder gebruik.
- **Speelklaar**: het organisatiescherm toont "10/10 nummers gereed" (groen) of in oranje wat er ontbreekt (`songStatus`). De quiz staat (als cache) in IndexedDB van de origin van GitHub Pages; publicaties wissen die niet. Komt na inloggen automatisch uit de cloud; permanente opslag wordt aangevraagd. Let op: een iPhone-beginschermsnelkoppeling heeft eigen opslag, los van Safari.
- **Navigatie**: "Speel deze quiz" gaat naar `#/organisatie` (online, echte teams); het oude adres `#/spel` stuurt daar ook naartoe. Vanuit het organisatiescherm: "Naar de voorbereiding". Geen zichtbare links naar de demo.
- **Opstartbewaking** (`index.html` + `Guard` in `main.jsx`): bij een fout of leeg scherm een concrete melding i.p.v. een blanco pagina (iPhone).
- **Publicatie**: `.github/workflows/pages.yml` (test, `check:publiek`, build, controle build, deploy naar Pages). `base: './'` en hash-routing → werkt in de submap `/jukebox/`. Getest met een nabootsing van Pages (dist onder `/jukebox/`): geen ontbrekende bestanden, lettertypen en 3D-scène laden.

## Techniek

- React 19 + Vite 8, plain JavaScript (geen TypeScript).
- `motion` (Framer Motion) voor animaties en de herschikbare tijdlijn (`Reorder`).
- Lettertypen lokaal via `@fontsource` (Monoton, Pacifico, Bebas Neue, Special Elite): werkt ook offline op locatie.
- `music-metadata` (`parseBlob`) voor tags en albumhoes; eigen terugvaloptie voor M4A-hoezen (zie hieronder).
- Web Audio API voor alle geluid. Mechanische effecten en testmelodieën worden **gesynthetiseerd** (origineel, geen samples).
- Vitest voor unit-tests van pure functies (`npm test`).

### Realistisch spelscherm (fase 2b/2c) – `src/v2/`

- `scene/JukeboxScene.js` – three.js-scène (r187), rechtstreeks gerenderd (geen nabewerking):
  - **Materialen**: `MeshPhysicalMaterial`; notenhout met lak (clearcoat), chroom, geborsteld metaal (anisotropie), glas, ivoren toetsen.
  - **Reflecties**: eigen warme reflectie-omgeving (PMREM) met amber/warm wit en een groene muur.
  - **Vinyl**: echte 7-inch (straal 0,1) met groot 45-toerengat. Het oppervlak is een omwentelingslichaam met **polaire uv** (u = hoek, v = straal): verhoogd labelplateau, dunner groefgebied, opstaande rand. Texturen zijn smal en hoog (64×2048): kleur, ruwheid en een normaalkaart met fijne ringen. De glans loopt via `anisotropy` langs de groef. Licht kromgetrokken (`disc.rotation.z`), zodat de plaat subtiel zwabbert.
  - **Label**: papier met vezels; artiest in een boog boven het gat, titel in een boog eronder (leesbaar bij de onthulling).
  - **Platenspeler**: gekanteld (0,5 rad), plateau met stroboscooprand, rubber mat, chromen 45-naaf met veerballetjes. Toonarm met lagerhuis, gimbal, contragewicht met kartelringen, headshell met offsethoek, element en vingerlift, armsteun en liftbediening. `armYawFor(r)` berekent de armhoek voor een naaldpositie; de naald kruipt tijdens het spelen naar binnen.
  - **Wisselaar**: XY-portaal (brug op zijgeleiders, slede met draadspil, telescooparm, klauw met rubberen vingers). De plaat hangt aan de klauw (`holder.attach`) en kantelt rond het grijppunt.
  - **Licht**: hoofdlicht, vullicht, muurlicht achter de kast, binnenverlichting koepel (`RectAreaLight` + spotje voor de groefglans), roosterlicht. Neon = gloeiende kern + glazen buis + donkere goot + chromen klemmen + zachte halo (shader). Geen bloom.
  - **Camera**: `applyFraming(naam)` met kaders `full`, `close`, `dome`, `present`, `deck` en `label`. Positie, kijkpunt en brandpuntsafstand worden getweend, met een lichte boog. `loadRecord(i, { cinematic: true })` regisseert de camera mee: koepel → plaat in de klauw → laag over de draaitafel.
  - **Onthulling**: `presentLabel()` (naald omhoog, plaat remt af tot het label rechtop staat, camera boven het label, nieuw label) en `resumePlay()` (weer op toeren, naald midden in de plaat voor het refrein).
  - **Prestaties**: pixelratio maximaal 1,75 en automatisch lager als de eerste ±90 frames trager zijn dan ~40 fps.
- `scene/textures.js` – alle texturen procedureel (canvas): vinyl, label, hout, stof, geborsteld metaal, titelkaartjes, toetsen, display, gouden stralen in de koepel, lichtzuilen, barmuur (lambrisering, groen damast, wandlampen), parket.
  - **Stroom en feest**: `setPower(p)` (0 = uit, 0,3 = stand-by in de wachtkamer), `bootUp()` (flikkerend opstarten bij de opening), `setParty(on)` (neon door alle kleuren, snellere lichtzuilen, twee gekleurde spots over de muur), `setOrbit(a)` (camera draait langzaam om de jukebox). `loadRecord(i, { play: false })` legt de plaat neer zonder af te spelen (fase 2: eerst het label tonen).
- `GameApp.jsx` – volledig spelverloop: reducer uit `src/game/rules.js`, een **regie-effect** per spelmoment (camera, mechaniek, licht, muziek) en een **simulatie-effect** (andere teams, automatische tussenstappen, optioneel de organisatie). Muziek: één fragment per nummer en fase (`playMusic` met sleutel), zodat schermwissels het niet herstarten.
- `panels.jsx` – teamscherm: wachtkamer, antwoordpaneel, wachten, overgang, persoonlijke resultaten, tijdlijn (de nieuwe plaat staat los boven de lijst en is met de vinger te verslepen – alleen die; bestaande platen schuiven vloeiend opzij, automatisch scrollen bij de randen, onbeperkt verplaatsen tot "Bevestig plaats"; ▲▼ als alternatief; rijen op gemeten posities via translateY, lange namen max. twee regels; let op: demo.css geeft .tl-row een vaste hoogte, daarom .game .tl-row { height: auto }), tussenstand, finale. `OrganizerView.jsx` – regie en beoordeling (✓/½/✕, gestippeld = suggestie, "Suggesties overnemen"). `DemoMenu.jsx` – weergave team/organisatie, eigen team, fase, nummer, volgende stap, simuleer goed/fout, gelijkspel, 10/15 nummers, organisatie automatisch, geluid, eigen bestand.
- `concept.css` + `game.css` – zwart gelakte bedieningspanelen met chromen lijst; invoervelden als titelkaartjes (crème, rode lijnen, typemachineletter). Let op: `src/demo/demo.css` (v1) wordt altijd meegeladen; klassen van het nieuwe organisatiescherm hebben daarom het voorvoegsel `go-`.
- **Lessen**:
  - Lampen zonder schaduw schijnen door de kast heen; randlichten achter de jukebox kleurden de platen brons.
  - `UnrealBloomPass` op HDR gaf grote vlekken en waas op chroom (spiegelende hooglichten). Daarom geen bloom; de gloed zit als halo in de scène.
  - Lettertypen moeten geladen zijn (`document.fonts.load`) vóór de canvas-texturen worden getekend.
  - Vinyl oogt grijs bij een te hoge groefruwheid. Zwart en glanzend met ruwheid ±0,2, lage `specularIntensity` en anisotropie.

### Bestandsindeling

- `src/main.jsx` – hash-routing: hoofdadres = organisatie, `#/demo` demo op de 3D-jukebox, `#/spel` voorbereide quiz spelen, `#/voorbereiding` voorbereidingsmodule, `#/organisatie(/demo)` en `#/team/CODE` online multiplayer, `#/v1` eerste demo, `#/audiotest` audiotest.
- `src/game/` – `rules.js` (definitieve spelregels, puntentelling, tijdlijn, rangorde, simulatie) + `rules.test.js`.
- `src/prep/` – voorbereidingsmodule: `PrepApp.jsx`, `FragmentEditor.jsx`, `db.js` (IndexedDB), `quiz.js` (model, status, koppelen, tijden, back-up) + `quiz.test.js`, `prep.css`.
- `src/AudioTest.jsx`, `src/audiotest.css` – testscherm fase 1 (stijlen afgeschermd onder `.audiotest`).
- `src/audio/` – `dsp.js` (pure DSP + tests), `engine.js` (`AudioEngine`, optionele `output`-node), `metadata.js` (tags, hoes + tests).
- `src/demo/` – spel-demo:
  - `Jukebox.jsx` + `jukebox.css` – de jukebox in HTML/CSS met CSS-3D-mechaniek (rek, grijper, draaitafel, toonarm). Basismaat 360×620, geschaald via `transform`. Standen: `rack → select → lift → place → needle → play → stop`. Stroom: `off | standby | booting | on | party`.
  - `hooks.js` – `useRecordSequence` (timing + geluid van de plaatwissel), viewport/schaal.
  - `state.js` – reducer, fasen/stappen, puntentelling, tijdlijnlogica.
  - `data.js` – fictieve teams, nummers, voorbeeldantwoorden, fuzzy-matching.
  - `audio.js` – effecten, testmelodieën, lokaal bestand via `AudioEngine`, audioniveau voor lichtpuls.
  - `DemoApp.jsx` (regie/timers), `screens.jsx`, `Timeline.jsx`, `Organizer.jsx`, `Finale.jsx`, `DemoMenu.jsx`, `demo.css`.

### Spelverloop in de demo (`#/`)

- Fasen/stappen (`STEPS` in `rules.js`): `lobby.idle → opening (dark, boot, banner) → intro (select, answer, done) × N → transition (build, ready) → reveal (select, reveal, verdict, place, result, standings) × N → finale.show`.
- Eén browser speelt één team en ziet via het demomenu ook het organisatiescherm; de andere drie teams worden gesimuleerd (tijden gerekend vanaf het begin van elke stap). Wachtmomenten van de organisatie: knop "Organisatie …" rechtsboven of "Organisatie automatisch".
- De oude CSS-demo (`#/v1`, `src/demo/`) blijft bestaan als referentie; `data.js` en `audio.js` worden gedeeld.

### Audiokeuzes (fase 1)

| Methode | Hoe | Snelheid | Toonhoogte | Omkeren |
|---|---|---|---|---|
| `tape` | `AudioBufferSourceNode.playbackRate` / `detune` | ja, toonhoogte verschuift mee | alleen samen met snelheid | ja |
| `wsola` | eigen WSOLA time-stretch | ja, met behoud van toonhoogte | ja, onafhankelijk | ja |
| `media` | `<audio>`-element, `preservesPitch` | ja (native) | nee | nee |

- Automatisch stoppen via `start(when, offset, duration)`; fades via `GainNode`.
- iOS: `AudioContext` pas na een tik; `navigator.audioSession.type = 'playback'` waar beschikbaar.

### Albumhoes M4A

`music-metadata` neemt een `covr`-afbeelding alleen mee bij datatype 13 (JPEG) of 14 (PNG) en slaat andere typen stil over. Sommige iTunes-bestanden gebruiken datatype 0. `metadata.js` zoekt daarom zelf het `covr`/`data`-atom op en herkent het beeldformaat aan de eerste bytes. Getest met een echt gekocht bestand: dat bevat geen `covr`-atom (tags wel), dus de hoes moet daar handmatig worden toegevoegd.

## Werkwijze

- `npm run dev` – http://localhost:5180 (demo op `#/`, audiotest op `#/audiotest`).
- `npm run check:publiek` – vóór commit/publicatie: geen muziek, back-ups, sleutels of echte titels in Git; `npm run check:publiek -- --dist` na `npm run build`.
- Online testen gaat via GitHub Pages (telefoon via internet). Lokaal (`npm run dev`) werkt de online multiplayer ook als `.env.local` is ingevuld, maar de QR-link wijst dan naar localhost.
- `npm test` – unit-tests. `npm run build` – productiebuild in `dist/` (niet publiceren zonder toestemming).
- In ontwikkelmodus: `window.__game`, `window.__dispatch`, `window.__advance`, `window.__audio` en `window.__jb` en `window.__net` (spel), `window.__prep`, `window.__prepUpdate` en `window.__prepEngine` (voorbereiding), `window.__jukeboxEngine` (audiotest), `window.__demoState` (v1) voor automatische browsertests.
