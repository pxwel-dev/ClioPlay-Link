#!/usr/bin/env python3
# Regenerate the checked-in English guide from the reviewed development documentation.
# Usage: python3 tools/build-guide.py /path/to/ClioPlay
# Review generated content before adopting a newer source revision.
#
import argparse, json, re, shutil
from pathlib import Path
p=argparse.ArgumentParser(); p.add_argument('headunit',type=Path); args=p.parse_args()
root=args.headunit/'src'; link=Path(__file__).resolve().parents[1]
if (root/'VERSION').read_text().strip() != '6.6.0':
 raise SystemExit('Expected the reviewed ClioPlay 6.6.0 source')
base='https://github.com/pxwel-dev/ClioPlay/blob/v6.6.0/src/'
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
add('start','Getting started and installation',base+'README.md',part(readme,'## Set up a card','## Behaviour'))
add('controls','Controls',base+'README.md#remote-and-console-controls',
    part(readme,'## Remote and console controls','#### Automatic driving zoom')+'\n\n'+
    part(readme,'### Naming keyboard and dialogs','## UI previews'))
add('behaviour','Map, display and hardware',base+'README.md',part(readme,'## Behaviour','## Physical console and temperature sources')+'\n\n'+part(readme,'## Physical console and temperature sources','## Remote and console controls')+'\n\n'+part(readme,'#### Automatic driving zoom and close-up street names','### MAP, trips and Bluetooth'))
add('navigate','Navigation and route preview',base+'README.md',part(readme,'### MAP, trips and Bluetooth','### GPS and Weather widgets')+'\n\n'+part(readme,'### Decimal-degree destinations','### Data compatibility')+'\n\n'+part(readme,'### Road guidance','## Settings'))
add('trips','Trips, itinerary and scenic drives',linkbase,
    part(lr,'## Plan and save a trip','**Places** also')+
    '\n\nReview the order before sending. Optimise rearranges intermediate stops, keeping the destination fixed. Reverse changes the order of the journey. The car calculates the roads between stops using its own map.')
add('places','Saved places, parking and recent drives',linkbase,
    part(lr,'**Places** also','## Sync with the car'))
add('bluetooth','Bluetooth, QR sync and offline use',linkbase,part(lr,'## Send your first destination','## Plan and save a trip')+'\n\n'+part(lr,'## Sync with the car','- **GPS date correction:**')+'\n'+part(lr,'- **Car → Sync from Car**','## Dashboard and driving controls')+'\n\n'+part(lr,'## What works offline','## Run locally')+'\n\n'+part(readme,'### Radio and Bluetooth source selection','### Decimal-degree destinations'))
intelligent=(root/'docs/intelligent-navigation.md').read_text()
add('intelligence','Intelligent Navigation 2.0',base+'docs/intelligent-navigation.md',part(intelligent,'## Getting started','## Reading Driving Insights in Link')+'\n\n'+part(intelligent,'The coverage line','## Privacy, storage and recovery'))
add('settings','Head-unit settings reference',base+'README.md',part(readme,'## Settings','### Naming keyboard and dialogs')+'\n\n'+part(readme,'## Settings controls'))
personal=(root/'docs/personalisation.md').read_text()
add('phone','Phone, hands-free calls and messages',base+'docs/personalisation.md#phone-settings',part(personal,'## Phone widget')+'\n\n'+part(personal,'## Phone settings','## Phone widget'))
add('appearance','Personalisation and themes',base+'docs/personalisation.md',part(personal,'Select Day and Night presets','## Compatibility'))
add('weather','Weather and GPS',base+'README.md#gps-and-weather-widgets',part(readme,'### GPS and Weather widgets','### Intelligent Navigation 2.0'))
add('phone-settings','Link settings and backups',linkbase,part(lr,'## Dashboard and driving controls','## Intelligent Navigation')+'''\n\n### App preferences\n- App theme: System, Dark or Light.\n- App language: choose the phone interface language.\n- Online map search & tiles: enable or disable online search, tiles and short-link resolution.\n- Backup & Restore: Export JSON or Import JSON. Backups include saved places, presets, car preferences and appearance library, not an SD-card image or the complete car learning files.\n- Share from Maps: follow the iOS shortcut or Android share-sheet setup in Settings.\n- ClioPlay v2.2 Compatibility: force a legacy timed window only for older compatible units; choose a 2, 3, 4, 5 or 8-second window. Timed sending is not confirmed receipt.\n\n### Car preferences\nThe Display, Dashboard, Personalisation, Navigation, Intelligent Navigation and System groups mirror supported packed car settings. Scan Sync from Car first, edit the desired settings, then choose Sync to Car. Reset restores the last scanned settings; Restore Full Profile to Car is a broader explicit transfer. Not every setting on the head unit can be changed from Link. Consult the Head-unit settings and Personalisation chapters for local-only controls.\n\n| Link setting | What it does |\n| --- | --- |\n| Day brightness / Night brightness | Adjust Day and Night backlight calibration separately (10–100%). |\n| Day contrast / Night contrast | Adjust Day and Night shadow correction separately (0–100%). |\n| Car theme | Auto, Day or Night. |\n| Solar dawn & dusk | Enable solar automatic schedule. |\n| Headlight night mode | Switch to Night when headlights are on. |\n| Day starts / Night starts | Set custom schedule times when not using solar. |\n| Map side / Map width | Align the map and choose Balanced or Wide. |\n| Journey | Display arrival time or time left. |\n| Frosted glass | Set glass strength. |\n| Motion | Smooth, Quick or Reduced. |\n| Now Playing | Widget or Status. |\n| Widgets | Select the dashboard widgets. |\n| Bluetooth calls | Enable call controls. |\n| Reverse knob | Invert console rotation. |\n| Motorway signs / Free-driving signs | Choose when to show signs. |\n| Sign duration / Advance warning | Set how long signs remain and how early to show guidance. |\n| Units | Auto, Metric (km) or Imperial (mi). |\n| Camera alerts | Off, Visual, Phone audio or Overspeed audio (matching the head unit). |\n| Navigation chimes | Off, Link only or All cues. |\n| Avoid motorways / Avoid tolls / Avoid ferries | Set route preferences; use installed compatible route metadata. |\n| Highway lane guidance | Show compatible highway sign and lane data. |\n| Learn driving history | Controls future recording and history-based assistance. Clear recorded history separately on the car. |\n| Navigation autonomy | Choose Manual, Assisted or Intelligent mode. |\n| Destination suggestions | Control learned destination invitations. |\n| Intelligent diversions | Control historical traffic and learned-route assistance. |\n| Automatic destinations | Allow Intelligent mode to start frequent destinations automatically when conditions qualify. |\n| Automatic diversions | Allow Intelligent mode to apply qualifying diversions automatically with undo. |\n| Automatic usual routes | Allow Intelligent mode to select qualifying usual routes automatically. |\n| Car language | Select the head-unit language. |\n| Shutdown trip summary | Show trip summary when powering off. |\n| Automatic clock | Use automatic GPS clock offset, or switch off to pick a manual Clock offset. |\n| Clock offset | Choose a manual UTC offset when Automatic clock is off. |\n| Fast wake | Suspend the head unit at ignition-off for faster restarts. |\n| Sleep timeout | Set how long Fast wake stays suspended (15m to 7d) before powering down fully. |\n| Debug log | Enable diagnostic logging; avoid sharing private data. |''')
add('history','History, GPS date and trip receipts',linkbase,part(lr,'When you first upgrade','The coverage line')+'\n\n'+part(lr,'Driving Insights reflects','With Adaptive weather')+'\n\n'+part(lr,'- **GPS date correction:**','- **Car → Sync from Car**'))
updates=(root/'docs/updating.md').read_text()
add('updates','Software updates and recovery',base+'docs/updating.md',
    part(updates,'## Bluetooth runtime updates from Link','### Maintainer procedure')+'\n\n'+
    part(updates,'## Desktop SD-card update','### Driving history after upgrading')+'\n\n'+part(updates,'### Preparing the desktop update','## For developers'))
