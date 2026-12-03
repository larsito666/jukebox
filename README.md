# Jukebox

Interactieve muziekquiz voor een vriendenuitje.

```powershell
cd C:\Users\LarsvanDiepen\Projects\Jukebox
npm install
npm run dev
```

> **Vaste poort 5180.** De voorbereide quiz (muziekbestanden, hoezen, fragmenten) staat in de browseropslag van precies `http://localhost:5180`. Een ander poortnummer of het 192.168…-adres geeft een lege opslag. Vite wijkt daarom nooit uit naar een andere poort: is 5180 bezet, dan stopt de server met een foutmelding. Sluit dan eerst de oude server.

- **http://localhost:5180/#/voorbereiding** – Voorbereiding: de echte quiz samenstellen (op een computer)
- **http://localhost:5180/#/spel** – De voorbereide quiz spelen op de 3D-jukebox (alleen deze computer)
- **#/organisatie** – Online multiplayer met echte telefoons (zie *Online spelen* hieronder)
- **#/organisatie/demo** – Online multiplayer met de demonummers
- **http://localhost:5180/#/** – Demo van het volledige spel met fictieve nummers (telefoon in staande stand)
- **http://localhost:5180/#/v1** – Fase 2: eerste visuele demo (volledig spelverloop, CSS)
- **http://localhost:5180/#/audiotest** – Fase 1: technische audiotest

## Voorbereiding (`#/voorbereiding`)

Hier stel je de echte quiz samen. Alles blijft in deze browser (IndexedDB); er wordt niets geüpload.

1. **Muzieklijst** – een nieuwe quiz begint leeg (de echte lijst staat bewust nergens in de broncode). Voeg nummers toe of importeer bestanden; pas titel, artiest en jaartal aan (jaartal = eerste officiële release). Nummers toevoegen (max. 15), verwijderen of verslepen.
2. **Bestanden importeren** – kies meerdere M4A/MP3/WAV-bestanden tegelijk of sleep ze op het venster. Ze worden automatisch gekoppeld op titel en artiest (uit de tags en de bestandsnaam). Wat niet lukt, staat onder *Losse bestanden*: kies daar bij welk nummer het hoort. Met *Ander bestand…* vervang je een bestand.
3. **Albumhoes** – wordt uit het bestand gelezen als die erin zit; anders *Afbeelding…*. (Gekochte nummers uit de Muziek-app hebben de hoes vaak niet in het bestand.)
4. **Fragmenten** – per nummer twee:
   - **Quizfragment** (fase 1): wat de teams moeten herkennen. Mag heel kort zijn.
   - **Onthullingsfragment** (fase 2): meestal het refrein; speelt door tijdens onthulling, tijdlijn en tussenstand.

   In de editor: sleep over de golfvorm voor een nieuw fragment, versleep de markeringen of het hele fragment, of typ de tijden (m:ss.cc, knoppen ±0,1 s). *Afspelen* speelt vanaf de cursor (klik in de golfvorm), *Fragment* speelt alleen de selectie (met de fades uit het spel), *Start hier* / *Eind hier* nemen tijdens het afspelen het huidige punt over. Zoomen met − / +, het scrollwiel of *Fragment*.
   Sneltoetsen: spatie afspelen/pauze · F fragment · I start · O eind · Z zoom op fragment · Esc stop.
5. **Status** – elk nummer toont *Muziekbestand ontbreekt*, *Fragmenten nog niet ingesteld*, *Gegevens onvolledig* of *Volledig voorbereid*.

Alles wordt **automatisch opgeslagen** en is er na het sluiten van de browser of een herstart nog. Maak toch een **back-up** (*Back-up exporteren*): één `.jbq`-bestand met instellingen, muziekbestanden en hoezen. Met *Back-up terugzetten* (of slepen) zet je die terug, bijvoorbeeld op een andere computer. Zet de back-up niet op GitHub of een andere openbare plek: er zitten gekochte muziekbestanden in.

Als bestanden uit de browseropslag verdwenen zijn (bijv. na het wissen van websitegegevens), verschijnt een waarschuwing; importeer ze opnieuw of zet een back-up terug.

## De quiz spelen (`#/spel`)

