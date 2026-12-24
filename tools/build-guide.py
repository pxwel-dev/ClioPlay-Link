#!/usr/bin/env python3
# Regenerate the checked-in English guide from the reviewed development documentation.
# Usage: python3 tools/build-guide.py /path/to/ClioPlay
# Review generated content before adopting a newer source revision.
#
import argparse, json, re, shutil
from pathlib import Path
p=argparse.ArgumentParser(); p.add_argument('headunit',type=Path); args=p.parse_args()
root=args.headunit/'src'; link=Path(__file__).resolve().parents[1]
if (root/'VERSION').read_text().strip() not in ('4.5.3','5.0.0','5.0.1','5.0.2','5.1.0','5.1.1','5.1.2','5.1.3','5.1.4','5.2.0','5.2.1','5.2.2','5.3.0','5.3.1','5.3.2','5.3.3','5.3.4'): raise SystemExit('Review guide mappings for the new version first')
base='https://github.com/pxwel-dev/ClioPlay/blob/v5.3.4/src/'
linkbase='https://github.com/pxwel-dev/ClioPlay-Link/blob/main/README.md'
readme=(root/'README.md').read_text(); lr=(link/'README.md').read_text()
def part(text,start,end=None):
 a=text.index(start); b=text.index(end,a+len(start)) if end else len(text)
 return text[a:b].strip()
def clean(text):
 text=re.sub(r'(?m)^.*!\[[^\n]*\].*$', '', text)
 text=re.sub(r'\[([^\]]+)\]\([^\n)]*\)',r'\1',text)
 # Source docs are treated as text, never injected as HTML.
 return text.strip()
