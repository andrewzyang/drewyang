/* Front page: fills the three panels from data.js (written by build.py) and opens them. */
(() => {
  "use strict";

  const DATA = window.SITE || { site: {}, author: {}, notes: [], posts: [] };
  const author = DATA.author || {};
  const site = DATA.site || {};
  const $ = (selector, root = document) => root.querySelector(selector);

  /* ------------------------------------------------------------ small helpers */

  function el(tag, attrs = {}, ...kids) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key === "html") node.innerHTML = value;       // note bodies only: build.py emits a fixed, escaped subset
      else node.setAttribute(key, value === true ? "" : value);
    }
    for (const kid of kids.flat()) if (kid) node.append(kid);
    return node;
  }

  const two = n => String(n).padStart(2, "0");
  const when = iso => {                                       // 2026.11.24, in the reader's own time zone
    const d = new Date(iso);
    return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`;
  };
  const count = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
  const hasHangul = text => /[ㄱ-ㆎ가-힣]/.test(text || "");
  const cdn = (src, width) =>
    `https://substackcdn.com/image/fetch/w_${width},c_limit,f_auto,q_auto:good,fl_progressive:steep/${encodeURIComponent(src)}`;

  /* ------------------------------------------------------------ photographs */

  // Where there is no pointer to hover with, the photograph in the middle of the screen comes into colour
  // and goes back to green-grey when it leaves. The first one waits a moment, so it is seen in green-grey.
  const noHover = window.matchMedia("(hover: none)").matches;
  const loadedAt = performance.now();
  const inView = noHover && "IntersectionObserver" in window
    ? new IntersectionObserver(entries => {
        for (const entry of entries) {
          const frame = entry.target;
          clearTimeout(frame.develop);
          if (entry.isIntersecting) {
            const wait = Math.max(600, 2000 - (performance.now() - loadedAt));
            frame.develop = setTimeout(() => frame.classList.add("is-seen"), wait);
          } else {
            frame.classList.remove("is-seen");
          }
        }
      }, { rootMargin: "-34% 0px -34% 0px" })       // the middle third of the screen
    : null;

  /* A photograph is two layers: the true image underneath and its green-grey rendering on top. */
  function photo(image, alt) {
    const frame = el("span", { class: "ph" });
    if (image.w && image.h) frame.style.aspectRatio = `${image.w} / ${image.h}`;
    const layer = (cls, altText) => {
      const img = el("img", { class: cls, alt: altText, loading: "lazy", decoding: "async" });
      img.sizes = "(min-width: 1100px) 33vw, (min-width: 700px) 44vw, 86vw";
      img.srcset = [480, 800, 1200, 1600].map(w => `${cdn(image.src, w)} ${w}w`).join(", ");
      img.src = cdn(image.src, 800);
      img.addEventListener("error", () => {            // fall back to the original file
        img.removeAttribute("srcset");
        img.removeAttribute("sizes");
        img.src = image.src;
      }, { once: true });
      return img;
    };
    frame.append(layer("true", alt), layer("tone", ""));
    if (inView) inView.observe(frame);
    return frame;
  }

  /* ------------------------------------------------------------ the content, sorted into panels */

  const byDate = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const posts = DATA.posts || [];
  const essays = posts.filter(p => p.panel === "musings");
  const albums = posts.filter(p => p.panel === "odyssey").sort(byDate);
  const finds = posts.filter(p => p.panel === "taste").sort(byDate);
  const ownPosts = new Set(posts.map(p => p.url));
  // A note that only passes along one of these posts would list the same thing twice.
  const notes = (DATA.notes || []).filter(n => !(n.shared && ownPosts.has(n.shared.url)));
  const musings = [...notes.map(n => ({ ...n, kind: "note" })), ...essays.map(p => ({ ...p, kind: "essay" }))].sort(byDate);

  const state = { sample: false, tag: null };

  function tally(panel, n) {
    const node = $(`#n-${panel}`);
    node.textContent = two(n);
    node.setAttribute("aria-label", count(n, "entry", "entries"));
  }

  /* ------------------------------------------------------------ the bar */

  function renderBar() {
    const name = author.name || site.name || "";
    if (name) { $("#site-name").textContent = name; document.title = name; }
    if (author.url) $("#me").href = author.url;
    const bio = $("#bio");
    bio.textContent = author.bio || "";
    if (hasHangul(author.bio)) bio.lang = "ko";
    if (site.subscribe) { $("#subscribe").action = site.subscribe; $("#subscribe-link").href = site.subscribe; }
  }

  /* ------------------------------------------------------------ musings: notes and essays, newest first */

  function noteItem(n) {
    const cited = n.shared
      ? el("a", { class: "cited", href: n.shared.url }, el("b", { text: n.shared.title }), n.shared.pub && el("i", { text: n.shared.pub }))
      : n.link
        ? el("a", { class: "cited", href: n.link.url }, el("b", { text: n.link.title }), n.link.host && el("i", { text: n.link.host }))
        : null;
    return el("li", { class: "note" },
      n.html && el("div", { class: "say", html: n.html }),
      (n.images || []).map(image => photo(image, "Photograph attached to this note")),
      cited,
      el("p", { class: "meta" },
        el("a", { href: n.url }, el("time", { datetime: n.date, text: when(n.date) })),
        n.likes > 0 && el("span", { text: count(n.likes, "like") })));
  }

  function essayItem(p) {
    const minutes = Math.max(1, Math.round((p.words || 0) / 230));
    return el("li", { class: "essay" },
      el("h3", {}, el("a", { href: p.url, text: p.title })),
      p.subtitle && el("p", { class: "sub", text: p.subtitle }),
      el("p", { class: "meta" },
        el("time", { datetime: p.date, text: when(p.date) }),
        p.words ? el("span", { text: `${minutes} min read` }) : null));
  }

  function sampleEssay() {
    return el("li", { class: "essay is-sample", "aria-hidden": "true" },
      el("p", { class: "sample-note", text: "Sample. An essay sits among your notes like this." }),
      el("span", { class: "sk-line title" }),
      el("span", { class: "sk-line" }),
      el("span", { class: "sk-line short" }));
  }

  function renderMusings() {
    const items = musings.map(m => (m.kind === "note" ? noteItem(m) : essayItem(m)));
    if (state.sample && !essays.length) items.splice(Math.min(1, items.length), 0, sampleEssay());
    $("#musings-body").replaceChildren(items.length ? el("ol", { class: "stream" }, items) : el("p", { class: "empty", text: "Nothing written yet." }));
    tally("musings", musings.length);
  }

  /* ------------------------------------------------------------ odyssey: albums */

  function renderOdyssey() {
    const body = $("#odyssey-body");
    if (albums.length) {
      body.replaceChildren(el("ol", { class: "albums" }, albums.map(p =>
        el("li", { class: "album" }, el("a", { href: p.url },
          p.cover && p.cover.src ? photo(p.cover, "") : null,
          el("h3", { text: p.title }),
          el("p", { class: "meta" }, el("time", { datetime: p.date, text: when(p.date) })))))));
    } else if (state.sample) {
      body.replaceChildren(
        el("p", { class: "sample-note", text: "Sample layout. Albums you post in odyssey on Substack appear here." }),
        el("ol", { class: "albums", "aria-hidden": "true" }, ["4 / 5", "3 / 2", "1 / 1"].map(ratio => {
          const cover = el("span", { class: "sk" });
          cover.style.aspectRatio = ratio;
          return el("li", { class: "album" }, cover, el("span", { class: "sk-line title", style: "margin-top:14px" }), el("span", { class: "sk-line short" }));
        })));
    } else {
      body.replaceChildren(el("p", { class: "empty", text: "No albums yet." }));
    }
    tally("odyssey", albums.length);
  }

  /* ------------------------------------------------------------ taste: a wall of finds */

  function renderTaste() {
    const body = $("#taste-body");
    if (finds.length) {
      const tags = [...new Set(finds.flatMap(p => p.tags || []))].sort();
      const shown = state.tag ? finds.filter(p => (p.tags || []).includes(state.tag)) : finds;
      const filter = tags.length > 1 && el("ul", { class: "tags", "aria-label": "Show one kind" }, [null, ...tags].map(tag =>
        el("li", {}, el("button", { type: "button", "aria-pressed": String(state.tag === tag), text: tag || "Everything", "data-tag": tag || "" }))));
      if (filter) filter.addEventListener("click", event => {
        const button = event.target.closest("button");
        if (!button) return;
        state.tag = button.dataset.tag || null;
        renderTaste();
      });
      body.replaceChildren(...[filter, el("ul", { class: "wall" }, shown.map(p =>
        el("li", {}, p.cover && p.cover.src
          ? el("a", { href: p.url, title: p.title }, photo(p.cover, p.title))
          : el("a", { class: "card", href: p.url }, el("h3", { text: p.title }), (p.tags || []).length ? el("i", { text: p.tags.join(", ") }) : null))))].filter(Boolean));
    } else if (state.sample) {
      const tile = spec => {
        if (spec === "card") return el("li", { class: "sk-card" }, el("span", { class: "sk-line title" }), el("span", { class: "sk-line short" }));
        const block = el("span", { class: "sk" });
        block.style.aspectRatio = spec;
        return el("li", {}, block);
      };
      body.replaceChildren(
        el("p", { class: "sample-note", text: "Sample layout. Whatever you post in Taste on Substack appears here." }),
        el("ul", { class: "wall", "aria-hidden": "true" },
          ["3 / 4", "1 / 1", "card", "4 / 3", "2 / 3", "1 / 1", "card", "4 / 5", "3 / 2", "3 / 4", "1 / 1", "4 / 5"].map(tile)));
    } else {
      body.replaceChildren(el("p", { class: "empty", text: "Nothing collected yet." }));
    }
    tally("taste", finds.length);
  }

  /* ------------------------------------------------------------ panel names once their headings scroll away */

  function watchHeadings() {
    if (!("IntersectionObserver" in window)) return;
    for (const panel of document.querySelectorAll(".panel")) {
      new IntersectionObserver(([entry]) => panel.classList.toggle("is-scrolled", !entry.isIntersecting),
        { root: $(".scroll", panel), rootMargin: "-36px 0px 0px 0px" }).observe($(".head h2", panel));
    }
  }

  /* ------------------------------------------------------------ prototype controls */

  function remember(key, fallback) {
    try { const v = localStorage.getItem(key); return v === null ? fallback : v === "1"; } catch { return fallback; }
  }
  function store(key, value) {
    try { localStorage.setItem(key, value ? "1" : "0"); } catch { /* private window: carry on without it */ }
  }

  function prototypeControls() {
    const sample = $("#toggle-sample"), tone = $("#toggle-tone"), type = $("#toggle-type");
    if (!sample || !tone || !type) return;
    state.sample = remember("proto-sample", true);
    let toned = remember("proto-tone", true);
    let spaceAge = remember("proto-type", false);
    const apply = () => {
      sample.setAttribute("aria-pressed", String(state.sample));
      tone.setAttribute("aria-pressed", String(toned));
      type.setAttribute("aria-pressed", String(spaceAge));
      document.body.classList.toggle("colour", !toned);
      document.body.classList.toggle("type-b", spaceAge);
    };
    sample.addEventListener("click", () => { state.sample = !state.sample; store("proto-sample", state.sample); apply(); renderMusings(); renderOdyssey(); renderTaste(); });
    tone.addEventListener("click", () => { toned = !toned; store("proto-tone", toned); apply(); });
    type.addEventListener("click", () => { spaceAge = !spaceAge; store("proto-type", spaceAge); apply(); });
    apply();
  }

  /* ------------------------------------------------------------ the one moment: the panels open

     The panels start folded (a zigzag seen from the front) and open flat, like a tri-fold display.
     Panel k of n is hinged on its left edge. With fold angle t and panel width W:
       even panels turn their right edge away:      rotateY(+t)
       odd panels start set back and turn forward:  translateZ(-W sin t) rotateY(-t)
       each shifts left to stay joined, and the whole stays centred: translateX((n/2 - k) W (1 - cos t)) */

  function openScreen() {
    const screen = $("#screen");
    const panels = [...screen.querySelectorAll(".panel")];
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sideBySide = window.matchMedia("(min-width: 1100px)").matches;
    screen.classList.add("is-open");
    if (calm || !sideBySide) return;

    const START = 27 * Math.PI / 180, DURATION = 1500;
    const width = panels[0].getBoundingClientRect().width;
    const ease = x => 1 - Math.pow(1 - x, 4);
    const pose = angle => {
      const cos = Math.cos(angle), sin = Math.sin(angle);
      panels.forEach((panel, k) => {
        const odd = k % 2 === 1;
        panel.style.transform =
          `translate3d(${(panels.length / 2 - k) * width * (1 - cos)}px, 0, ${odd ? -width * sin : 0}px) rotateY(${odd ? -angle : angle}rad)`;
        panel.style.setProperty("--shade", (angle / START).toFixed(3));
      });
    };
    const settle = () => panels.forEach(panel => { panel.style.transform = ""; panel.style.removeProperty("--shade"); });

    pose(START);
    let began = null;
    const frame = now => {
      if (began === null) began = now;
      const progress = Math.min(1, (now - began) / DURATION);
      if (progress < 1) { pose(START * (1 - ease(progress))); requestAnimationFrame(frame); }
      else settle();
    };
    requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------ go */

  prototypeControls();
  renderBar();
  renderMusings();
  renderOdyssey();
  renderTaste();
  watchHeadings();

  // Open once the type is in place, so the names do not change face mid-turn; do not wait long.
  const ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  Promise.race([ready, new Promise(resolve => setTimeout(resolve, 1200))]).then(openScreen);
})();