add('troubleshooting','Troubleshooting and compatibility',base+'README.md',part((root/'docs/desktop-distribution.md').read_text(),'## Selecting an SD card or local installation folder','## Commands and storage')+'\n\n'+part(readme,'### Data compatibility','## Settings controls')+'''\n\n### Quick checks\n- Bluetooth: confirm pairing and Bluetooth audio/AVRCP support. Reopen Link and use Sync from Car while parked.\n- QR: allow camera access and hold the phone steady; the scanner assembles successive frames.\n- Routing: confirm installed map coverage and GPS fix; online map tiles do not install offline maps.\n- GPS rollover: use System → GPS date offset; then scan again.\n- Offline: load Link once online; online search, tiles and weather need a network.\n- Support: include firmware/Link version, reproducible steps and error messages; do not share private history or credentials.''')
add('privacy','Privacy, attribution and compatibility',base+'docs/intelligent-navigation.md',part(intelligent,'## Privacy, storage and recovery')+'\n\nClioPlay uses offline OpenStreetMap data. Link online features use OpenStreetMap search and tiles and Open-Meteo weather when enabled/available. Consult the project licence and third-party notices for attribution. This guide covers ClioPlay 6.6.0. Use Sync from Car to check which settings and updates your installation supports.')
(link/'guide-content.js').write_text('// Generated by tools/build-guide.py; reviewed English snapshot. Do not edit directly.\nexport const GUIDE_SOURCE = "ClioPlay v6.6.0 / ClioPlay Link v6.6.0";\nexport const GUIDE_CHAPTERS = '+json.dumps(chapters,ensure_ascii=False,indent=2)+';\n')

# Keep the offline guide in sync with the native Carminat recordings.
for clip in ('hands-free.gif', 'personalisation.gif', 'status-notifications.gif', 'startup-cabins.gif', 'bluetooth-update.gif',
             'dashboard-layout.gif', 'gps-weather.gif', 'tabs.gif', 'now-playing.gif', 'prompt.gif', 'motorway.gif', 'Sync.gif'):
    source = 'calls.gif' if clip == 'hands-free.gif' else clip
    shutil.copyfile(root/'docs/demo'/source, link/'demo'/clip)
