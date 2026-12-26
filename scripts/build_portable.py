"""Build an offline, single-file map. Usage: python scripts/build_portable.py --output map.html"""
import argparse
from base64 import b64encode
from html.parser import HTMLParser
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
LEAFLET = ROOT / "vendor" / "leaflet"
DATA = ("fuzhou", "wuhan", "roads-fuzhou", "roads-wuhan")
IMAGE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}


def image_uri(path):
    image = path.resolve(strict=True)
    if not (image.is_relative_to(ROOT / "assets") or image.is_relative_to(LEAFLET / "images")):
        raise ValueError(f"Image outside of the public asset folders: {path}")
    mime = IMAGE_TYPES[image.suffix.lower()]
    return f"data:{mime};base64," + b64encode(image.read_bytes()).decode("ascii")


def stylesheet(path):
    def inline(match):
        url = match[2].strip()
        if url.startswith(("#", "data:")):
            return match[0]
        return 'url("' + image_uri(path.parent / url) + '")'

    css = path.read_text(encoding="utf-8-sig")
    css = re.sub(r"""url\(\s*(["']?)(.*?)\1\s*\)""", inline, css)
    if re.search(r"@import\b|</style", css, re.I):
        raise ValueError(f"Unexpected external import or style terminator in {path.name}")
    return f"<style>\n{css}\n</style>"


def script(path):
    js = path.read_text(encoding="utf-8-sig")
    js = re.sub(r"(?m)^//[#@]\s*sourceMappingURL=.*$", "", js)
    if re.search(r"</script", js, re.I):
        raise ValueError(f"Unexpected HTML script terminator in {path.name}")
    return f"<script>\n{js}\n</script>"


def snapshot(name):
    value = json.loads((ROOT / "data" / f"{name}.json").read_bytes())
    raw = json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    # Source titles are data. A literal closing tag must never end a JSON block.
    raw = raw.replace("<", "\\u003c")
    return f'<script type="application/json" id="map-data-{name}">{raw}</script>'


class Resources(HTMLParser):
    def __init__(self):
        super().__init__()
        self.references = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "link" and attrs.get("rel") == "stylesheet":
            self.references.append(("style", attrs["href"], self.get_starttag_text()))
        elif tag in ("script", "img") and "src" in attrs:
            self.references.append((tag, attrs["src"], self.get_starttag_text()))


def render():
    html = (ROOT / "index.html").read_text(encoding="utf-8-sig")
    resources = Resources()
    resources.feed(html)
    resources.close()
    scripts = [snapshot(name) for name in DATA]
    license_text = (LEAFLET / "LICENSE").read_text(encoding="utf-8")
    scripts.append(f"<!-- Leaflet 1.9.4\n{license_text}\n-->")
    scripts.append(script(LEAFLET / "leaflet.js"))
    for kind, url, raw in resources.references:
        if kind == "img":
            if not url.startswith("data:"):
                html = html.replace(raw, raw.replace(url, image_uri(ROOT / url)), 1)
            continue
        path = (ROOT / url).resolve(strict=True)
        if path.parent != ROOT or path.suffix != (".css" if kind == "style" else ".js"):
            raise ValueError(f"Unexpected application resource: {url}")
        if kind == "style":
            html = html.replace(raw, stylesheet(path), 1)
        else:
            # Inline scripts cannot rely on defer. Preserve their order after the full DOM.
            html, count = re.subn(re.escape(raw) + r"\s*</script>", "", html, count=1)
            if not count:
                raise ValueError(f"Expected a plain script reference for {url}")
            scripts.append(script(path))
    if html.count("</head>") != 1 or html.count("</body>") != 1:
        raise ValueError("Missing the expected document structure")
    html = html.replace("</head>", stylesheet(LEAFLET / "leaflet.css") + "\n</head>")
    return html.replace("</body>", "\n".join(scripts) + "\n</body>")


def build(output):
    output = Path(output)
    if output.suffix.lower() != ".html":
        raise ValueError("输出文件必须使用 .html 扩展名。")
    data = render().encode("utf-8")
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("xb") as destination:
        destination.write(data)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True, help="New .html file; existing files are never replaced")
    args = parser.parse_args()
    try:
        result = build(args.output)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    print(f"{result} ({result.stat().st_size:,} bytes)")
