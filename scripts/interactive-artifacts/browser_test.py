import http.server
import json
import os
from pathlib import Path
import socketserver
import subprocess
import tempfile
import threading

try:
    from playwright.sync_api import sync_playwright
except ImportError as exc:
    raise SystemExit('Browser tests require Python Playwright and Chromium; install playwright and run playwright install chromium') from exc

ROOT = Path(__file__).resolve().parents[2]
ASSEMBLER = ROOT / 'scripts/interactive-artifacts/assemble.mjs'

with tempfile.TemporaryDirectory(prefix='interactive-artifacts-') as tmp:
    folder = Path(tmp)

    def build(html, css='', js='', actions='local-only'):
        (folder / 'body.html').write_text(html)
        (folder / 'style.css').write_text(css)
        (folder / 'app.js').write_text(js)
        manifest = {'title': 'Title <unsafe> & "quote"', 'description': 'Description <tag> & "quote"', 'actions': actions, 'html': 'body.html', 'css': 'style.css', 'js': 'app.js'}
        (folder / 'manifest.json').write_text(json.dumps(manifest))
        return subprocess.run(['node', str(ASSEMBLER), str(folder / 'manifest.json'), str(folder / 'fixture.html')], capture_output=True, text=True)

    for fragment in ['<img src=missing.png>', '<img src="missing.png">', '<img src="data:image/png;base64,AA==" srcset="missing.png 1x">', '<div style="background:url(missing.png)">x</div>', '<button onclick="window[\'send\'+\'Prompt\'](1)">Ask</button>', '<svg><image href=missing.svg></image></svg>']:
        result = build(fragment)
        assert result.returncode != 0 and 'Unsupported' in result.stderr, (fragment, result.stderr)
    assert build('<p>ok</p>', css='p{background:url(missing.png)}').returncode != 0
    assert build('<p>ok</p>', actions='prompt').returncode != 0
    query_link = '<a href="docs/guide.html?mode=quick#details">Guide</a>'
    result = build(query_link)
    assert result.returncode == 0, result.stderr
    assert query_link in (folder / 'fixture.html').read_text()
    html = '<p>Unrelated body</p><button id="local">Local</button><button id="prompt">Ask</button><output id="result"></output>'
    js = "document.querySelector('#local').addEventListener('click',()=>document.querySelector('#result').textContent='worked'); document.querySelector('#prompt').addEventListener('click',()=>window['send'+'Prompt']('hello'));"
    result = build(html, js=js)
    assert result.returncode == 0, result.stderr
    example = subprocess.run(['node', str(ASSEMBLER), str(ROOT / 'scripts/interactive-artifacts/example/manifest.json'), str(folder / 'index.html')], capture_output=True, text=True)
    assert example.returncode == 0, example.stderr
    guide = subprocess.run(['node', str(ASSEMBLER), str(ROOT / 'scripts/interactive-artifacts/example/guide-manifest.json'), str(folder / 'guide.html')], capture_output=True, text=True)
    assert guide.returncode == 0, guide.stderr

    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(folder), **kwargs)
        def end_headers(self):
            self.send_header('Content-Security-Policy', "connect-src 'none'")
            super().end_headers()
        def log_message(self, format, *args):
            pass

    server = socketserver.TCPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_address[1]}'
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page()
            page.goto(base + '/fixture.html')
            assert page.locator('h1').inner_text() == 'Title <unsafe> & "quote"'
            assert page.locator('.artifact-context p').inner_text() == 'Description <tag> & "quote"'
            assert page.locator('.artifact-context h1 tag').count() == 0
            page.locator('#local').click()
            assert page.locator('#result').inner_text() == 'worked'
            page.locator('#prompt').click()
            assert 'not supported' in page.locator('#artifact-unsupported').inner_text()
            page.close()
            for width in (390, 1440):
                for embedded in (False, True):
                    context = browser.new_context(viewport={'width': width, 'height': 844 if width == 390 else 900})
                    requests, errors = [], []
                    context.on('request', lambda request: requests.append(request.url))
                    context.route('https://en.wikipedia.org/**', lambda route: route.fulfill(status=200, content_type='text/plain', body='intercepted'))
                    page = context.new_page()
                    page.on('pageerror', lambda error: errors.append(str(error)))
                    page.goto(base + '/index.html')
                    if embedded:
                        page.set_content(f'<iframe sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" src="{base}/index.html" style="width:100%;height:900px"></iframe>')
                        target = page.frame_locator('iframe')
                    else:
                        target = page
                    assert target.locator('h1').count() == 1
                    assert target.locator('#total').inner_text() == '$25.00'
                    target.locator('#runs').fill('120'); target.locator('#cost').fill('0.5')
                    assert target.locator('#total').inner_text() == '$60.00'
                    assert target.locator('#remaining').inner_text() == '-$10.00'
                    assert target.locator('#capacity').inner_text() == '100'
                    target.locator('#runs').fill('3'); target.locator('#cost').fill('0.10'); target.locator('#budget').fill('0.30')
                    assert target.locator('#remaining').inner_text() == '$0.00'
                    assert target.locator('#capacity').inner_text() == '3'
                    target.locator('#cost').fill('0')
                    assert target.locator('#capacity').inner_text() == 'No cost-based limit'
                    target.locator('#runs').fill('-1')
                    assert target.locator('#total').inner_text() == '—' and target.locator('#error').inner_text()
                    target.get_by_role('button', name='Reset assumptions').click()
                    target.locator('#total').get_by_text('$25.00').wait_for()
                    target.locator('#runs').fill('5')
                    if embedded:
                        child = page.frames[-1]
                        with child.expect_navigation():
                            page.locator('iframe').evaluate('(e) => e.src = e.src')
                    else:
                        page.reload()
                    assert target.locator('#runs').input_value() == '100'
                    target.locator('a[href="#method"]').click()
                    frame = page.frames[-1] if embedded else page.main_frame
                    assert frame.url.endswith('#method'), frame.url
                    assert all(u.startswith(base + '/index.html') for u in requests), requests
                    # The external destination is fulfilled by a fake route; this tests navigation, not Wikipedia availability.
                    with page.expect_popup() as pop:
                        target.locator('a[href="https://en.wikipedia.org/wiki/Budget"]').click()
                    popup = pop.value
                    popup.wait_for_load_state()
                    assert popup.url.startswith('https://en.wikipedia.org/wiki/Budget'), popup.url
                    popup.close()
                    target.get_by_role('link', name='Read the example guide').click()
                    target.get_by_role('heading', name='Reading the example').wait_for()
                    frame = page.frames[-1] if embedded else page.main_frame
                    assert frame.url == base + '/guide.html?mode=quick&view=full#details', frame.url
                    if embedded:
                        assert frame.evaluate('self.origin') == 'null'
                        with frame.expect_navigation():
                            frame.evaluate('location.reload()')
                    else:
                        page.reload()
                    target.get_by_role('heading', name='Reading the example').wait_for()
                    assert frame.url == base + '/guide.html?mode=quick&view=full#details', frame.url
                    target.locator('a[href="./index.html"]').click()
                    target.locator('#total').get_by_text('$25.00').wait_for()
                    assert frame.url == base + '/index.html', frame.url
                    if embedded:
                        with frame.expect_navigation():
                            page.locator('iframe').evaluate('(e) => e.src = e.src')
                    else:
                        page.reload()
                    assert target.locator('#runs').input_value() == '100'
                    assert not errors, errors
                    assert all(u.startswith(base + '/index.html') or u.startswith(base + '/guide.html') or u.startswith('https://en.wikipedia.org/wiki/Budget') for u in requests), requests
                    print(f'PASS width={width} embedded={embedded}: controls, relative round-trip, reload, fragment, external fake route, request boundary')
                    context.close()
            browser.close()
    finally:
        server.shutdown()