chapters=[]
def add(id,title,source,body): chapters.append(dict(id=id,title=title,source=source,body=clean(body)))
add('start','Getting started and installation',base+'README.md',part(readme,'## Set up a card','## Behaviour')+'\n\n'+part(lr,'## Send your first destination','## Plan and save a trip'))
add('controls','Controls',base+'README.md','''### Driving map

The table shows the default **Status left** layout. With **Clock left**,
the left soft key controls Weather / GPS / optional Phone and the right controls BT CTRL.
Change **Settings → Personalisation → Top pill order** on the car, or
**Settings → Car → Personalisation → Swap top pills** in Link and use
**Sync to Car**. This applies to both the remote and console. Explore zoom
and keyboard controls stay fixed.

| Button | Action |
| --- | --- |
| **MAP** | Open the MAP hub or route preview. |
| **MENU** | Open Settings. |
| **Left soft key** | Toggle **BT CTRL** (Bluetooth music controls). |
| **Right soft key** | Toggle **Weather / GPS / optional Phone**. Phone requires Bluetooth and Calls. |
| **Up** | Move up a contact or recent call. At the first row, cycle Weather, GPS, Favourites and Recent calls as available. |
| **Down** | Scroll the full-size Phone list or resize the other widgets (**Full → Medium → Compact**), saved per widget. |
| **OK** | Review a timed invitation when **OK to review** is shown. |
| **BACK** | Cancel or undo an active action when its hint is shown. |

### BT CTRL (Bluetooth music)

| Button | Action |
| --- | --- |
| **Status-side soft key** | Open or close **BT CTRL**. |
| **Left / Right** | Previous or next track (console knob rotation also skips tracks). |
| **OK** | Play or pause (reviews a timed invitation when **OK to review** is shown). |

### Weather and GPS panel

| Button | Action |
| --- | --- |
| **Clock-side soft key** | Open or close the panel. |
| **Up** | Cycle through Weather, GPS and enabled phone widgets. |
| **Down** | Cycle **Full (126 px)**, **Medium (88 px)** and **Compact (50 px)** sizes. |

- **Weather:** Compact shows precipitation, wind and visibility; Medium adds `+1h / +2h / +3h`; Full adds `+4h / +5h / +6h`.
- **GPS:** Compact shows a mini compass, heading, accuracy and satellites; Medium adds the full compass dial; Full adds altitude and coordinates.
- On units without Bluetooth hardware (`hw_bluetooth=0`), weather features are hidden and the clock-side soft key toggles **GPS** directly.

### MAP and Explore

| Button | Action |
| --- | --- |
| **MAP** | Open the MAP hub or route preview; press again to return to driving. |
| **Left / Right** | Switch route alternatives, Trip and Options; pan left or right in Explore. |
| **Up / Down** | Move through Trip stops and lists; pan up or down in Explore. |
| **Left / Right soft key** | Zoom out / zoom in while browsing in **Explore**. |
| **OK** | Apply a route choice, open a drawer, or pick the point under the crosshair in Explore. |
| **BACK** | Close a drawer or prompt, or return to driving. |

### Remote and console equivalents

| Remote | Physical console |
| --- | --- |
| **MAP / MENU / BACK** | **MAP / MENU / BACK** buttons |
| **Centre / OK** | Press the knob |
| **Up / Down / Left / Right** | Move the joystick |
| **Left / Right soft keys** | Upper-left / upper-right buttons |
| — | Turn the knob to skip tracks in BT CTRL, zoom in Explore, or scroll lists |

'''+part(readme,'## Settings controls'))
add('behaviour','Map, display and hardware',base+'README.md',part(readme,'## Behaviour','## Physical console and temperature sources')+'\n\n'+part(readme,'## Physical console and temperature sources','## Remote and console controls')+'\n\n'+part(readme,'#### Automatic driving zoom and close-up street names','### MAP, trips and Bluetooth'))
add('navigate','Navigation and route preview',base+'README.md',part(readme,'### MAP, trips and Bluetooth','### GPS and Weather panel')+'\n\n'+part(readme,'### Decimal-degree destinations','### Data compatibility')+'\n\n'+part(readme,'### Road guidance','## Settings'))
add('trips','Trips, itinerary and scenic drives',linkbase,part(lr,'## Plan and save a trip','## Sync with the car')+'\n\n'+part(readme,'### MAP, trips and Bluetooth','### GPS and Weather panel')+'\n\nLink: Navigate → Start multi-stop trip; the itinerary toolbar includes Optimise, Reverse, Save and GPX. Review the chosen order and via-points before sending. A maximum of 24 targets includes the destination and silent via-points.')
add('places','Saved places, parking and recent drives',linkbase,part(lr,'## Plan and save a trip','## Sync with the car')+'\n\n'+part(lr,'## Sync with the car','## HUD soft keys'))
add('bluetooth','Bluetooth, QR sync and offline use',linkbase,part(lr,'## Send your first destination','## Plan and save a trip')+'\n\n'+part(lr,'## Sync with the car','## HUD soft keys')+'\n\n'+part(lr,'## What works offline','## Run locally')+'\n\n'+part(readme,'### Radio and Bluetooth source selection','### Decimal-degree destinations'))
intelligent=(root/'docs/intelligent-navigation.md').read_text()
add('intelligence','Intelligent Navigation 2.0',base+'docs/intelligent-navigation.md',part(readme,'### Intelligent Navigation 2.0','### Road guidance')+'\n\n'+part(intelligent,'## Getting started','## Privacy, storage and recovery'))
add('settings','Head-unit settings reference',base+'README.md',part(readme,'## Settings','### Naming keyboard and dialogs')+'\n\n'+part(readme,'## Settings controls'))
personal=(root/'docs/personalisation.md').read_text()
add('phone','Phone, hands-free calls and messages',base+'docs/personalisation.md#phone-settings',part(personal,'## Phone widget')+'\n\n'+part(personal,'## Phone settings','## Phone widget'))
add('appearance','Personalisation and themes',base+'docs/personalisation.md',part(personal,'# Personalisation','## Compatibility'))
add('weather','Weather and GPS',base+'README.md#gps-and-weather-panel',part(readme,'### GPS and Weather panel','### Intelligent Navigation 2.0')+'\n\n'+part(lr,'With Adaptive weather','## Phone controls on Carminat'))
add('phone-settings','Link settings and backups',linkbase,part(lr,'## Sync with the car','## HUD soft keys')+'''\n\n### App preferences\n- App theme: System, Dark or Light.\n- App language: choose the phone interface language.\n- Online map search & tiles: enable or disable online search, tiles and short-link resolution.\n- Backup & Restore: Export JSON or Import JSON. Backups include saved places, presets, car preferences and appearance library, not an SD-card image or the complete car learning files.\n- Share from Maps: follow the iOS shortcut or Android share-sheet setup in Settings.\n- ClioPlay v2.2 Compatibility: force a legacy timed window only for older compatible units; choose a 2, 3, 4, 5 or 8-second window. Timed sending is not confirmed receipt.\n\n### Car preferences\nThe Display, Personalisation, Navigation, Intelligent Navigation and System groups mirror supported packed car settings. Scan Sync from Car first, edit the desired settings, then choose Sync to Car. Reset restores the last scanned settings; Restore Full Profile to Car is a broader explicit transfer. Not every setting on the head unit can be changed from Link. Consult the Head-unit settings and Personalisation chapters for local-only controls.\n\n| Link setting | What it does |\n| --- | --- |\n| Day brightness / Night brightness | Adjust Day and Night backlight calibration separately (10–100%). |\n| Day contrast / Night contrast | Adjust Day and Night shadow correction separately (0–100%). |\n| Car theme | Auto, Day or Night. |\n| Solar dawn & dusk | Enable solar automatic schedule. |\n| Headlight night mode | Switch to Night when headlights are on. |\n| Day starts / Night starts | Set custom schedule times when not using solar. |\n| Swap top pills / Swap bottom pills | Rearrange status, clock, speed and direction. |\n| Units | Auto, Metric (km) or Imperial (mi). |\n| Camera alerts | Off, Visual, Phone audio or Overspeed audio (matching the head unit). |\n| Navigation chimes | Off, Link only or All cues. |\n| Avoid motorways / Avoid tolls / Avoid ferries | Set route preferences; use installed compatible route metadata. |\n| Highway lane guidance | Show compatible highway sign and lane data. |\n| Learn driving history | Controls future recording and history-based assistance. Clear recorded history separately on the car. |\n| Navigation autonomy | Choose Manual, Assisted or Intelligent mode. |\n| Destination suggestions | Control learned destination invitations. |\n| Intelligent diversions | Control historical traffic and learned-route assistance. |\n| Automatic destinations | Allow Intelligent mode to start frequent destinations automatically when conditions qualify. |\n| Automatic diversions | Allow Intelligent mode to apply qualifying diversions automatically with undo. |\n| Automatic usual routes | Allow Intelligent mode to select qualifying usual routes automatically. |\n| Car language | Select the head-unit language. |\n| Shutdown trip summary | Show trip summary when powering off. |\n| Automatic clock | Use automatic GPS clock offset, or switch off to pick a manual Clock offset. |\n| Clock offset | Choose a manual UTC offset when Automatic clock is off. |\n| Fast wake | Suspend the head unit at ignition-off for faster restarts. |\n| Sleep timeout | Set how long Fast wake stays suspended (15m to 7d) before powering down fully. |\n| Debug log | Enable diagnostic logging; avoid sharing private data. |''')
add('history','History, GPS date and trip receipts',linkbase,part(lr,'When you first upgrade','With Adaptive weather')+'\n\n'+part(readme,'### GPS and Weather panel','### Intelligent Navigation 2.0')+'\n\n'+part(intelligent,'## Privacy, storage and recovery'))
updates=(root/'docs/updating.md').read_text()
add('updates','Software updates and recovery',base+'docs/updating.md',
    part(updates,'## Bluetooth runtime updates from Link','### Maintainer procedure')+'\n\n'+
    part(updates,'## Desktop SD-card update','## For developers'))