Via *▶ Speel deze quiz*. De jukebox controleert eerst of alles klaar is. Fase 1 speelt alleen de quizfragmenten, zonder iets te onthullen. Vóór fase 2 moet de organisatie alle antwoorden hebben beoordeeld (DEMO → Weergave → Organisatie): suggesties zijn alleen een hulpmiddel en tellen pas als je ✓ (goed), ½ (half goed, bijv. één van twee artiesten) of ✕ (fout) kiest. Fase 2 speelt per nummer het onthullingsfragment, dat ononderbroken doorspeelt tijdens resultaten, tijdlijn en tussenstand.

Hier worden de andere teams gesimuleerd. Met echte telefoons: zie *Multiplayer* hieronder.

## Online spelen (`#/organisatie`)

De computer is de organisatie: hij speelt de muziek (lokaal, uit de browseropslag) en houdt de stand bij. Elke telefoon is één team en toont de jukebox en de spelschermen, zonder muziek. Muziekbestanden, toekomstige antwoorden en jaartallen gaan nooit naar Supabase of de telefoons; alleen wat al onthuld is.

1. Open op de computer het online adres + `#/organisatie` en log in als organisator.
2. De eerste keer op dit adres: open `#/voorbereiding` en zet je **JBQ-back-up** terug (*Back-up terugzetten*). De muziek komt dan alleen in deze browser; er wordt niets geüpload.
3. Kies het aantal teams (1–4), typ de namen, **Sessie aanmaken**. Er verschijnen een QR-code en een link.
4. Scan de QR-code met de telefoon (elk internet, geen wifi- of firewallinstellingen) en kies een team. Elk team kan maar op één toestel gekozen worden.
5. **Naar de wachtkamer** → **Start de show**. Beoordeel alle antwoorden vóór **Start fase 2**.
6. Verbinding kwijt of pagina vernieuwd? De telefoon komt vanzelf terug bij hetzelfde team; de computer biedt **Sessie … hervatten** aan. Antwoorden en punten blijven bewaard.

### Eenmalig online zetten

1. **GitHub**: openbare repository `jukebox`; *Settings → Pages → Source: GitHub Actions*; *Settings → Secrets and variables → Actions → Variables*: `VITE_SUPABASE_URL` en `VITE_SUPABASE_PUBLISHABLE_KEY`.
2. **Supabase**: nieuw project; *Authentication → Sign In / Providers*: **Anonymous sign-ins** aan, **Email** aan; *Authentication → Users → Add user* (eigen e-mail + wachtwoord, *Auto Confirm*); SQL Editor: `supabase/migrations/20261203120000_jukebox_online.sql` uitvoeren, daarna:
   ```sql
   insert into public.organizers (user_id) select id from auth.users where email = 'jouw@e-mail';
   ```
3. Vóór elke commit: `npm run check:publiek` (geen muziek, back-ups, sleutels of echte titels).

## Demo (`#/`)

Druk op **Start de show**. Optioneel kies je eerst je eigen muziekbestand; dat speelt bij nummer 1 en de hoes verschijnt bij de onthulling. Jij speelt één team (standaard Vinyl Vandalen); de andere drie teams worden gesimuleerd.

1. **Wachtkamer** – de jukebox staat in stand-by; de teams komen binnen.
2. **Opening** – de verlichting flikkert aan; banner "Fase 1 · Introquiz".
3. **Fase 1 – Introquiz** – per nummer kiest de jukebox een plaat, het fragment speelt, je vult artiest en titel in (leeg mag) en bevestigt. Er worden geen antwoorden, jaartallen of punten getoond. Na alle nummers volgt pas fase 2.
4. **Overgang** – licht bijna uit, alle titelkaartjes lichten op, "niemand weet nog hoeveel punten hij heeft".
5. **Fase 2 – per nummer**: plaat kiezen → onthulling op het label + refrein + feestverlichting → jouw antwoorden goed/fout → tijdlijn (de plaat staat los erboven; tik op een plek of gebruik ▲▼, bevestig) → jaartal, +1 of 0, de plaat schuift naar de juiste plek → tussenstand. De muziek speelt door.
6. **Finale** – einduitslag en winnaar; bij gelijke stand een gedeelde eerste plaats.

Waar het spel op de organisatie wacht, verschijnt rechtsboven de knop **Organisatie …** (of zet "Organisatie automatisch" aan).

Het **DEMO**-menu:

