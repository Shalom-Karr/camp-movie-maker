"""Drives the real app window. Run after a build. Two parts run side by side:
simple: setup file, load a folder, move, drag, undo, sound, own title block, music, play, make the movie, versions, free up space.
detailed: no setup file, cut, trim, many clips at once, speed, transitions, make the movie.
python scripts/test-window.py [path to exe] [--shots FOLDER] [--part simple|detailed]"""
import json, os, pathlib, shutil, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright
sys.stdout.reconfigure(encoding='utf-8'); R = pathlib.Path(__file__).resolve().parent.parent / 'src-tauri'; a = sys.argv[1:]
shots = pathlib.Path(a.pop(a.index('--shots') + 1)) if '--shots' in a else None; a = [x for x in a if x != '--shots']
part = a.pop(a.index('--part') + 1) if '--part' in a else None; a = [x for x in a if x != '--part']
if not part:
    both = [subprocess.Popen([sys.executable, *sys.argv, '--part', x], stdin=subprocess.DEVNULL) for x in ('simple', 'detailed')]; sys.exit(max(p.wait() for p in both))
port = 9377 if part == 'simple' else 9378
exe = pathlib.Path(a[0]) if a else R / 'target/release/camp-movie-maker.exe'; ff = R / 'resources/ffmpeg.exe'
T = pathlib.Path(tempfile.mkdtemp(prefix='cmm-window-')); V = T / 'in'; (V / '7.6.2026').mkdir(parents=True)
def make(f, hz, secs=3): subprocess.run([ff, '-y', '-v', 'error', '-f', 'lavfi', '-i', f'testsrc2=s=1280x720:r=30:d={secs}', '-f', 'lavfi', '-i', f'sine=f={hz}:d={secs}', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', V / f], check=True)
for f, hz in (('7.6.2026/final.mp4', 300), ('freeze pop.mp4', 500), ("Highlights.mp4", 400), ('Favorite part.mp4', 600), ('7.6.2026/PXL_1.mp4', 100)): make(f, hz)
subprocess.run([ff, '-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=f=200:d=9', T / 'song.wav'], check=True)
env = {**os.environ, 'CAMP_MOVIE_DATA': str(T / 'data'), 'WEBVIEW2_USER_DATA_FOLDER': str(T / 'web'), 'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS': '--remote-debugging-port=' + str(port) + ' --autoplay-policy=no-user-gesture-required --disable-features=CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding'}
app = subprocess.Popen([exe], env=env); problems = []
def check(what, ok): print(part, 'ok  ' if ok else 'FAIL', what, flush=True); ok or problems.append(what)
try:
    with sync_playwright() as p:
        for _ in range(60):
            try: b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{port}'); break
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
        shot = lambda n: shots and (shots.mkdir(parents=True, exist_ok=True), pg.screenshot(path=shots / f'{part}-{n}.png'))
        until('document.body && document.body.dataset.ready')
        if part == 'simple':
            shot('1-empty'); check('starts empty, with no camp built in', not names() and pg.locator('#export').is_disabled() and pg.locator('#blockGrid .card').count() == 0 and pg.evaluate('S.name') == 'My movie')
            (T / 'bad.json').write_text('{"name": "x"}'); pg.evaluate('f => { useSetup(f) }', str(T / 'bad.json')); pg.wait_for_selector('#msg[open]'); check('a wrong setup file is refused', 'not a setup file' in pg.inner_text('#msg div >> nth=0') and pg.evaluate('S.setup') is None); pg.click('#msg .yes')
            pg.evaluate('f => { useSetup(f) }', str(R.parent / 'setups/camp-bounce-2026.json')); pg.wait_for_selector('#msg[open]'); shot('1-setup'); check('setup file: ' + pg.inner_text('#msg h1'), '22 days' in pg.inner_text('#msg h1') and pg.evaluate('S.name') == 'Camp Bounce 2026'); pg.click('#msg .yes'); check('its title blocks are offered', pg.locator('#blockGrid .card').count() == 28)
            pg.evaluate('f => { loadFolder(f) }', str(V)); pg.wait_for_selector('#msg[open]', timeout=60000); shot('2-notes'); pg.click('#msg .yes')
            start = ['Highlights', 'WEEK 1', 'MONDAY DRAWSTRING', 'final', 'WEEK 2', 'FRIDAY FREEZEPOP', 'freeze pop', 'Favorite part', 'CAMP BOUNCE 2026 WE MISS YOU!']
            check('camp order', names() == start)
            pg.click('.tile >> nth=3'); check('silent by default', 'Turn sound on' in pg.inner_text('#sound')); pg.click('#sound'); check('sound on', 'Turn sound off' in pg.inner_text('#sound')); pg.click('#undo')
            pg.click('.tile >> nth=3'); pg.click('#left'); check('move earlier', names()[2] == 'final'); pg.click('#undo'); check('undo', names() == start); pg.click('#redo'); check('redo', names()[2] == 'final'); pg.click('#undo')
            drag('.tile >> nth=0', '.tile >> nth=2'); shot('2-dragged'); check('drag to a new place', names()[:3] == ['WEEK 1', 'Highlights', 'MONDAY DRAWSTRING']); pg.click('#undo')
            drag('.tile >> nth=8', '.tile >> nth=0'); check('drag last to first', names()[0].startswith('CAMP BOUNCE')); pg.click('#undo')
            pg.click('.tile >> nth=1', button='right'); shot('2-menu'); pg.click('#menu >> text=Move later'); check('right click in simple mode', names()[2] == 'WEEK 1'); pg.click('#undo')
            pg.click('.tile >> nth=1'); pg.keyboard.press('Delete'); check('delete key', len(names()) == 8); pg.click('#undo')
            pg.click('.tile >> nth=0'); pg.click('[data-tab=blocks]'); pg.fill('#top', "Mom's"); pg.fill('#big', 'Test: block?'); shot('3-block'); pg.click('#blockForm button'); until("document.querySelectorAll('.tile').length === 10")
            check('own title block', names()[1] == "MOM'S TEST: BLOCK?"); pg.click('#edit'); pg.fill('#big', 'Hello'); pg.click('#blockForm button'); until("[...document.querySelectorAll('.tile .name')].some(e => e.textContent === \"MOM'S HELLO\")"); check('change its words', len(names()) == 10)
            pg.click('[data-tab=music]'); pg.evaluate('p => { addSongs(p) }', [str(T / 'song.wav')]); pg.wait_for_selector('.song'); shot('4-music')
            pg.click('[data-tab=videos]'); pg.click('.tile >> nth=0'); pg.click('#play'); time.sleep(4.5); st = pg.evaluate('({at, playing, err: video.error && video.error.message, song: song.currentTime, songErr: song.error && song.error.message})'); shot('5-playing'); pg.click('#play')
            check(f'plays on into the next tile with music {st}', st['at'] >= 1 and st['playing'] and not st['err'] and st['song'] > 2)
            until("[...document.querySelectorAll('.tile .pic')].every(e => e.style.backgroundImage)"); check('pictures on every tile', True)
            for w, h in ((1366, 768), (980, 640)):
                pg.set_viewport_size({'width': w, 'height': h}); time.sleep(0.3); shot(f'6-{w}'); check(f'fits {w}x{h}', pg.evaluate('document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight'))
            pg.set_viewport_size({'width': 1366, 'height': 768})
            pg.evaluate("window.went = 0; offer({ version: '9.9.9', body: 'Much better', downloadAndInstall: async f => { f({ event: 'Started', data: { contentLength: 10 } }); f({ event: 'Progress', data: { chunkLength: 5 } }); window.went++; throw 'no internet' } }, '1.0.0')"); shot('6-update'); check('a new version pops up and offers to save', 'Version 9.9.9' in pg.inner_text('#newText') and pg.inner_text('#newSave').strip() == 'Save and update' and pg.is_visible('#newNow'))
            pg.click('#newLater'); check('Later closes it', pg.is_hidden('#newBox')); pg.evaluate("offer({ version: '9.9.9', downloadAndInstall: async () => { window.went++; throw 'no internet' } }, '1.0.0')"); pg.click('#newNow'); pg.wait_for_selector('#msg[open]'); check('a failed update says so', pg.evaluate('went') == 1 and 'still have version 1.0.0' in pg.inner_text('#msg div >> nth=0')); pg.click('#msg .yes')
            sent = []; ok = [False]; pg.route('https://video-tool.shalomkarr.com/**', lambda r: (sent.append(r.request.post_data), r.fulfill(status=200, headers={'access-control-allow-origin': '*'}, json={'ok': True}) if ok[0] else r.abort()) if r.request.method == 'POST' else r.fulfill(status=204, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type'}))
            pg.click('#tell'); pg.fill('#tellText', 'More stars please'); shot('6-feedback'); pg.click('#tellGo'); until("$('tellSaid').textContent.includes('internet')"); check('feedback without internet keeps the message', pg.input_value('#tellText') == 'More stars please'); problems[:] = [x for x in problems if 'ERR_FAILED' not in x]
            ok[0] = True; pg.click('#tellGo'); pg.wait_for_selector('#msg[open]'); f = json.loads(sent[-1]); check(f'feedback is sent {f}', f['text'] == 'More stars please' and f['kind'] == 'idea' and f['version'].count('.') == 2 and set(f) == {'kind', 'text', 'contact', 'version'}); pg.click('#msg .yes')
            time.sleep(0.6); now = names(); pg.click('.tile >> nth=0'); pg.click('#remove'); time.sleep(0.6); pg.click('#remove'); time.sleep(0.6); pg.click('#history'); pg.wait_for_selector('#historyBox[open]'); shot('6-history')
            rows = pg.eval_on_selector_all('.version b', 'e => e.map(x => x.textContent)'); check(f'version history lists each change {rows[:3]}', rows[0].startswith('Removed ') and rows[1] == 'Removed Highlights' and 'Picked the folder in' in rows and pg.inner_text('#versions h2 >> nth=0') == 'Today')
            pg.click('.version >> nth=2 >> button'); until(f"document.querySelectorAll('.tile').length === {len(now)}"); check('go back to an earlier time', names() == now); time.sleep(0.6); pg.click('#undo'); check('undo going back', len(names()) == len(now) - 2); pg.click('#redo'); check('redo it', names() == now)
            pg.evaluate('f => { S.folder = f }', str(T / 'out')); pg.click('#export'); pg.fill('#movieName', 'Window test'); shot('7-export'); pg.click('#go'); pg.wait_for_selector('#stop'); time.sleep(1); pg.click('#stop'); pg.wait_for_selector('#msg[open]'); check('stop', pg.inner_text('#msg h1') == 'Stopped'); pg.click('#msg .yes')
            pg.click('#export'); pg.click('#go'); pg.wait_for_selector('#watch', timeout=120000, state='visible'); shot('8-done'); f = pathlib.Path(pg.inner_text('#doneWhere')); pg.click('#done .close')
            want = pg.evaluate('total()'); got = pg.evaluate("async p => (await call('read_videos', { paths: [p], sound: true }))[0].dur", str(f)); check(f'movie made: {f.name} {got:.1f}s, expected {want:.1f}s', f.exists() and abs(got - want) < 0.5)
            check('music and no-music copies', sorted(x.name for x in (T / 'out').glob('*.*')) == ['Window test (music only).m4a', 'Window test (no music).mp4', 'Window test.mp4'])
            work = T / 'out/working files'; (work / 'my own file.txt').write_text('keep'); movies = sorted((T / 'out').glob('*.*')); check('leftovers exist', len(list(work.iterdir())) > 10)
            pg.click('#file'); shot('8-file'); pg.click('#menu >> text=Free up space'); pg.wait_for_selector('#spaceBox[open]'); off = pg.is_disabled('#spaceGo'); pg.fill('#spaceWord', 'clea'); off = off and pg.is_disabled('#spaceGo'); pg.keyboard.press('Enter'); check('nothing is cleared without the word', off and len(list(work.iterdir())) > 10)
            pg.fill('#spaceWord', 'clear'); shot('9-space'); pg.click('#spaceGo'); pg.wait_for_selector('#msg[open]'); check('clear says ' + pg.inner_text('#msg div >> nth=0'), pg.inner_text('#msg h1') == 'Space cleared'); pg.click('#msg .yes')
            check('only leftovers are gone', [x.name for x in work.iterdir()] == ['my own file.txt'] and sorted((T / 'out').glob('*.*')) == movies and all((V / x).exists() for x in ('Highlights.mp4', 'freeze pop.mp4')))
            gone = pg.evaluate("S.items.find(i => i.main === 'WEEK 1').path"); pathlib.Path(gone).unlink()
            time.sleep(0.6); n = names(); pg.reload(); until(f"document.querySelectorAll('.tile').length === {len(n)}"); check('list is still there after a restart', names() == n); until('document.body.dataset.ready'); check('a missing title block is drawn again', pathlib.Path(gone).exists() and not pg.locator('#msg[open]').count())
        else:
            pg.evaluate('f => { loadFolder(f) }', str(V)); until("document.querySelectorAll('.tile').length === 5")
            check('without a setup: by name, own sound, no blocks', sorted(names()) == ['Favorite part', 'Highlights', 'PXL_1', 'final', 'freeze pop'] and pg.evaluate('S.items.every(i => i.sound)'))
            pg.evaluate('p => { addSongs(p) }', [str(T / 'song.wav')]); until('S.songs.length === 1'); pg.click('#detailedMode'); pg.click('[data-tab=joins]'); shot('1-start'); check('detailed mode', pg.is_visible('#cut') and pg.is_visible('#propsBox') and pg.locator('.trim.end').first.is_visible())
            L = lambda: round(pg.evaluate('total()'), 2); durs = lambda: pg.evaluate('S.items.map(i => +i.dur.toFixed(2))'); z = lambda: pg.evaluate('zoom')
            def at(n, secs, **k): m = pg.locator('.tile').nth(n).bounding_box(); pg.mouse.click(m['x'] + secs * z(), m['y'] + 45, **k)
            check('15 seconds long', L() == 15.0); at(1, 1.0); check('a click puts the line there', abs(pg.evaluate('here()') - 4) < 0.1); pg.click('#cut')
            d = durs(); check(f'cut in two {d}', len(d) == 6 and abs(d[1] - 1) < 0.1 and abs(d[1] + d[2] - 3) < 0.01 and L() == 15.0 and pg.evaluate("[at, sel, S.items[2].edit.join]") == [2, 2, 'cut'])
            pg.click('#undo'); check('undo the cut', len(names()) == 5 and L() == 15.0); pg.click('#redo'); check('redo the cut', len(names()) == 6)
            at(1, 0.5); pg.click('#play'); time.sleep(1.4); s = pg.evaluate('({at, t: local(), err: video.error && video.error.message, sel})'); pg.click('#play'); check(f'plays through the cut {s}', s['at'] == 2 and s['t'] > 0.2 and not s['err'] and s['sel'] == 1)
            at(2, 1.0); pg.click('#after'); check('remove after the line', abs(durs()[2] - 1) < 0.1); at(0, 1.0); pg.keyboard.press('ArrowRight'); pg.click('#before'); check(f'remove before the line {durs()}', abs(durs()[0] - 1.96) < 0.1); pg.click('#undo'); pg.click('#undo'); check('undo both', L() == 15.0)
            at(3, 1.0); m = pg.locator('.tile >> nth=3').bounding_box(); y = m['y'] + 60; pg.mouse.move(m['x'] + m['width'] - 4, y); pg.mouse.down(); pg.mouse.move(m['x'] + m['width'] - 4 - z(), y, steps=6); pg.mouse.up(); check(f'drag an edge {durs()}', abs(durs()[3] - 2) < 0.1 and len(names()) == 6)
            m = pg.locator('.tile >> nth=3').bounding_box(); pg.mouse.move(m['x'] + m['width'] - 4, y); pg.mouse.down(); pg.mouse.move(m['x'] + m['width'] + 9 * z(), y, steps=6); pg.mouse.up(); check(f'and back, never past the end of the video {durs()}', durs()[3] == 3.0)
            at(0, 1.0); pg.locator('.tile >> nth=2 >> .tick').click(); pg.locator('.tile >> nth=4').click(modifiers=['Control'], position={'x': 30, 'y': 80}); check('choose three', pg.evaluate('[...picked].sort()') == [0, 2, 4] and '(3)' in pg.inner_text('#sound')); shot('2-three')
            pg.click('#sound'); check('sound off for all three', pg.evaluate('S.items.map(i => i.sound)') == [False, True, False, True, False, True])
            n = names(); drag('.tile >> nth=0', '.tile >> nth=5'); check('drag all three together', pg.evaluate('S.items.map(i => i.sound)') == [True, True, False, False, False, True] and pg.evaluate('[...picked].sort()') == [2, 3, 4]); pg.click('#undo'); check('undo that', names() == n)
            pg.click('.tile >> nth=1', position={'x': 20, 'y': 80}); pg.locator('.tile >> nth=3').click(modifiers=['Shift'], position={'x': 30, 'y': 80}); check('shift chooses a row', pg.evaluate('[...picked].sort()') == [1, 2, 3]); pg.keyboard.press('Control+a'); check('choose all', pg.evaluate('picked.size') == 6)
            pg.locator('.tile >> nth=5').click(position={'x': 30, 'y': 80}); pg.select_option('#speed', '2'); check('twice as fast', durs()[5] == 1.5 and abs(L() - 13.5) < 0.03); pg.fill('#bright', '150'); pg.click('#turn'); e = pg.evaluate('S.items[5].edit'); check(f'brighter and turned {e}', (e['bright'], e['turn'], e['speed']) == (1.5, 90, 2)); shot('3-changed')
            pg.click('#reset'); check('back to normal', pg.evaluate('S.items[5].edit.turn') == 0 and L() == 15.0); pg.click('#undo')
            pg.click('[data-join=fade]'); check('blend makes it one overlap shorter', L() == 12.76 or abs(L() - 12.75) < 0.03); pg.evaluate('seekTo(plan[5].at + plan[5].mix / 2)'); time.sleep(0.6); o = pg.evaluate('[+layer(spare).style.opacity, layer(spare).style.visibility]'); check(f'blend is shown {o}', 0.3 < o[0] < 0.7 and o[1] == 'visible'); shot('4-blend')
            pg.keyboard.press('Control+a'); pg.click('[data-join=wipeleft]'); check('transition on all but the first', pg.evaluate("S.items.map(i => (i.edit || {}).join || '')") == [''] + ['wipeleft'] * 5); pg.evaluate('seekTo(1.5)'); pg.click('#play'); time.sleep(2.2); s = pg.evaluate('({at, playing, h: here(), song: song.currentTime})'); shot('5-playing'); pg.click('#play'); check(f'plays through a transition {s}', s['at'] >= 1 and s['playing'] and 2.8 < s['h'] < 4.6 and s['song'] > 2)
            cap = lambda k: pg.evaluate("k => S.items.map(i => i.edit && i.edit.caption ? i.edit.caption[k] : null)", k); pg.click('[data-tab=words]')
            pg.locator('.tile >> nth=0').click(position={'x': 40, 'y': 80}); pg.click('#wordText'); pg.keyboard.type('Water day'); check('typing goes on the clip, S and space are just letters', cap('text') == ['Water day'] + [None] * 5 and len(names()) == 6); pg.click('#undo'); check('one undo for all of it', cap('text') == [None] * 6); pg.click('#redo')
            ink = lambda x, y: pg.evaluate("([x, y]) => { const c = layer(video).querySelector('.ink'), d = c.getContext('2d').getImageData(x * c.width / 3, y * c.height / 3, c.width / 3, c.height / 3).data; return d.some((v, n) => n % 4 === 3 && v) }", [x, y])
            check('shown at the bottom', ink(1, 2) and not ink(1, 0)); pg.click('[data-place="top left"]'); check('moved to the top left', ink(0, 0) and not ink(1, 2)); pg.click('.tile >> nth=3', position={'x': 60, 'y': 80}); s = pg.evaluate("[$('wordText').value, [...picked], document.activeElement.className, typing]"); check(f'the next clip is free for its own words {s}', s[0] == ''); pg.click('#wordText'); pg.keyboard.type('Second'); check('new words start with the last look', cap('place')[3] == 'top left')
            pg.select_option('#wordFont', 'Georgia'); check('one at a time', cap('font') == ['Impact', None, None, 'Georgia', None, None]); pg.click('#wordAll'); pg.select_option('#wordFont', 'Verdana'); pg.fill('#wordSize', '15'); pg.click('[data-place="middle center"]'); check('all at once', [cap(k) for k in ('font', 'size', 'place')] == [[v, None, None, v, None, None] for v in ('Verdana', 15, 'middle center')] and cap('text')[0] == 'Water day'); shot('6-words')
            pg.click('#wordOne'); pg.fill('#wordSize', '8'); check('and one again', cap('size') == [15, None, None, 8, None, None]); pg.click('#wordMatch'); check('make all look like this one', cap('size') == [8, None, None, 8, None, None]); pg.keyboard.press('Control+a'); pg.evaluate("document.activeElement.blur()"); pg.click('#all'); pg.click('#wordText'); pg.keyboard.press('Control+a'); pg.keyboard.type('Camp'); check('same words on every clip', cap('text') == ['Camp'] * 6); pg.click('#undo'); check('undo that', cap('text')[1] is None and cap('text')[0] == 'Water day')
            ed_ = lambda k: pg.evaluate("k => S.items.map(i => edit(i)[k])", k); pg.click('[data-tab=elements]'); pg.locator('.tile >> nth=0').click(position={'x': 40, 'y': 80}); pg.click('#bitGrid button >> nth=0'); b1 = ed_('bits')[0]; m = pg.locator('#frame').bounding_box(); X = lambda x, y: (m['x'] + m['width'] * x, m['y'] + m['height'] * y)
            pg.mouse.move(*X(.5, .5)); pg.mouse.down(); pg.mouse.move(*X(.2, .3), steps=5); pg.mouse.up(); b2 = ed_('bits')[0][0]; check(f'an element is added and dragged {b2}', b1[0]['what'] == '⭐' and abs(b2['x'] - .2) < .01 and abs(b2['y'] - .3) < .01)
            logo = T / 'logo.png'; subprocess.run([ff, '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=magenta:s=200x100', '-frames:v', '1', logo], check=True); pg.evaluate('f => addBit(f)', str(logo)); pg.fill('#bitSize', '40'); pg.select_option('#bitMove', 'bounce'); time.sleep(.5)
            seen = pg.evaluate("[...layer(video).querySelector('.bits').getContext('2d').getImageData(717, 403, 1, 1).data]"); check(f'own picture shows {seen}', seen[0] > 240 and seen[1] < 20 and seen[2] > 240 and ed_('bits')[0][1]['size'] == 40 and ed_('bitsMove')[0] == 'bounce'); shot('6-elements'); pg.click('#bitOff'); check('remove one element', len(ed_('bits')[0]) == 1); pg.click('#undo')
            pg.click('[data-tab=motion]'); pg.keyboard.press('Control+a'); pg.click('[data-motion=in]'); check('motion on all', ed_('motion') == ['in'] * 6); shot('6-motion'); pg.click('#undo'); pg.locator('.tile >> nth=0').click(position={'x': 40, 'y': 80}); pg.click('[data-motion=in]'); check('motion on one', ed_('motion') == ['in'] + [''] * 5)
            was = sum(durs()); n = names(); pg.locator('.tile >> nth=3').click(button='right', position={'x': 1.0 * z(), 'y': 80}); shot('6-menu'); check('right click chooses the clip and moves the line', pg.is_visible('#menu') and pg.evaluate('[sel, at]') == [3, 3]); pg.click('#menu >> text=Cut here'); check(f'cut from the menu {durs()}', len(names()) == 7 and abs(durs()[3] - 1) < 0.1 and pg.is_hidden('#menu') and abs(sum(durs()) - was) < 0.03); pg.click('#undo')
            pg.locator('.tile >> nth=1').click(button='right', position={'x': 20, 'y': 80}); pg.click('#menu >> text=Copy'); pg.locator('.tile >> nth=5').click(button='right', position={'x': 20, 'y': 80}); pg.click('#menu >> text=Paste after it'); check('copy and paste', names() == n + [n[1]]); pg.keyboard.press('Control+z'); check('undo the paste', names() == n)
            pg.locator('.tile >> nth=2').click(button='right', position={'x': 20, 'y': 80}); pg.keyboard.press('Escape'); check('Esc closes the menu', pg.is_hidden('#menu')); pg.click('[data-tab=words]')
            for w, h in ((1366, 768), (980, 640)):
                pg.set_viewport_size({'width': w, 'height': h}); time.sleep(0.3); shot(f'6-{w}'); check(f'fits {w}x{h}', pg.evaluate("document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight && document.querySelector('.tools').scrollWidth <= document.querySelector('.tools').clientWidth && document.querySelector('header').scrollWidth <= innerWidth"))
            pg.set_viewport_size({'width': 1366, 'height': 768})
            want = L(); pg.evaluate('f => { S.folder = f }', str(T / 'out')); pg.click('#export'); pg.fill('#movieName', 'Detail'); pg.click('#go'); pg.wait_for_selector('#watch', timeout=120000, state='visible'); f = pg.inner_text('#doneWhere'); pg.click('#done .close')
            got = pg.evaluate("async p => (await call('read_videos', { paths: [p], sound: true }))[0].dur", f); check(f'movie made: {got:.2f}s, expected {want:.2f}s', abs(got - want) < 0.1)
            subprocess.run([ff, '-y', '-v', 'error', '-ss', '1', '-i', f, '-frames:v', '1', T / 'one.png'], check=True); shots and shutil.copy(T / 'one.png', shots / 'detailed-movie.png'); pg.evaluate('seekTo(1)'); time.sleep(0.5); shot('8-same-moment')
            pg.click('#simpleMode'); check('simple mode keeps the work', L() == want and not pg.is_visible('#cut') and pg.is_visible('#left') and len(names()) == 6); shot('7-simple')
            one = T / 'one.skvid'; check('not saved yet', 'Not saved' in pg.text_content('#saved')); pg.evaluate('p => { saveTo(p) }', str(one)); until('!unsaved()'); check('saved as a file', json.loads(one.read_text('utf-8'))['project']['items'] == pg.evaluate('S.items') and pg.text_content('#saved') == 'Saved in one.skvid')
            n = names(); pg.click('.tile >> nth=0'); pg.click('#remove'); check('changes are noticed', 'Changes not in one.skvid' in pg.text_content('#saved')); pg.evaluate('T.window.getCurrentWindow().close()'); pg.wait_for_selector('#keepBox[open]'); shot('9-close'); pg.click('#keepStay'); time.sleep(0.5); check('closing asks, Cancel stays', len(names()) == 5 and app.poll() is None)
            pg.evaluate('p => { openFile(p) }', str(one)); pg.wait_for_selector('#keepBox[open]'); pg.click('#keepNot'); until("document.querySelectorAll('.tile').length === 6"); check('open brings it back', names() == n and L() == want)
            time.sleep(0.6); autos = sorted((T / 'data/Auto saves').glob('*.skvid')); check(f'automatic saves have their time in the name: {autos[-1].name}', len(autos) > 5 and autos[-1].name[:4] == time.strftime('%Y')); pg.evaluate('p => { openFile(p) }', str(autos[0])); until("label.startsWith('Opened 2')"); check('an automatic save opens, and Save will not write over it', pg.evaluate('[S.file, S.items]') == ['', json.loads(autos[0].read_text('utf-8'))['project']['items']])
            pg.evaluate('p => { openFile(p) }', str(one)); pg.wait_for_selector('#keepBox[open]'); pg.click('#keepNot'); until("label === 'Opened one.skvid'"); V.rename(T / 'moved'); pg.evaluate('p => { openFile(p) }', str(one)); pg.wait_for_selector('#msg[open]'); check('moved videos are noticed', pg.inner_text('#msg h1') == 'Some files are missing'); pg.click('#msg .no')
            pg.evaluate("f => { findIn(f, [...new Set(S.items.map(i => i.path))]) }", str(T / 'moved')); pg.wait_for_selector('#msg[open]'); check('and found again', pg.inner_text('#msg h1') == 'All of them were found' and pg.evaluate("S.items.every(i => i.path.includes('moved'))")); pg.click('#msg .yes'); problems[:] = [x for x in problems if 'Failed to load resource' not in x]
            pg.keyboard.press('Control+s'); until('!unsaved()'); check('Ctrl+S saves into the same file', 'moved' in one.read_text('utf-8'))
            pg.click('#detailedMode'); time.sleep(0.6); pg.reload(); until('document.body && document.body.dataset.ready'); check('all still there after a restart', L() == want and pg.evaluate('detailed()')); pg.evaluate('T.window.getCurrentWindow().close()'); app.wait(20); check('closes without asking when saved', True)
            env['CAMP_MOVIE_DATA'] = str(T / 'fresh'); app = subprocess.Popen([exe, one], env=env); b = None
            for _ in range(60):
                try: b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{port}'); pg = b.contexts[0].pages[0]; break
                except Exception: time.sleep(0.5)
            until("document.querySelectorAll('.tile').length === 6"); check('double-clicking a .skvid file opens it', pg.evaluate('S.file') == str(one) and names() == n)
finally:
    app.poll() is None and app.terminate(); app.wait(); time.sleep(1); shutil.rmtree(T, ignore_errors=True)
print(part, 'ALL GOOD' if not problems else 'PROBLEMS: ' + '; '.join(problems)); sys.exit(bool(problems))
