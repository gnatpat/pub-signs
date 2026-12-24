# Pub sign maker

Browser-only editor for printable pub signs. No server, no build, no dependencies.

    npd dev          # http://127.0.0.1:8000
    npm test         # pure logic: paper knock-out, sheet tiling, PDF writer

Live at https://natpat.net/pub-signs/. Pushing to `main` tests and deploys it (npd).

Signs live in IndexedDB, so they belong to one browser *and* one address:
`localhost:8000` and `127.0.0.1:8000` have separate collections.

- `static/js/sign.js` – the sign's data model, fonts and starter styles
- `static/js/shuffle.js` – the Randomise buttons: colour sets and what may vary
- `static/js/render.js` – draws a sign at any size (1000 units wide)
- `static/js/image.js` – paper knock-out, flat colours, recolouring, cut-outs
- `static/js/print.js` – paper sizes, sheet tiling, PDF writer
- `static/js/signfile.js` – the `.pubsign` file for sending one sign to someone
- `static/js/gallery.js` – several signs in one PNG
- `static/js/backup.js` – the `.pubsigns` backup of everything, and a zip writer
- `static/js/store.js` – IndexedDB: signs, their saved versions, and the picture library
- `static/js/examples.js` – the bundled public domain pictures
- `static/js/app.js` – the editor

Fonts are open licence (SIL OFL), from Google Fonts via Fontsource.
