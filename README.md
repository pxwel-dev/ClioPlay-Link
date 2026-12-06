<h1 align="center">ClioPlay Link</h1>
<p align="center">Companion web app for <strong>ClioPlay</strong> on Renault Carminat TomTom (Clio 3, Megane 3, Scenic 3, Laguna 3, Kangoo, Trafic, Fluence): instant bidirectional Bluetooth navigation, live GPS multi-stop itinerary planning, zero-menu optical QR sync, full car settings &amp; driving insights.</p>
<p align="center">
  Created and maintained by <a href="https://github.com/pxwel-dev">Pawel (pxwel-dev)</a>.
</p>

<p align="center">
  <img src="./demo/clioplay-link-tour.gif" alt="ClioPlay Link v3.0 interactive tour — Navigate mini-map and live itinerary rail, instant CLP3 send, Places sync, Driving Insights, Car Settings, Carminat Day theme, and Arabic RTL" width="320">
</p>

## Highlights in v4.0.1

- **Cleaner Layout & Unified Live-Road Sync:** Live **Open-Meteo** weather and **Tap-to-Block** road closures (including clearing closures) sync automatically inside **Send to Car**, **Send trip**, and **Sync to Car** in a single Bluetooth session — with a docked sticky **Send** bar, compact single-row itinerary toolbar, **GPX / KML Scenic Drives** moved cleanly into **Places → Presets**, and **Car** organised into **Insights · Settings · App** with 5 collapsible settings groups and unified Recent Drives / Trip Receipts.
- **GPX & KML Scenic Drive Importer (up to 24 stops & silent via-points):** Import `.gpx` or `.kml` scenic loops directly in **Places → Presets**; curvature-weighted Douglas-Peucker simplification automatically shapes up to 22 silent via-points plus start/destination, with one-tap **Reverse**, **Export GPX**, and a **Saved Scenic Drives** library.
- **Live weather & Tap-to-Block over Bluetooth:** Open-Meteo supplies current weather and hazards. Mark a closed road on the mini-map and it rides automatically to the car on your next route send or **Sync to Car** so ClioPlay routes around it.
- **Trip Receipts Log (Shutdown QR Sync):** Scan ClioPlay's end-of-trip QR screen to save completed trip receipts (distance, duration, moving time, average/max speed, destination) into your phone's Car tab log.
- **Three clean tabs (`Navigate · Places · Car`):**
  - **Navigate:** Unified Omnibox (free OpenStreetMap search + Google/Apple/CoMaps/Waze/OSM link & coordinate parser + instant local matches), 60 fps zero-dependency Canvas Mini-Map with drag-to-nudge pin, Tap-to-Block closures, scenic via-points and pre-drive map-coverage check, Carminat-style vertical itinerary progress rail with live phone GPS position, compact single-row trip toolbar with offline 2-opt stop optimiser, sticky Send bar, Live Weather & Road summary, and remote Cancel Route / Skip Stop controls.
  - **Places:** Symmetrical **↑ Sync to Car** & **↓ Sync from Car**, Where I Parked (with Walk Back directions), pinned **Home & Work** cards, **Saved** (with `Phone only` pending-sync dots), **Trip Presets & GPX / KML Scenic Drives**, and **Recent** sends.
  - **Car:** Pinned Head-Unit status hero with live Link Ping & smart update badge and a 3-way switcher (**Insights · Settings · App**): unified **Driving Insights & Recent Drives / Trip Receipts**, full **25-field Car Settings (`prefs.ini`)** organised into 5 collapsible ClioPlay v4.0 categories (`Display`, `HUD layout`, `Navigation`, `Driving history`, `System`) with sticky `Apply N changes to Car` bar, 1-tap Restore Full Profile, 1-file JSON Backup & Restore, and OS-specific Share from Maps setup.
- **Instant Bidirectional Bluetooth Link & Optical QR Sync:** Confirmed ~0.3 s delivery over Bluetooth AVRCP (`ACK`/`NACK`) with automatic legacy fallback, plus optical QR sync powered by native `BarcodeDetector` on Android Chrome and a zero-dependency offline pure-JS QR decoder (`qr-decode.js`) on iOS Safari.
- **Exact ClioPlay Day/Night UI & 18 Languages:** Exact RGB565 Day & Night palettes from ClioPlay with `System / Dark / Light` themes, and full localisation across all **18 ClioPlay languages** (`en, fr, es, de, it, pt, nl, pl, tr, el, uk, ru, ar, zh-Hans, ja, ko, hi, he`) including native RTL (`dir="rtl"`) for Arabic and Hebrew.

## Sync from Car

In **Places**, tap **Sync from Car** to request the QR code from the head unit.
ClioPlay can show it in driving mode or in **MAP**. Open Settings and MAP
drawers close before the code appears. If **Trip Summary** is already open
at power-off, scan its QR code to save the receipt in **Car → Trip Receipts**.

## Host & Test

Serve this folder over HTTPS (or `http://localhost` for local development):

```sh
python3 -m http.server 8000
```

Run the full automated Node test suite:

```sh
node --test tests/*.test.mjs
```

All asset paths are relative and precached by `sw.js` for 100% offline-first operation on GitHub Pages (`https://pxwel-dev.github.io/ClioPlay-Send/`).