add('troubleshooting','Troubleshooting and compatibility',base+'README.md',part((root/'docs/desktop-distribution.md').read_text(),'## Selecting an SD card or local installation folder','## Commands and storage')+'\n\n'+part(readme,'### Data compatibility','## Settings controls')+'''\n\n### Quick checks\n- Bluetooth: confirm pairing and Bluetooth audio/AVRCP support. Reopen Link and use Sync from Car while parked.\n- QR: allow camera access and hold the phone steady; the scanner assembles successive frames.\n- Routing: confirm installed map coverage and GPS fix; online map tiles do not install offline maps.\n- GPS rollover: use System → GPS date offset; then scan again.\n- Offline: load Link once online; online search, tiles and weather need a network.\n- Support: include firmware/Link version, reproducible steps and error messages; do not share private history or credentials.''')
add('privacy','Privacy, attribution and compatibility',base+'docs/intelligent-navigation.md',part(intelligent,'## Privacy, storage and recovery')+'\n\n'+part(lr,'## What works offline','## Run locally')+'\n\nClioPlay uses offline OpenStreetMap data. Link online features use OpenStreetMap search and tiles and Open-Meteo weather when enabled/available. Consult the project licence and third-party notices for attribution. Older ClioPlay firmware versions may lack newer v5.0 features.')
(link/'guide-content.js').write_text('// Generated by tools/build-guide.py; reviewed English snapshot. Do not edit directly.\nexport const GUIDE_SOURCE = "ClioPlay v5.3.4 / ClioPlay Link v5.3.4";\nexport const GUIDE_CHAPTERS = '+json.dumps(chapters,ensure_ascii=False,indent=2)+';\n')

# Keep the offline guide in sync with the native Carminat recordings.
for clip in ('hands-free.gif', 'personalisation.gif', 'status-notifications.gif', 'boot-night.gif', 'v500-bluetooth-update.gif'):
    shutil.copyfile(root/'docs/demo'/clip, link/'demo'/clip)
