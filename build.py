#!/usr/bin/env python3
"""Fetch this site's public Substack data and write data.js for the front page.

Run:    python3 -I build.py

Reads (public, no login):
  <site>/feed                                         publication name and description
  substack.com/api/v1/user/<handle>/public_profile    author name, bio, photo
  <site>/api/v1/notes                                 Notes  -> musings
  <site>/api/v1/archive                               posts  -> musings (essays), odyssey, taste
Writes data.js next to this file. index.html loads it; nothing else is generated.
If nothing but the time of the run would change, data.js is left untouched, so a
scheduled run only has something to commit when Substack really changed.
Any failed or unreadable response stops the run and leaves the last good data.js in place.

This cannot run on GitHub: Substack answers GitHub's servers with 403 Forbidden.
It runs every hour on the author's Mac, which pushes data.js here when it changes;
GitHub Pages then publishes the repository as it is.

Requests go through curl: the python.org build on that Mac has no certificate
store, so urllib fails TLS verification.
"""
import datetime
import html
import json
import re
import subprocess
import urllib.parse
from pathlib import Path

HERE = Path(__file__).resolve().parent
SUBDOMAIN = "drewyang"
HANDLE = "drewyang"
SITE = f"https://{SUBDOMAIN}.substack.com"
# Substack section slug -> panel. A post in no listed section is an essay and goes to musings.
SECTION_PANELS = {"odyssey": "odyssey", "taste": "taste"}
UA = "Mozilla/5.0 (compatible; front-page-build)"
MAX_PAGES = 400
PREFIX = "window.SITE = "

MARKS = {"strong": "strong", "bold": "strong", "em": "em", "italic": "em",
         "code": "code", "strikethrough": "s", "strike": "s", "underline": "u"}
LISTS = {"bullet_list": "ul", "bulletList": "ul", "ordered_list": "ol", "orderedList": "ol",
         "list_item": "li", "listItem": "li", "blockquote": "blockquote"}


