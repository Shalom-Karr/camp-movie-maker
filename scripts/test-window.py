"""Drives the real app window: load a folder, move, drag, undo, sound, own title block, music, play, make the movie. Run after a build.
python scripts/test-window.py [path to exe] [--shots FOLDER]"""
import json, os, pathlib, shutil, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright
R = pathlib.Path(__file__).resolve().parent.parent / 'src-tauri'; a = sys.argv[1:]
shots = pathlib.Path(a.pop(a.index('--shots') + 1)) if '--shots' in a else None; a = [x for x in a if x != '--shots']
exe = pathlib.Path(a[0]) if a else R / 'target/release/camp-movie-maker.exe'; ff = R / 'resources/ffmpeg.exe'
T = pathlib.Path(tempfile.mkdtemp(prefix='cmm-window-')); V = T / 'in'; (V / '7.6.2026').mkdir(parents=True)
def make(f, hz, secs=3): subprocess.run([ff, '-y', '-v', 'error', '-f', 'lavfi', '-i', f'testsrc2=s=1280x720:r=30:d={secs}', '-f', 'lavfi', '-i', f'sine=f={hz}:d={secs}', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', V / f], check=True)
for f, hz in (('7.6.2026/final.mp4', 300), ('freeze pop.mp4', 500), ("Highlights.mp4", 400), ('Favorite part.mp4', 600), ('7.6.2026/PXL_1.mp4', 100)): make(f, hz)
subprocess.run([ff, '-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=f=200:d=9', T / 'song.wav'], check=True)
env = {**os.environ, 'CAMP_MOVIE_DATA': str(T / 'data'), 'WEBVIEW2_USER_DATA_FOLDER': str(T / 'web'), 'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS': '--remote-debugging-port=9377 --autoplay-policy=no-user-gesture-required'}
app = subprocess.Popen([exe], env=env); problems = []
def check(what, ok): print('ok  ' if ok else 'FAIL', what, flush=True); ok or problems.append(what)
try:
    with sync_playwright() as p:
        for _ in range(60):
            try: b = p.chromium.connect_over_cdp('http://127.0.0.1:9377'); break
            except Exception: time.sleep(0.5)
        pg = b.contexts[0].pages[0]; pg.set_default_timeout(20000); pg.on('pageerror', lambda e: problems.append(f'page error {e}')); pg.on('console', lambda m: m.type == 'error' and problems.append('console: ' + m.text))
        def until(js, secs=60):   # the page's own security rules block Playwright's wait_for_function
            end = time.time() + secs
            def yes():
                try: return pg.evaluate(js)
                except Exception as e:
                    if 'context was destroyed' in str(e) or 'is not defined' in str(e): return False   # page still loading
                    raise
            while not yes():
                if time.time() > end: raise TimeoutError(js)
                time.sleep(0.2)
        def drag(a, b):
            pg.locator(a).scroll_into_view_if_needed(); m = pg.locator(a).bounding_box(); pg.mouse.move(m['x'] + 40, m['y'] + 60); pg.mouse.down(); pg.mouse.move(m['x'] + 20, m['y'] + 50, steps=3)
            m = pg.locator(b).bounding_box(); pg.mouse.move(m['x'] + 8, m['y'] + 60, steps=8); pg.mouse.up()
        names = lambda: pg.eval_on_selector_all('.tile .name', 'e => e.map(x => x.textContent)')
        shot = lambda n: shots and (shots.mkdir(exist_ok=True), pg.screenshot(path=shots / f'{n}.png'))
        until("document.querySelectorAll('#blockGrid .card').length === 28"); shot('1-empty')
        check('starts empty', not names() and pg.locator('#export').is_disabled())
        pg.evaluate('f => { loadFolder(f) }', str(V)); pg.wait_for_selector('#msg[open]', timeout=60000); shot('2-notes'); pg.click('#msg .yes')
        start = ['Highlights', 'WEEK 1', 'MONDAY DRAWSTRING', 'final', 'WEEK 2', 'FRIDAY FREEZEPOP', 'freeze pop', 'Favorite part', 'CAMP BOUNCE 2026 WE MISS YOU!']
        check('camp order', names() == start)
        pg.click('.tile >> nth=3'); check('silent by default', 'Turn sound on' in pg.inner_text('#sound')); pg.click('#sound'); check('sound on', 'Turn sound off' in pg.inner_text('#sound')); pg.click('#undo')
        pg.click('.tile >> nth=3'); pg.click('#left'); check('move earlier', names()[2] == 'final'); pg.click('#undo'); check('undo', names() == start); pg.click('#redo'); check('redo', names()[2] == 'final'); pg.click('#undo')
        drag('.tile >> nth=0', '.tile >> nth=2'); shot('2-dragged'); check('drag to a new place', names()[:3] == ['WEEK 1', 'Highlights', 'MONDAY DRAWSTRING']); pg.click('#undo')
        drag('.tile >> nth=8', '.tile >> nth=0'); check('drag last to first', names()[0].startswith('CAMP BOUNCE')); pg.click('#undo')
        pg.click('.tile >> nth=1'); pg.keyboard.press('Delete'); check('delete key', len(names()) == 8); pg.click('#undo')
        pg.click('.tile >> nth=0'); pg.click('[data-tab=blocks]'); pg.fill('#top', "Mom's"); pg.fill('#big', 'Test: block?'); shot('3-block'); pg.click('#blockForm button'); until("document.querySelectorAll('.tile').length === 10")
        check('own title block', names()[1] == "MOM'S TEST: BLOCK?"); pg.click('#edit'); pg.fill('#big', 'Hello'); pg.click('#blockForm button'); until("[...document.querySelectorAll('.tile .name')].some(e => e.textContent === \"MOM'S HELLO\")"); check('change its words', len(names()) == 10)
        pg.click('[data-tab=music]'); pg.evaluate('p => { addSongs(p) }', [str(T / 'song.wav')]); pg.wait_for_selector('.song'); shot('4-music')
        pg.click('[data-tab=videos]'); pg.click('.tile >> nth=0'); pg.click('#play'); time.sleep(4.5); st = pg.evaluate('({at, playing, err: video.error && video.error.message, song: song.currentTime, songErr: song.error && song.error.message})'); shot('5-playing'); pg.click('#play')
        check(f'plays on into the next tile with music {st}', st['at'] >= 1 and st['playing'] and not st['err'] and st['song'] > 2)
        until("[...document.querySelectorAll('.tile .pic')].every(e => e.style.backgroundImage)"); check('pictures on every tile', True)
        for w, h in ((1366, 768), (980, 640)):
            pg.set_viewport_size({'width': w, 'height': h}); time.sleep(0.3); shot(f'6-{w}'); check(f'fits {w}x{h}', pg.evaluate('document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight'))
        time.sleep(0.6); now = names(); pg.click('.tile >> nth=0'); pg.click('#remove'); time.sleep(0.6); pg.click('#remove'); time.sleep(0.6); pg.click('#history'); pg.wait_for_selector('#historyBox[open]'); shot('6-history')
        rows = pg.eval_on_selector_all('.version b', 'e => e.map(x => x.textContent)'); check(f'version history lists each change {rows[:3]}', rows[0].startswith('Removed ') and rows[1] == 'Removed Highlights' and 'Picked the folder in' in rows and pg.inner_text('#versions h2 >> nth=0') == 'Today')
        pg.click('.version >> nth=2 >> button'); until(f"document.querySelectorAll('.tile').length === {len(now)}"); check('go back to an earlier time', names() == now); time.sleep(0.6); pg.click('#undo'); check('undo going back', len(names()) == len(now) - 2); pg.click('#redo'); check('redo it', names() == now)
        pg.evaluate('f => { S.folder = f }', str(T / 'out')); pg.click('#export'); pg.fill('#movieName', 'Window test'); shot('7-export'); pg.click('#go'); pg.wait_for_selector('#stop'); time.sleep(1); pg.click('#stop'); pg.wait_for_selector('#msg[open]'); check('stop', pg.inner_text('#msg h1') == 'Stopped'); pg.click('#msg .yes')
        pg.click('#export'); pg.click('#go'); pg.wait_for_selector('#watch', timeout=120000, state='visible'); shot('8-done'); f = pathlib.Path(pg.inner_text('#doneWhere')); pg.click('#done .close')
        want = pg.evaluate('total()'); got = pg.evaluate("async p => (await call('read_videos', { paths: [p] }))[0].dur", str(f)); check(f'movie made: {f.name} {got:.1f}s, expected {want:.1f}s', f.exists() and abs(got - want) < 0.5)
        check('music and no-music copies', sorted(x.name for x in (T / 'out').glob('*.*')) == ['Window test (music only).m4a', 'Window test (no music).mp4', 'Window test.mp4'])
        work = T / 'out/working files'; (work / 'my own file.txt').write_text('keep'); movies = sorted((T / 'out').glob('*.*')); check('leftovers exist', len(list(work.iterdir())) > 10)
        pg.click('#space'); pg.wait_for_selector('#spaceBox[open]'); off = pg.is_disabled('#spaceGo'); pg.fill('#spaceWord', 'clea'); off = off and pg.is_disabled('#spaceGo'); pg.keyboard.press('Enter'); check('nothing is cleared without the word', off and len(list(work.iterdir())) > 10)
        pg.fill('#spaceWord', 'clear'); shot('9-space'); pg.click('#spaceGo'); pg.wait_for_selector('#msg[open]'); check('clear says ' + pg.inner_text('#msg div >> nth=0'), pg.inner_text('#msg h1') == 'Space cleared'); pg.click('#msg .yes')
        check('only leftovers are gone', [x.name for x in work.iterdir()] == ['my own file.txt'] and sorted((T / 'out').glob('*.*')) == movies and all((V / x).exists() for x in ('Highlights.mp4', 'freeze pop.mp4')))
        time.sleep(0.6); n = names(); pg.reload(); until(f"document.querySelectorAll('.tile').length === {len(n)}"); check('list is still there after a restart', names() == n)
finally:
    app.terminate(); app.wait(); time.sleep(1); shutil.rmtree(T, ignore_errors=True)
print('ALL GOOD' if not problems else 'PROBLEMS: ' + '; '.join(problems)); sys.exit(bool(problems))
