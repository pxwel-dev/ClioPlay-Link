"""Record the real Link tab and appearance controls with local sample data."""
import json
from pathlib import Path
from io import BytesIO
from urllib.parse import urlsplit
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
STOPS = [dict(name=name,lat=lat,lon=lon) for name,lat,lon in [
    ('MediaCityUK',53.4722,-2.299), ('Castlefield',53.474,-2.255),
    ('Manchester Museum',53.4666,-2.234), ('Heaton Park',53.535,-2.257)]]
VERSION = json.loads((ROOT/'release.json').read_text())['version']


def serve(route):
    url = urlsplit(route.request.url)
    path = (ROOT/(url.path.lstrip('/') or 'index.html')).resolve()
    if url.hostname == 'localhost' and path.is_relative_to(ROOT) and path.is_file():
        return route.fulfill(path=path)
    route.abort()


def main():
    frames, delays, errors = [], [], []
    with sync_playwright() as api:
        browser = api.chromium.launch()
        page = browser.new_page(viewport={'width':390,'height':844},device_scale_factor=2,
                                is_mobile=True,has_touch=True,service_workers='block',locale='en-GB')
        page.set_default_timeout(4000)
        page.on('pageerror',lambda error: errors.append(str(error)))
        page.route('**/*',serve)
        storage = {'clp-app-lang':'en','clp-app-theme':'dark','clp-online-enabled':'0',
                   'clioplay-link-dismissed-release':VERSION,'clp-trip-queue':json.dumps(STOPS),
                   'clp-saved-places':json.dumps(STOPS),
                   'clp-car-state':json.dumps(dict(version=VERSION,regionIso='GB',imperial=True))}
        page.add_init_script('for(const [k,v] of Object.entries('+json.dumps(storage)+'))localStorage.setItem(k,v)')
        page.goto('http://localhost/',wait_until='networkidle')

        def record(ms,anchor=None):
            if anchor:
                page.locator(anchor).evaluate("e=>window.scrollBy({top:e.getBoundingClientRect().top-76,behavior:'instant'})")
            page.wait_for_timeout(300)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            png = page.screenshot(animations='disabled')
            frames.append(Image.open(BytesIO(png)).convert('RGB').resize((390,844),Image.Resampling.LANCZOS))
            delays.append(ms)

        page.locator('#tripList').get_by_text('Castlefield',exact=True).wait_for()
        record(1800,'#tripCard')
        page.click('#navPlaces')
        record(1450)
        page.click('#navCar')
        record(1600)
        page.click('#navSettings')
        record(1600,'[data-cat=dashboard]')
        page.select_option('#prefMapRight','1')
        page.select_option('#prefDashMediaStatus','1')
        record(1250,'[data-cat=dashboard]')
        page.click('[data-cat=hud] summary')
        page.locator('#appearanceEditor .ap-switches').get_by_text('Day',exact=True).click()
        page.locator('#appearanceEditor').get_by_text('Clio Orange',exact=True).first.click()
        record(1600,'[data-cat=hud]')
        for mode in ('Night','Full map','Trips'):
            page.locator('#appearanceEditor .ap-switches').get_by_text(mode,exact=True).click()
            if mode == 'Night':
                page.locator('#appearanceEditor').get_by_text('Scenic Aqua',exact=True).first.click()
            record(1150,'[data-cat=hud]')
        page.click('#settingsTabPhone')
        page.select_option('#appThemeSelect','light')
        record(1200,'#settingsPanelPhone')
        page.click('#navGuide')
        record(1500)
        # Check the generated manual in the same isolated browser. This also
        # finds lost walkthroughs when a source heading has been renamed.
        page.fill('#guideSearch','Route Intel')
        assert page.is_visible('#guide-controls')
        page.fill('#guideSearch','')
        chapters = page.locator('#guideChapters .guide-chapter')
        assert chapters.count() == 17
        chapters.evaluate_all('nodes=>nodes.forEach(node=>node.open=true)')
        page.wait_for_function("document.querySelectorAll('.guide-body').length===17")
        clips = page.locator('.guide-body details')
        assert clips.count() == 12, clips.count()
        clips.evaluate_all('nodes=>nodes.forEach(node=>node.open=true)')
        page.wait_for_function("""() => {
          const images = Array.from(document.querySelectorAll('.guide-body img'));
          return images.length===12 && images.every(im=>im.complete && im.naturalWidth===480 && im.naturalHeight===272);
        }""")
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        chapters.evaluate_all('nodes=>nodes.forEach(node=>node.open=node.id==="guide-appearance")')
        shot = page.locator('#guide-appearance details').filter(has_text='Five startups')
        shot.locator('img').wait_for(state='visible')
        record(1750, '#guide-appearance details:has(img[src*="startup-cabins"])')
        browser.close()
    assert not errors,errors
    target = ROOT/'demo/clioplay-link-tour.gif'
    frames[0].save(target,save_all=True,append_images=frames[1:],duration=delays,loop=0,optimize=True)
    with Image.open(target) as gif:
        assert gif.n_frames == len(frames)
    print(target.name,len(frames),sum(delays))


if __name__=='__main__':
    main()