def fetch(url):
    r = subprocess.run(["curl", "-fsS", "--max-time", "30", "--retry", "3", "--retry-delay", "5", "-A", UA, url],
                       capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(f"could not fetch {url}: {r.stderr.decode(errors='replace').strip()}")
    return r.stdout.decode("utf-8")


def pages(url, key):
    """Yield every item of a cursor-paged Substack list (key is 'items' or 'posts')."""
    cursor, seen = None, 0
    for _ in range(MAX_PAGES):
        sep = "&" if "?" in url else "?"
        data = json.loads(fetch(url + (f"{sep}cursor={urllib.parse.quote(str(cursor))}" if cursor else "")))
        batch = data.get(key) or []
        yield from batch
        seen += len(batch)
        cursor = data.get("nextCursor")
        if not cursor or not batch:
            return


def original(url):
    """Substack hands out CDN-wrapped image URLs; keep the original so the page can pick its own size."""
    if url and "substackcdn.com/image/fetch/" in url and "/http" in url:
        return urllib.parse.unquote(url[url.rindex("/http") + 1:])
    return url or ""


def size_of(url):
    """Substack names uploads <id>_<width>x<height>.<ext>."""
    m = re.search(r"_(\d{2,5})x(\d{2,5})\.\w+$", url or "")
    return (int(m.group(1)), int(m.group(2))) if m else (0, 0)


def image(url):
    src = original(url)
    w, h = size_of(src)
    return {"src": src, "w": w, "h": h}


def render(node):
    """Note body (ProseMirror JSON) -> a small, safe subset of HTML."""
    kind = node.get("type")
    if kind == "text":
        out = html.escape(node.get("text", ""))
        for mark in node.get("marks") or []:
            name = mark.get("type")
            href = (mark.get("attrs") or {}).get("href", "")
            if name == "link" and href.startswith(("http://", "https://")):
                out = f'<a href="{html.escape(href, quote=True)}">{out}</a>'
            elif name in MARKS:
                out = f"<{MARKS[name]}>{out}</{MARKS[name]}>"
        return out
    if kind in ("hard_break", "hardBreak"):
        return "<br>"
    kids = "".join(render(child) for child in node.get("content") or [])
    if kind == "paragraph":
        return f"<p>{kids.strip()}</p>" if kids.strip() else ""
    if kind == "heading":
        return f"<p><strong>{kids.strip()}</strong></p>"
    if kind in LISTS:
        return f"<{LISTS[kind]}>{kids}</{LISTS[kind]}>"
    return kids  # doc, and anything unknown: keep its text


def plain(text):
    """Lower-case words only, so a post titled with a Note's words matches that Note."""
    return " ".join(re.findall(r"\w+", (text or "").lower()))


def note(item):
    c = item["comment"]
    body = render(c["body_json"]) if c.get("body_json") else ""
    if not body:
        body = "".join(f"<p>{html.escape(p.strip())}</p>" for p in (c.get("body") or "").split("\n") if p.strip())
    images, shared, link = [], None, None
    for a in c.get("attachments") or []:
        if a.get("type") == "image" and a.get("imageUrl"):
            images.append({"src": a["imageUrl"], "w": a.get("imageWidth") or 0, "h": a.get("imageHeight") or 0})
        elif a.get("type") == "post" and a.get("post"):
            p, pub = a["post"], a.get("publication") or {}
            shared = {"title": p.get("title") or "", "url": p.get("canonical_url") or "",
                      "cover": image(p.get("cover_image")), "pub": pub.get("name") or ""}
        elif a.get("type") == "link":
            meta = a.get("linkMetadata") or {}
            if str(meta.get("url", "")).startswith(("http://", "https://")):
                link = {"url": meta["url"], "title": meta.get("title") or meta["url"], "host": meta.get("host") or ""}
    return {
        "id": c["id"], "url": f"https://substack.com/@{HANDLE}/note/c-{c['id']}", "date": c["date"],
        "html": body, "text": (c.get("body") or "").strip(), "images": images, "shared": shared, "link": link,
        "likes": c.get("reaction_count") or 0, "restacks": c.get("restacks") or 0,
        "replies": c.get("children_count") or 0,
    }


def post(p):
    return {
        "id": p["id"], "url": p.get("canonical_url") or f"{SITE}/p/{p.get('slug', '')}", "date": p["post_date"],
        "title": p.get("title") or "", "subtitle": p.get("subtitle") or "",
        "cover": image(p.get("cover_image")),
        "panel": SECTION_PANELS.get(p.get("section_slug") or "", "musings"),
        "tags": [t.get("name") for t in p.get("postTags") or [] if t.get("name")],
        "likes": p.get("reaction_count") or 0, "comments": p.get("comment_count") or 0,
        "words": p.get("wordcount") or 0, "kind": p.get("type") or "newsletter",
        "paid": (p.get("audience") or "everyone") != "everyone",
    }


def published(path):
    """What data.js holds now, or None if it is missing or unreadable."""
    try:
        text = path.read_text(encoding="utf-8").strip()
        return json.loads(text[len(PREFIX):].rstrip(";")) if text.startswith(PREFIX) else None
    except (OSError, ValueError):
        return None


def main():
    feed = fetch(f"{SITE}/feed")
    m = re.search(r"<channel><title><!\[CDATA\[(.*?)\]\]></title><description><!\[CDATA\[(.*?)\]\]></description>",
                  feed, re.S)
    if not m:
        raise RuntimeError(f"{SITE}/feed did not look like the publication's feed")
    profile = json.loads(fetch(f"https://substack.com/api/v1/user/{HANDLE}/public_profile"))
    author_id = profile.get("id")
    if not author_id:
        raise RuntimeError(f"no profile came back for @{HANDLE}")

    notes = [note(it) for it in pages(f"{SITE}/api/v1/notes", "items")
             if it.get("type") == "comment" and (it.get("context") or {}).get("type") == "note"
             and (it.get("comment") or {}).get("user_id") == author_id]
    posts = [post(p) for p in pages(f"{SITE}/api/v1/archive?sort=new&limit=25", "posts")]
    notes.sort(key=lambda n: n["date"], reverse=True)
    posts.sort(key=lambda p: p["date"], reverse=True)

    # A Note can also be published as a post so that it shows on Substack's Home.
    # Here it appears once, as the Note (the original, with its likes).
    said = {plain(n["text"]) for n in notes if plain(n["text"])}
    copies = [p for p in posts if p["panel"] == "musings" and plain(p["title"]) in said]
    posts = [p for p in posts if p not in copies]

    data = {
        "built": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "site": {"name": m.group(1), "description": m.group(2), "url": SITE, "subscribe": f"{SITE}/subscribe"},
        "author": {"name": profile.get("name") or "", "handle": HANDLE, "bio": profile.get("bio") or "",
                   "photo": image(profile.get("photo_url")), "url": f"https://substack.com/@{HANDLE}"},
        "notes": notes,
        "posts": posts,
    }
    target = HERE / "data.js"
    old = published(target)
    new = json.loads(json.dumps(data))  # the same plain types the file gives back
    same = old is not None and {**old, "built": None} == {**new, "built": None}
    if not same:
        payload = json.dumps(data, ensure_ascii=False, indent=1).replace("</", "<\\/")
        target.write_text(PREFIX + payload + ";\n", encoding="utf-8")

    by_panel = {name: sum(p["panel"] == name for p in posts) for name in ("musings", "odyssey", "taste")}
    print(f"data.js {'unchanged' if same else 'written'}: {len(notes)} notes, {len(posts)} posts "
          f"(essays {by_panel['musings']}, odyssey {by_panel['odyssey']}, taste {by_panel['taste']}; "
          f"{len(copies)} copies of Notes left out)")


if __name__ == "__main__":
    main()
