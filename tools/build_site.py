"""Build the offline demo and the same Markdown guides used by GitHub."""

from base64 import b64encode
from html import escape
from pathlib import Path
from shutil import copyfile

from markdown_it import MarkdownIt

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
OUT = ROOT / "_site"
COMPONENT = ROOT / "custom_components/patch_panel"
GUIDES = {
    "getting-started": "Getting started",
    "maintenance": "Maintenance",
    "troubleshooting": "Troubleshooting",
}
IMAGES = (
    "updates",
    "backups-phone",
    "inventory",
    "first-run",
    "setup",
    "machines-phone",
    "rollout",
    "advisories",
    "docker-phone",
    "activity-phone",
    "schedule",
    "schedule-review",
    "restart",
)
REPO = "https://github.com/daredoole/PatchPanel"


def render(slug: str) -> str:
    md = MarkdownIt("commonmark", {"html": False}).enable("table")
    source = (DOCS / f"{slug}.md").read_text(encoding="utf-8")
    tokens = md.parse(source)
    for block in tokens:
        for node in block.children or ():
            if node.type == "image":
                src = node.attrGet("src")
                if src not in {f"images/{name}.png" for name in IMAGES} or not node.content:
                    raise ValueError(f"Check image path and alt text in {slug}: {src}")
                node.attrSet("loading", "lazy")
            if node.type == "link_open":
                url = str(node.attrGet("href"))
                if url in ("../BRIDGE.md", "../SECURITY.md"):
                    node.attrSet("href", f"{REPO}/blob/main/{url[3:]}")
                elif url == "getting-started.md#docker-and-linux-providers":
                    node.attrSet("href", url.replace(".md#", ".html#"))
                elif url.removesuffix(".md") in GUIDES:
                    node.attrSet("href", url.removesuffix(".md") + ".html")
                elif not url.startswith("https://"):
                    raise ValueError(f"Check link in {slug}: {url}")
    body = md.renderer.render(tokens, md.options, {})
    body = body.replace(
        "<h2>Docker and Linux providers</h2>",
        '<h2 id="docker-and-linux-providers">Docker and Linux providers</h2>',
    )
    body = body.replace(
        "<h2>Pair a Linux machine</h2>", '<h2 id="pair-a-linux-machine">Pair a Linux machine</h2>'
    )
    nav = "".join(
        f'<a href="{name}.html"'
        + (' aria-current="page"' if name == slug else "")
        + f">{title}</a>"
        for name, title in GUIDES.items()
    )
    return f"""<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>{escape(GUIDES[slug])} · Patch Panel</title>
<link rel="icon" href="icon.png"><link rel="stylesheet" href="demo.css">
</head><body class="guide">
<header><a href="index.html"><img src="icon.png" alt="" width="36" height="36">Patch Panel</a>
<a href="index.html#demo">Try the demo</a></header>
<nav aria-label="Documentation">{nav}</nav>
<main>{body}</main>
<footer><a href="{REPO}/blob/main/docs/{slug}.md">View source</a> ·
<a href="{REPO}/security/policy">Security</a> · <a href="{REPO}/discussions">Support</a></footer>
</body></html>
"""


def offline_guide() -> str:
    """Bundle the three guides for reading locally without a web server."""

    def embed(path: Path) -> str:
        return "data:image/png;base64," + b64encode(path.read_bytes()).decode("ascii")

    contents = []
    for slug in GUIDES:
        body = render(slug).split("<main>", 1)[1].split("</main>", 1)[0]
        for name in GUIDES:
            body = body.replace(f'href="{name}.html"', f'href="#{name}"')
            body = body.replace(f'href="{name}.html#', 'href="#')
        for name in IMAGES:
            path = f"images/{name}.png"
            if f'src="{path}"' in body:
                body = body.replace(f'src="{path}"', f'src="{embed(DOCS / path)}"')
        contents.append(
            f'<article id="{slug}">{body}<a href="#contents">Back to contents ↑</a></article>'
        )
    nav = "".join(f'<a href="#{slug}">{title}</a>' for slug, title in GUIDES.items())
    return f"""<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Patch Panel · Illustrated guide</title>
<style>{(DOCS / "demo.css").read_text(encoding="utf-8")}</style>
</head><body class="guide">
<header id="contents"><a href="#contents"><img src="{embed(OUT / "icon.png")}" width="36" height="36" alt="">Patch Panel</a>Offline guide</header>
<nav aria-label="Documentation">{nav}</nav>
<main>{"".join(contents)}</main></body></html>"""


def build() -> None:
    (OUT / "images").mkdir(parents=True, exist_ok=True)
    for asset in ("panel.js", "panel.css", "policy.js", "workspace.js", "update.svg", "waves.svg"):
        copyfile(COMPONENT / "frontend" / asset, OUT / asset)
    copyfile(COMPONENT / "brand/icon.png", OUT / "icon.png")
    for asset in ("index.html", "demo.js", "demo.css"):
        copyfile(DOCS / asset, OUT / asset)
    for name in IMAGES:
        path = f"images/{name}.png"
        copyfile(DOCS / path, OUT / path)
    for slug in GUIDES:
        (OUT / f"{slug}.html").write_text(render(slug), encoding="utf-8")
    (OUT / "PatchPanel-guide.html").write_text(offline_guide(), encoding="utf-8")


if __name__ == "__main__":
    build()
