# HSR Stasjonssøk (GitHub Pages)

Statisk frontend-app der brukeren velger:
- fra stasjon
- til stasjon

Appen viser deretter alle andre verdier fra den matchende CSV-raden.

## Funksjoner

- Fungerer helt i nettleseren (ingen backend)
- Laster automatisk vedlagt `data/HsrTimeDist.csv`
- Håndterer semikolonseparert CSV med siterte verdier
- Viser et forenklet kart over valgt rute. Rutene utledes av avstandene i CSV-filen
- Stasjoner kan velges ved å klikke på kartet

## Filer

- `index.html`
- `styles.css`
- `script.js`
- `route.js` (finner stasjonene langs en rute)
- `map.js` og `map-data.js` (tegner kartet, stasjonskoordinater og kystlinje)
- `package.json` (bygg og test med Bun)
- `data/HsrTimeDist.csv`
- `.github/workflows/pages.yml`

## Lokal kjøring

Appen må kjøres fra en statisk server, fordi nettlesere ikke lar sider åpnet direkte fra disk laste moduler og CSV-filen:

```powershell
bunx serve .
```

## Bygg og test

Krever [Bun](https://bun.sh/). Prosjektet har ingen avhengigheter å installere.

```powershell
bun run build
bun test
```

`bun run build` legger en minifisert versjon i `dist/`, som kan publiseres på en hvilken som helst statisk webserver.

Nye stasjoner i CSV-filen må også få koordinater i `map-data.js`. `bun test` sier fra hvis noen mangler.

## Publiser som frittstående GitHub-repositorium

1. Opprett et nytt tomt GitHub-repositorium (for eksempel `hsr-station-pages`).
2. Kopier disse filene inn i repositoriet.
3. Push koden din.
4. I GitHub: **Settings -> Pages** og sett kilde til **GitHub Actions**.
5. Den medfølgende workflowen publiserer automatisk ved push til `main`.

## Merknader

- Appen laster `./data/HsrTimeDist.csv` ved oppstart.

