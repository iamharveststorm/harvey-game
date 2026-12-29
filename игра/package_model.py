import io
import json
import re
import sys
import zipfile
from contextlib import redirect_stdout
from pathlib import Path

import export_model

HERE = Path(__file__).resolve().parent
OUT = HERE / 'модель'


def atomic_text(path, content):
    temporary = path.with_suffix('.tmp')
    try:
        temporary.write_text(content, encoding='utf-8')
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def build_viewer(out):
    html = (HERE / 'viewer.html').read_text(encoding='utf-8')
    css = (HERE / 'viewer.css').read_text(encoding='utf-8')
    html = html.replace('<link rel="stylesheet" href="viewer.css">', f'<style>\n{css}\n</style>')
    def inline(match):
        source = match.group(1)
        code = (HERE / source).read_text(encoding='utf-8')
        code = re.sub(r'</script', r'<\\/script', code, flags=re.I)
        return f'<script>\n{code}\n</script>'
    html = re.sub(r'<script src="([^"]+)"></script>', inline, html)
    atomic_text(out / 'harvey.html', html)
    return html


def main(out_dir=None):
    out = Path(out_dir) if out_dir else OUT
    with redirect_stdout(io.StringIO()):
        export_model.main(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    html = build_viewer(out)
    if re.search(r'<script\s+src=', html, re.I) or '<link rel="stylesheet"' in html:
        raise ValueError('Viewer has external resources')
    names = ['harvey.html', 'harvey-static.glb', 'harvey-articulated.glb']
    archive = out / 'harvey-web.zip'
    temporary = out / 'package.tmp'
    try:
        with zipfile.ZipFile(temporary, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as bundle:
            for name in names:
                bundle.write(out / name, name)
        with zipfile.ZipFile(temporary) as bundle:
            if bundle.testzip() is not None:
                raise ValueError('ZIP validation failed')
            entries = bundle.namelist()
        temporary.replace(archive)
    finally:
        temporary.unlink(missing_ok=True)
    print(json.dumps({'validation': 'PASS', 'entries': entries}))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else None)