| Onderdeel | Wat het doet |
|---|---|
| Weergave | Team of **organisatie** (regie, live antwoorden, ✓/½/✕-beoordeling; gestippeld = suggestie) |
| Jij bent | Kies welk team je bent |
| Fase | Wachtkamer, opening, fase 1, overgang, fase 2, tussenstand, finale (eerdere stappen worden met voorbeeldantwoorden ingevuld) |
| Nummer | Vorig/volgend nummer, of de volgende stap van de organisatie |
| Simuleer | Goed/fout: antwoord (fase 1), oordeel van de organisatie (onthulling) of tijdlijnplaatsing. **Gelijkspel**: finale met gedeelde eerste plaats |
| Quiz | 10 of 15 nummers (herstart) |
| Opties | Animatie opnieuw, organisatie automatisch, geluid |
| Muziek | Eigen bestand voor nummer 1 |

De spelregels staan in [CLAUDE.md](CLAUDE.md) en in `src/game/rules.js` (met tests).

### De jukebox

Een 3D-jukebox in een stijlvolle muziekbar: notenhouten kast met lakglans, chroom, geborsteld metaal, echte neonbuizen en een verlichte koepel. Een portaalgrijper pakt een 7-inch single uit het rek, toont hem en legt hem op de gekantelde draaitafel; de toonarm zwenkt in en de naald zakt. De camera beweegt mee.

## Fase 2 – Visuele demo

Tik op de munt om te starten (dat zet ook het geluid aan). Met autoplay loopt de show vanzelf door: wachtkamer → opening → introquiz → onthulling met tijdlijn → tussenstand → finale. Alleen jouw eigen antwoorden en tijdlijnkeuzes wachten op jou. De andere drie teams worden gesimuleerd.

Het **DEMO**-knopje linksonder opent het demomenu:

| Onderdeel | Wat het doet |
|---|---|
| Weergave | Wissel tussen team en organisator (regiekamer met beoordeling) |
| Jij bent | Kies welk team je bent |
| Fase | Spring naar wachtkamer, opening, introquiz, onthulling, tussenstand of finale |
| Nummer | Vorig/volgend nummer, of de volgende stap forceren |
| Simuleer | Juist of fout antwoord (in de introquiz wordt het antwoord ook ingeleverd; op de tijdlijn wordt de plaat goed of fout geplaatst) |
| Tijdlijn | Spring direct naar een tijdlijn met 1 t/m 14 platen |
| Quiz | 10 of 15 nummers (herstart de demo) |
| Opties | Animatie opnieuw, autoplay aan/uit, geluid aan/uit |
| Eigen muziek | Kies een eigen muziekbestand. Het speelt bij nummer A1 en de hoes verschijnt bij de onthulling. Andere nummers krijgen originele testmelodieën. |

Alle geluidseffecten (motor, toetsen, naald, plaatgeruis, tromgeroffel, fanfare) en testmelodieën worden live gesynthetiseerd. Er zitten geen geluids- of muziekbestanden in het project.

---

## Fase 1 – Audio Proof of Concept

Technisch testscherm om vast te stellen welke audiomogelijkheden betrouwbaar werken met lokale muziekbestanden.
Het bestand wordt alleen in je eigen browser verwerkt en nergens geüpload.

Open http://localhost:5180/#/audiotest en kies via **Bestand kiezen** je `.m4a`, `.mp3` of `.wav`.
Geen muziek bij de hand? Gebruik `test-fixtures/testmelodie.wav` (elke seconde een halve toon hoger; handig om omkeren en toonhoogte te horen).

### Op iPhone testen

1. Zet de muziek als bestand in de **Bestanden**-app (bijv. via iCloud Drive vanaf de pc). Zie ook beperking 1 hieronder.
2. Open de online versie (GitHub Pages) + `#/audiotest` in Safari op de iPhone.

## Wat je kunt beoordelen

| Onderdeel | Waar | Waar op letten |
|---|---|---|
| Metadata + hoes + duur | sectie 1 | Kloppen titel, artiest, album, jaar en hoes? |
| Fragmenten | sectie 2 | Start/eind, knoppen 1–30 s, willekeurig, opnieuw. Stopt het precies? |
| Snelheid zonder toonhoogtebehoud | sectie 3, methode **tape** of **`<audio>`** met preservesPitch uit | Klinkt als een bandrecorder (sneller = hoger). |
| Snelheid mét toonhoogtebehoud | sectie 3, methode **WSOLA** of **`<audio>`** met preservesPitch aan | Vergelijk de kwaliteit van beide. |
| Toonhoogte los van snelheid | sectie 3, methode **WSOLA** | ±12 halve tonen. |
| Achterstevoren | sectie 3, tape of WSOLA | |
| Fade-in / fade-out | sectie 3 | Werkt bij alle methoden. |
| Quiz | sectie 4 | Nieuwe ronde → 1 s → Volgende stap (3, 5, 10 s) → Onthul. |

