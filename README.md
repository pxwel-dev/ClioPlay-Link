<h1 align="center">ClioPlay Link</h1>
<p align="center">Companion web app for <strong>ClioPlay</strong> on Renault Carminat TomTom (Clio 3, Megane 3, Scenic 3, Laguna 3, Kangoo, Trafic, Fluence): instant bidirectional Bluetooth navigation, live GPS multi-stop itinerary planning, zero-menu optical QR sync, full car settings &amp; driving insights.</p>
<p align="center">
  Created and maintained by <a href="https://github.com/pxwel-dev">Pawel (pxwel-dev)</a>.
</p>

<p align="center">
  <img src="./demo/clioplay-link-tour.gif" alt="ClioPlay Link tour through Navigate, Places, Car and Settings in Day and Night" width="320">
</p>

## Using ClioPlay Link

| Tab | What you can do |
| --- | --- |
| **Navigate** | Search for a place, paste a Maps share link, or enter coordinates. Check the map, build an itinerary and send it to the Carminat. |
| **Places** | Use **Saved**, **Recent**, or **Presets**. Home, Work and your parked location are available here, and **Presets** supports GPX/KML imports. |
| **Car** | Use **Sync to Car** to apply pending favourites and head-unit settings. **Sync from Car** opens the scanner for favourites, settings, map coverage and driving history. This tab also shows insights and trip receipts. |
| **Settings** | Opens on **Car** for head-unit preferences. Switch to **App** for phone theme and language, online services, backups and sharing from Maps. |

Pair Bluetooth with the Carminat. To open Link from the head unit, scan its
**Connect QR** using the phone camera. For optical data sync, open
**Car → Sync from Car**. If the head unit already shows a **Trip Summary**,
scan that QR to save the trip receipt.

Current [Open-Meteo](https://open-meteo.com/) weather can travel with your
destination, trip or **Sync to Car** transfer. Weather and online search need
an internet connection. Routing uses the maps installed on the head unit.

## Host & Test

Serve this folder over HTTPS (or `http://localhost` for local development):

```sh
python3 -m http.server 8000
```

Run the full automated Node test suite:

```sh
node --test tests/*.test.mjs
```

All asset paths are relative and precached by `sw.js` for 100% offline-first operation on GitHub Pages (`https://pxwel-dev.github.io/ClioPlay-Link/`).
