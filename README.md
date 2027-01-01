<h1 align="center">ClioPlay Link</h1>
<p align="center">Plan a drive on your phone, send it to the Carminat over Bluetooth, and bring your favourites and trip history back from the car.</p>
<p align="center"><a href="https://pxwel-dev.github.io/ClioPlay-Link/">Open ClioPlay Link</a> · <a href="https://github.com/pxwel-dev/ClioPlay">ClioPlay for Carminat</a> · <a href="CHANGELOG.md">Changelog</a></p>

<p align="center">
  <img src="./demo/clioplay-link-tour.gif" alt="ClioPlay Link tour through Navigate, Places, Car, Settings and Guide in Day and Night" width="320">
</p>

Already paired? [Update ClioPlay over Bluetooth](#bluetooth-software-updates) from the Car tab when a compatible release is available.

## Send your first destination

1. On a Bluetooth-equipped Carminat running ClioPlay, open **Settings → Bluetooth → Pair new phone** and pair your phone.
2. Scan the **Connect QR** with your phone camera or open Link in your browser. You can add it to your home screen for the next drive.
3. In **Navigate**, search for a place, paste a share link from Maps or enter coordinates. Check the pin on the map, then choose **Sync to Car** to send the destination over Bluetooth.

The Carminat calculates the route using the maps on its SD card. Link checks coverage against the map area it last synced from the car, when available.

## Plan and save a trip

Build a trip with several stops. Choose **Set as destination** on a stop to move it to the end, keeping the other stops in order. Reorder them before sending, or save the trip as a preset to use again. For a scenic drive, open **Places → Presets** and import a GPX or KML file. Link uses up to 22 intermediate waypoints between the start and finish to keep the drive close to the original route. The Carminat passes these waypoints without an arrival prompt.

**Places** also brings saved locations, recent activity and presets together. **Places → Recent** shows phone sends, synced drives and trip receipts in chronological order, newest first. Recent destinations from the car have no visit time, so Link lists them below dated activity with just their coordinates. Scanning again preserves the original phone send times and trip dates. Pin Home and Work for quick access from Navigate, or use **Park here** to save the spot and **Walk back** to find the car later.

## Sync with the car

- **Sync to Car** sends your prepared destination or itinerary, pending favourites and head-unit settings, and available forecasts from one action. Use it from Navigate, Car or a pending settings bar. The Navigate button stays available after sending so you can resend the same destination or itinerary at any time.
- **GPS date correction:** set the offset once on the head unit under Settings → System → GPS date offset (OK toggles +7,168 days for a 1,024-week rollover). The next normal Sync from Car transfers this setting. Link does not set the car's clock, rewrite raw timestamps, or require a separate time sync. Headline Driving Insights describes the car snapshot only. The combined Recent drives list includes saved receipts without adding them to those totals.
- **Car → Sync from Car** opens the scanner. Point it at the QR on the head unit to bring in favourites, settings and driving insights. If the screen already shows **Trip Summary**, scan that QR to save the trip receipt.

Open **Settings → Car** for the head unit or **Settings → App** for this browser. Scan the car before your first edit. Use **Sync to Car** to apply pending changes.

During **Sync from Car**, keep the camera pointed at the screen. Link
requests the next missing QR code as soon as it reads a frame and retries
a missed request. It checks the complete sequence before saving.

## Dashboard and driving controls

On v6, **Settings → Car → Dashboard** sets the map side and width, arrival time or time left, glass, motion and Now Playing. Choose the widgets to show. On ClioPlay 6.1 or later, open **Settings → Dashboard → Widgets** on the car and press **Soft Left / Soft Right** to move a row up or down. The order stays on the car. **Personalisation** previews Dashboard, Full map and Trips in either light or dark colours. Under **Navigation**, adjust signs, lane guidance, sign duration and advance warning.

- **Driving dynamics** appears after Trip computer by default from v6.4.0 onwards. On v6.5.0+, it displays a colour-tinted live g readout, centre gauge and full-width thirty-second graph with auto-scaled corner g labels and ten-second time gridlines. Move or hide this widget on the Carminat under **Settings → Dashboard → Widgets → Dynamics**. Link preserves that choice.
- **BACK** switches between Split and Full Map; **double BACK** opens **Dashboard Only** with full-height driving instruments and the adaptive speedometer (clean 5/10-unit graduations, dimmed unreached ticks, amber upcoming lower-limit target, average-camera diamond pin and two-second predictive speed-trend arrow). A soft key or Up / Down returns from Full Map to the same widget.
- Use the soft keys for widgets, Nearby categories and the two Phone tabs. Up / Down scrolls the current list.
- **Left / Right** change tracks even in Full Map or if Now Playing uses **Status**. **OK** follows the active prompt, selects an item or toggles playback.
- **MAP** opens Trips. **MENU** closes Trips and opens Settings over the driving view you came from.

[Carminat controls and widget guide](https://github.com/pxwel-dev/ClioPlay/blob/main/src/README.md#driving-and-map-browsing)

## Intelligent Navigation 2.0 and Adaptive Weather

To initialise weather, sync a forecast once from Link with a GPS fix.
After a cold start or Fast wake, remaining forecasts appear immediately using
the hardware RTC and your last saved GPS location, then switch automatically to
live GPS once a fix locks. Time parked counts towards the original 24-hour
window; beyond 24 hours, the panel shows **Forecast expired** immediately.
Later hours disappear as the forecast runs out. Alerts and driving predictions
still require live GPS and fresher data.

When you first upgrade from a version before v5.0.3 to v5.0.3 or later, Carminat archives existing driving logs and models once in `clio843/archive/v502/`. You can skip v5.0.3. Cards with no history skip the archive, and later updates leave new and restored journeys in place. With **Learn driving history** enabled, new drives start a fresh model. Your favourites, saved trips, pairing and settings stay in place.

To bring older journeys back, shut down fully, back up the card and run `python3 migrate_legacy_driving_history.py` from the extracted release folder on a computer. Select the SD card, choose **History** or **Full**, then **Preview** and **Apply**. Choose **Car → Sync from Car** in Link to refresh Driving Insights.

The coverage line compares drives with usable road timings against complete sessions processed. The drive total can differ because the journey list and GPS log have separate retention limits. Incomplete drives and damaged records are reported separately. A drive counts once per road group even if you used several roads in that group. It can contribute to several groups, so their counts can add up to more than the drive total. The confidence bar fills at 32 contributing drives per group.

Driving Insights reflects your cumulative driving history: drive totals, driving-time charts, learned driving pace per road type, summary badges, frequent places and slowdown hotspots. Tap any road type under **Learned driving pace** to view its normalised confidence progress and the weather condition that impacts your pace most on that road type (comparing Rain / reduced visibility, Adverse conditions and per-road-class Cold (`≤3°C`) from the vehicle ambient sensor). Open the **Guide** tab for the full Intelligent Navigation 2.0 and weather documentation. Weather uses the foreground connection, and the vehicle ambient temperature always takes priority over a forecast estimate.

### Driving dynamics

On ClioPlay v6.5.0 and later, open **Car → Driving Insights → Driving dynamics** after a full sync. The car learns from completed drives with history enabled. **Overview** groups peak forces, sustained cornering, a stacked **Drive Flow** bar (steady cruising vs stop-start travel) and stops/events tiles. Choose **Forces** and tap a bar for the exact acceleration range and share, or compare braking and acceleration by road type, speed and available rain forecast. **Trends** groups up to four weeks and four 30-day periods with steady-cruising progress bars. Tap **Show hotspots on map** to see multiple recurring slowdowns together.

Scan **Trip Summary** and open **Places → Recent** while parked. Tap the pulse icon beside a drive for its figures. Tapping the destination still opens navigation. Earlier scanned drives between the same places provide a **Compare** view with colour-coded deltas for journey time, stops, sharp braking and steady cruising. A negative time difference means this trip was quicker. The car supplies all profile totals. Rescanning a receipt cannot increase them.

**Times** shows the shortest observed intervals. GPS updates about once per second. Timings and sustained cornering figures are approximate. The car’s **Smoothest** route preference is available in **MAP → More** or **Route options**.

With Adaptive weather and online services on, **Sync to Car** can send a local forecast for up to 24 hours even with no destination. Allow location access if prompted and keep Link open until sync finishes. Link includes a recent phone location alongside scanned route regions when available. Expand the Weather panel to check the next six hours. Current conditions alone do not confirm an hourly forecast.

Manage **Adaptive weather** and **Habitual weather** in **Settings → Car → Weather** in Link. **Sync to Car** applies the preference and sends available forecasts. The head unit uses the forecasts for the display and supported prediction. Its driving history, ETA+ and navigation assistance have their own settings and work without Link.

Habitual weather is optional and off by default. Link uses saved Home and Work and regular destinations from the drives it already knows about and confirmed routes sent while opted in. Forecast requests to Open-Meteo use approximate 20 km areas, which can reveal recurring destinations. Turning Habitual weather off stops new requests. Existing forecasts on the car expire or give way to regular forecasts.

## Phone controls on Carminat

Calls are off by default. While parked, open **Settings → Phone** on the Carminat. Turn on **Calls** for call controls. Enable **Auto-sync contacts** separately to browse contacts and recent calls and save favourites. Enable **Message alerts** for MAP sender and text previews where supported. With both calls and contact sharing enabled, press Up from the first favourite for Recent calls.

**Hands-free calling** works in two modes under **Settings → Phone → Car call audio** on Carminat. Try both directions while parked.

- **Phone only** (default) keeps call controls on Carminat and uses the phone’s microphone and audio. For smoother use, try setting speakerphone as the default if available. On iPhone, choose **Settings → Accessibility → Touch → Call Audio Routing → Speaker**. This applies outside the car too.
- **RCA / AUX mic** plays calls through the car speakers on compatible units. **The AUX input does not power microphones.** Use a self-powered mic or a powered microphone preamp with line output. For example, the original **BOYA BY-M1** uses an LR44 battery in **Camera / ON** mode. This setup was tested successfully in the car through the RCA inputs. For red and white RCA sockets, use a compatible 3.5 mm female to dual RCA male adapter. A 3.5 mm AUX jack may accept a compatible line output directly if it feeds Carminat’s recording circuit. Only the RCA connection has been tested. Select the Bluetooth music source and start with **Mic gain → Auto**. All audio entering AUX can reach the caller.

Two-way calling worked in a car without factory hands-free. The test setup used an iPhone paired to Carminat and a MacBook feeding microphone audio into the RCA inputs. Two alternatives remain unverified. An unused connector behind the driver-side A-pillar trim may be intended for a microphone, and the Carminat board may allow a soldered connection to unused microphone inputs. Neither modification is required.

[Phone controls and privacy](https://github.com/pxwel-dev/ClioPlay/blob/main/src/docs/personalisation.md#phone-settings)

During a car audio call, **OK → Phone only** requests a handoff for the current call. If needed, select the handset or speaker on the phone.

**Message alerts** can work with calls and contacts switched off. Allow Bluetooth notification sharing on the phone. Look for the speech bubble and highlighted sender in the status pill. The phone controls which messages include a preview.

## Personalise the display

Choose Factory default, Clio Orange, Megane Ivory, Scenic Aqua or Laguna Silver for Day and Night independently. **HUD Colours** adjusts glass, text, selection and accents with contrast feedback.

Open **Map colours** below **HUD Colours**. Choose
**Match theme** to follow the HUD or **Custom** to edit twelve map colours separately for Day and Night. ClioPlay 6.1 adds **Alternate route** for diversions and usual routes, and **Heavy traffic** for the affected section. Keep each distinct from the navigation line and future legs. Older cars can still sync unrelated changes while a new palette waits for an upgrade. Check
the preview before saving. **Reset this palette** restores the matching
theme for the selected period. Map settings are included in saved themes.
The startup dial follows the active cabin theme. **Dashboard → Frosted glass** changes transparency across the driving interface.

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

Day and Night brightness and contrast calibration are stored per mode on compatible head units and sync bidirectionally with ClioPlay Link. Scan from the car before applying settings so Link starts from the car's current calibration.

Selection uses the configured fill and text colours cleanly across every panel.

## What works offline

Once Link has loaded, you can work with saved places, enter coordinates or import a GPX or KML file offline. Sending the trip uses Bluetooth. Online search, map tiles and weather need a connection, as do most short links when you first expand them. When weather is available, Link can include it in a destination, trip or **Sync to Car** transfer. [Weather by Open-Meteo](https://open-meteo.com/)

### Adaptive weather recovery

Sending a new route includes its forecast. To update a route already calculated on the car, scan **Sync from Car** to bring in its coarse route regions, then choose **Sync to Car**. During an explicit foreground **Sync to Car**, Link automatically replaces stale, full or unverifiable route forecasts on the car with forecasts for the current route. Under **Manage forecast data**, the optional **Remember forecasts on this phone** switch preserves the phone’s copy between visits. Turning it off forgets that copy. **Clear car forecast** queues a separate car cache clear. The Guide covers forecast formats, privacy and recovery steps.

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

## Bluetooth software updates

![Start an update in Link and confirm installation on the Carminat](./demo/bluetooth-update.gif)

*The recording simulates a v5.3.4 to v6.4.1 transfer using a signed changes-only package and accelerated timing. Check Link for available releases.*

Standard installations from **v5.0.2 through v6.4.0** can update directly to **v6.4.1**. Use the [desktop SD updater](https://github.com/pxwel-dev/ClioPlay/blob/main/src/docs/updating.md) for earlier cards or no-antialiasing builds. The v5.0.0 and v5.0.1 launchers cannot stage the required short SD filenames.

After a full Sync from Car, compatible head units can receive a signed
runtime update through the Car tab. Park with the ignition on, wait for
a GPS fix and connect Bluetooth audio to the car. Select **Update over
Bluetooth** and **Start transfer** in Link. The car opens the update
screen automatically. Keep Link open and confirm the verified version
with **OK** on the car.

If interrupted, tap **Resume** in the same dialog within
two minutes. Wait for **Saved. Restart the car** before switching off.
After a cold start, repeat **Sync from Car** to check the version. The offline
**Guide → Software updates and recovery** includes this walkthrough.

Fast wake can resume the previous session. Link shows the version sent until a new scan confirms what is running. On successful promotion, Carminat refreshes the startup program and launcher for subsequent cold starts.

When Sync from Car reports delta support, Link prefers a smaller patch for
the synced version and variant. The car checks its running runtime hash before
transmission. A different base triggers the full download instead. Both formats
require a signed release and a newer version.

Choose **Use full update** before sending to skip the patch. After the silent
MediaSession handshake, Link sends a short calibration signal if the synced
car supports stereo updates. It selects 8-level or 4-level stereo modulation
or falls back to mono. The speed and time left shown during transfer include
the time spent waiting for the car to acknowledge completed groups.

Packets carry a 512-byte payload, absolute index, total count and CRC32.
Stereo adds interleaved Reed–Solomon correction and an XOR parity packet
for each group of 2 to 64 packets. The car can reconstruct one missing
packet per group. It reports the first remaining gap so Link can resend
just that packet. Repeated retries step down the speed. Older receivers
use mono with groups of 16 packets. If feedback is lost Link asks for the
group status again via metadata. Paused transfers retain their position
in the open dialog. The car independently verifies the signature and
requires physical OK.


## Rebuild the guide and tour

From this checkout, run `python3 tools/build-guide.py /path/to/ClioPlay` after refreshing the native gallery and Bluetooth walkthrough. The English guide pulls each topic from its source chapter. With Pillow and Playwright Chromium installed, `python3 tools/capture-tour.py` records the phone interface using sample places, offline mode and an isolated browser profile. The Node test suite checks the site, package signatures and update catalogue.