Het **log** onderaan toont per afspeelactie de verwachte en gemeten duur, decodeertijd en geheugengebruik.
In quizmodus wordt het log verborgen, omdat het de bestandsnaam bevat.

## Testresultaten (Chromium desktop, testmelodie.wav)

Gemeten met een frequentie-analyse in de browser:

- Alle snelheden (0,5x–2x), omkeren, toonhoogte en fades leveren de verwachte frequenties en het verwachte volumeverloop.
- Automatisch stoppen: Web Audio ±10 ms nauwkeurig; `<audio>`-element tot ~70 ms te laat.
- Startvertraging na een klik: ~150–200 ms.
- WSOLA-verwerking duurt enkele tot tientallen milliseconden per fragment.
- 13 unit-tests (`npm test`) voor fragmentberekening, omkeren, fades en WSOLA (lengte en toonhoogte).

**Nog niet getest:** een echte M4A met albumhoes, MP3, Safari en iPhone. Daarvoor is een eigen bestand nodig.

## Browserbeperkingen, met name iPhone/Safari

1. **Muziek-app is niet bereikbaar.** Nummers die je in de iTunes Store kocht en in de Muziek-app staan, kan Safari niet openen. Via de bestandskiezer zie je alleen de Bestanden-app. Zet het `.m4a`-bestand daarom eerst in iCloud Drive of in ‘Op mijn iPhone’.
2. **DRM.** iTunes-aankopen vanaf 2009 (iTunes Plus, AAC 256 kbps) zijn DRM-vrij en werken. Oudere beveiligde `.m4p`-bestanden en Apple Music-downloads kunnen niet worden gedecodeerd.
3. **Stille modus.** Op iOS kan Web Audio stil blijven als de stille modus aan staat. De app zet `navigator.audioSession.type = "playback"` als die API bestaat, wat dit op nieuwere iOS-versies oplost. Op oudere iOS: stille modus uitzetten. Het `<audio>`-element heeft hier minder last van.
4. **Eerst tikken.** Geluid start pas na een tik of klik. De AudioContext wordt daarom bij de eerste gebruikersactie aangemaakt of hervat.
5. **Geheugen.** Het hele nummer wordt gedecodeerd naar ongecomprimeerde audio, ongeveer 20–25 MB per minuut stereo (een nummer van 5 min is circa 110 MB). Voor één nummer is dat geen probleem, maar Safari op iPhone kan een tabblad sluiten als je veel nummers tegelijk laadt. Voor de echte quiz: per ronde decoderen, of alleen het fragment.
6. **`<audio>`-volume.** Op iOS is `audio.volume` niet in te stellen. Fades lopen daarom via Web Audio (`createMediaElementSource`). Oudere iOS-versies hadden fouten met die koppeling. Test dit op je iPhone met methode `<audio>` + fade.
7. **preservesPitch.** Safari ondersteunt dit, in oudere versies als `webkitPreservesPitch`. De klankkwaliteit bij 0,5x en 2x verschilt per browser. Vergelijk het met WSOLA.
8. **Achtergrond/vergrendeling.** Als Safari naar de achtergrond gaat of het scherm vergrendelt, stopt Web Audio. Voor een quizavond moet het scherm dus aan blijven.
9. **Bluetooth.** Draadloze speakers of AirPods geven extra vertraging (vaak 100–300 ms). Voor de quiz is dat niet erg, maar wel merkbaar bij “1 seconde”.
10. **Firefox.** Firefox decodeert AAC/M4A via de codecs van het besturingssysteem. Op Windows en macOS werkt dat meestal, op sommige Linux-installaties niet.
11. **Samplefrequentie.** `decodeAudioData` zet audio om naar de samplefrequentie van het apparaat (vaak 48 kHz). Dit is niet hoorbaar, maar verklaart de 48000 Hz in het log.
