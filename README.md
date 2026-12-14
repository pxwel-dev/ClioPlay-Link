<h1 align="center">ClioPlay Link</h1>
<p align="center">Plan a drive on your phone, send it to the Carminat over Bluetooth, and bring your favourites and trip history back from the car.</p>
<p align="center"><a href="https://pxwel-dev.github.io/ClioPlay-Link/">Open ClioPlay Link</a> · <a href="https://github.com/pxwel-dev/ClioPlay">ClioPlay for Carminat</a> · <a href="CHANGELOG.md">Changelog</a></p>

<p align="center">
  <img src="./demo/clioplay-link-tour.gif" alt="ClioPlay Link tour through Navigate, Places, Car, Settings and Guide in Day and Night" width="320">
</p>

## Send your first destination

1. On a Bluetooth-equipped Carminat running ClioPlay, open **Settings → Bluetooth → Pair new phone** and pair your phone.
2. Scan the **Connect QR** with your phone camera or open Link in your browser. You can add it to your home screen for the next drive.
3. In **Navigate**, search for a place, paste a share link from Maps or enter coordinates. Check the pin on the map, then choose **Sync to Car** to send the destination over Bluetooth.

The Carminat calculates the route using the maps on its SD card. Link checks coverage against the map area it last synced from the car, when available.

## Plan and save a trip

Use the same map to build a trip with several stops. Reorder them before sending, or save the trip as a preset to use again. For a scenic drive, open **Places → Presets** and import a GPX or KML file. Link uses up to 22 intermediate waypoints between the start and finish to keep the drive close to the original route. The Carminat passes these waypoints without an arrival prompt.

**Places** also brings saved locations, recent activity and presets together. **Places → Recent** merges your recent routes, synced car drives and trip receipts into a single chronological list. Pin Home and Work for quick access from Navigate, or use **Park here** to save the spot and **Walk back** to find the car later.

## Sync with the car

- **Sync to Car** sends your prepared destination or itinerary, pending favourites and head-unit settings, and available forecasts from one action. Use it from Navigate, Car or a pending settings bar. The Navigate button stays available after sending so you can resend the same destination or itinerary at any time.
- **GPS date correction:** set the offset once on the head unit under Settings → System → GPS date offset (OK toggles +7,168 days for a 1,024-week rollover). The next normal Sync from Car transfers this setting. Link does not set the car's clock, rewrite raw timestamps, or require a separate time sync. Headline Driving Insights describes the car snapshot only. The combined Recent drives list includes saved receipts without adding them to those totals.
- **Car → Sync from Car** opens the scanner. Point it at the QR on the head unit to bring in favourites, settings and driving insights. If the screen already shows **Trip Summary**, scan that QR to save the trip receipt.

**Settings** opens on **Car**, where you can configure your head unit across **Display** (Day/Night brightness and contrast, theme, solar/headlight scheduling), **Personalisation**, **Navigation** (including all four camera alert modes), **Intelligent Navigation** (matching all seven Carminat autonomy and automation controls), **Weather** and **System** (including Clock offset, Fast wake and Sleep timeout). Switch to **App** for the phone's theme and language, backup and restore, or instructions for sharing destinations from Maps.

## Intelligent Navigation 2.0 and Adaptive Weather

Driving Insights reflects your cumulative driving history: drive totals, driving-time charts, learned driving pace per road type, summary badges, frequent places and slowdown hotspots. Tap any road type under **Learned driving pace** to view its normalised confidence progress and the weather condition that impacts your pace most on that road type (comparing Rain / reduced visibility, Adverse conditions and per-road-class Cold (`≤3°C`) from the vehicle ambient sensor). Open the **Guide** tab for the full Intelligent Navigation 2.0 and weather documentation. Weather uses the foreground connection, and the vehicle ambient temperature always takes priority over a forecast estimate.

Manage **Adaptive weather** and **Habitual weather** in **Settings → Car → Weather** in Link. **Sync to Car** applies the preference and sends available forecasts. The head unit uses the forecasts for the display and supported prediction. Its driving history, ETA+ and navigation assistance have their own settings and work without Link.

Habitual weather is optional and off by default. Link uses saved Home and Work and regular destinations from the drives it already knows about and confirmed routes sent while opted in. Forecast requests to Open-Meteo use approximate 20 km areas, which can reveal recurring destinations. Turning Habitual weather off stops new requests. Existing forecasts on the car expire or give way to regular forecasts.

## Personalise the display

In **Settings → Car → Personalisation**, choose from ten built-in appearances:
Factory default, Glacier, Amber, Amethyst, Graphite, Apex, Viridian, Petrol,
Voltage and Rally. Preview the driving HUD or route controls in Day and Night,
including your HUD pill order. **Edit colours** lets you customise the glass,
text, selection and accents with contrast feedback.

Open **Saved themes** to save up to eight named palettes. Choose **Save as new
theme** after entering a unique name, tap a saved theme to preview it, or use
**Rename** or **Delete**. The saved snapshots are independent of the active
appearance, and JSON backups include the collection. Your last **Custom**
palette stays available when you switch presets.

**Save on phone** activates the preview in Link. To use it on Carminat, scan
**Sync from Car** before the first application and choose **Sync to Car** while
parked. If both devices have edits, Link asks which active palette to keep.
The car's eight numbered slots and Link's eight named themes are separate
collections: apply a theme to the other device and save it there to transfer it.
[ClioPlay personalisation guide](https://github.com/pxwel-dev/ClioPlay/blob/main/src/docs/personalisation.md)

Day and Night brightness and contrast calibration are stored per mode on ClioPlay v5.0 head units and sync bidirectionally with ClioPlay Link. Scan from the car before applying settings so Link starts from the car's current calibration.

Selection uses the configured fill and text colours cleanly across every panel.

## What works offline

Once Link has loaded, you can work with saved places, enter coordinates or import a GPX or KML file offline. Sending the trip uses Bluetooth. Online search, map tiles and weather need a connection, as do most short links when you first expand them. When weather is available, Link can include it in a destination, trip or **Sync to Car** transfer. [Weather by Open-Meteo](https://open-meteo.com/)

### Adaptive weather recovery

Sending a new route includes its forecast. To update a route already calculated on the car, scan **Sync from Car** to bring in its coarse route regions, then choose **Sync to Car**. If Link cannot verify the existing route forecasts, it asks before replacing them. Under **Manage forecast data**, the optional **Remember forecasts on this phone** switch preserves the phone’s copy between visits. Turning it off forgets that copy. **Clear car forecast** queues a separate car cache clear. The Guide covers forecast formats, privacy and recovery steps.

## Run locally

Serve the project folder, then open `http://localhost:8000`. The app uses relative paths and caches its files for offline use.

```sh
python3 -m http.server 8000
```

Run the Node tests from the same folder.

```sh
node --test tests/*.test.mjs
```

Created and maintained by Pawel. [GitHub profile](https://github.com/pxwel-dev)
