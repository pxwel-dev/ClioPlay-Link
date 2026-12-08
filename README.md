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

**Places** also brings saved locations, recent destinations and presets together. Pin Home and Work for quick access from Navigate, or use **Park here** to save the spot and **Walk back** to find the car later.

## Sync with the car

- **Car → Sync to Car** sends pending changes to your favourites and head-unit settings.
- **Car → Sync from Car** opens the scanner. Point it at the QR on the head unit to bring in favourites, settings and driving insights. If the screen already shows **Trip Summary**, scan that QR to save the trip receipt.

**Settings** opens on **Car**, where you can change head-unit preferences such as the display, navigation and driving history. Switch to **App** for the phone's theme and language, backup and restore, or instructions for sharing destinations from Maps.

## Personalise the display

In **Settings → Car → Personalisation**, choose **Glacier**, **Amber** or
**Amethyst**. Preview the driving HUD or route controls in Day and Night,
including the pill order you’ve chosen. Open **Edit colours** to adjust a
palette. Link points out any colours that are too close to read comfortably
on the Carminat. Your last **Custom** palette stays available when you try
another preset.

**Save on phone** keeps the palette in Link. To use it on the Carminat, scan
**Sync from Car** the first time and choose **Apply to car** while parked.
If both devices have edits, Link asks which palette to keep.
[ClioPlay personalisation guide](https://github.com/pxwel-dev/ClioPlay/blob/main/src/docs/personalisation.md)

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
