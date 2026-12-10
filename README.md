<h1 align="center">ClioPlay Link</h1>
<p align="center">Plan a drive on your phone, send it to the Carminat over Bluetooth, and bring your favourites and trip history back from the car.</p>
<p align="center"><a href="https://pxwel-dev.github.io/ClioPlay-Link/">Open ClioPlay Link</a> · <a href="https://github.com/pxwel-dev/ClioPlay">ClioPlay for Carminat</a> · <a href="CHANGELOG.md">Changelog</a></p>

<p align="center">
  <img src="./demo/clioplay-link-tour.gif" alt="ClioPlay Link tour through Navigate, Places, Car and Settings in Day and Night" width="320">
</p>

## Send your first destination

1. On a Bluetooth-equipped Carminat running ClioPlay, open **Settings → Bluetooth → Pair new phone** and pair your phone.
2. Scan the **Connect QR** with your phone camera or open Link in your browser. You can add it to your home screen for the next drive.
3. In **Navigate**, search for a place, paste a share link from Maps or enter coordinates. Check the pin on the map, then send the destination over Bluetooth.

The Carminat calculates the route using the maps on its SD card. Link checks coverage against the map area it last synced from the car, when available.

## Plan and save a trip

Use the same map to build a trip with several stops. Reorder them before sending, or save the trip as a preset to use again. For a scenic drive, open **Places → Presets** and import a GPX or KML file. Link uses up to 22 intermediate waypoints between the start and finish to keep the drive close to the original route. The Carminat passes these waypoints without an arrival prompt.

**Places** also brings saved locations, recent destinations, completed drives and presets together. Recent drives and saved trip receipts share one chronological list under **Places → Recent**; recent routes remain separate. Clear routes never deletes drive history. Pin Home and Work for quick access from Navigate, or use **Park here** to save the spot and **Walk back** to find the car later.

## Sync with the car

- **Car → Sync to Car** sends pending changes to your favourites and head-unit settings.
- **GPS date correction:** set the offset once on the head unit under Settings → System → GPS date offset (OK toggles +7,168 days for a 1,024-week rollover). The next normal Sync from Car transfers this setting. Link does not set the car's clock, rewrite raw timestamps, or require a separate time sync. Headline Driving Insights describes the car snapshot only. The combined Recent drives list includes saved receipts without adding them to those totals.
- **Car → Sync from Car** opens the scanner. Point it at the QR on the head unit to bring in favourites, settings and driving insights. If the screen already shows **Trip Summary**, scan that QR to save the trip receipt.

**Settings** opens on **Car**, where you can change head-unit preferences such as the display, navigation and driving history. Switch to **App** for the phone's theme and language, backup and restore, or instructions for sharing destinations from Maps.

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
**Sync from Car** before the first application and choose **Apply to car** while
parked. If both devices have edits, Link asks which active palette to keep.
The car's eight numbered slots and Link's eight named themes are separate
collections: apply a theme to the other device and save it there to transfer it.
[ClioPlay personalisation guide](https://github.com/pxwel-dev/ClioPlay/blob/main/src/docs/personalisation.md)

Brightness calibration is stored per Day/Night mode on compatible head units.
The legacy Link settings slider sends a single brightness value; scan from
the car before applying settings. Contrast is calibrated on the Carminat.

Selection uses the configured fill and text colours without a vertical marker.
Driving insights no longer include the retired brightness-learning summary.

## What works offline

Once Link has loaded, you can work with saved places, enter coordinates or import a GPX or KML file offline. Sending the trip uses Bluetooth. Online search, map tiles and weather need a connection, as do most short links when you first expand them. When weather is available, Link can include it in a destination, trip or **Sync to Car** transfer. [Weather by Open-Meteo](https://open-meteo.com/)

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
