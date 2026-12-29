/* plnr. Swipe between sections, and a tab bar that moves with you.
   - Swipe left: next section (Budget → Planner → Tasks → Banks). Swipe right: the one before.
   - The new page slides in lightly from the side you swiped to (only its content, never the pinned + button).
   - A pill slides under the active tab; the icon gives a small bounce.
   Never takes a swipe that belongs to something else: an open window, a row's delete swipe, a sideways
   list (bank chips, calendar strips), a text box, a chart, or the phone's edge back-gesture. */
(() => {
  const ORDER = ["budget", "planner", "tasks", "banks"];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const buzz = (n) => window.plnrBuzz?.(n);
  const bar = () => document.getElementById("tabBar") || document.querySelector(".tab-bar");
  const tab = (v) => bar()?.querySelector(`.tab-item[data-view="${v}"]`);
  const shown = (el) => !!el && el.offsetParent !== null && getComputedStyle(el).display !== "none";
  const banksOpen = () => !!document.getElementById("banksPage")?.classList.contains("open");
  const current = () => banksOpen() ? "banks" : (document.querySelector(".view.active")?.id || "viewBudget").replace(/^view/, "").toLowerCase();
  const sections = () => ORDER.filter((v) => shown(tab(v)));
  const viewEl = (v) => v === "banks" ? document.getElementById("banksPage") : document.getElementById("view" + v[0].toUpperCase() + v.slice(1));

  /* ── going to a section ─────────────────────────── */
  // Slide only the page's own content: moving the whole page would drag the pinned + button and sheets with it
  function slideIn(v, dir) {
    const el = viewEl(v); if (!el || reduce.matches || !el.animate) return;
    const kids = v === "banks" ? [...el.children] : [...el.children].filter((c) => c.offsetParent !== null && getComputedStyle(c).position !== "fixed");
    kids.forEach((k) => k.animate([{ transform: `translate3d(${dir * 22}px,0,0)`, opacity: 0.4 }, { transform: "none", opacity: 1 }], { duration: 230, easing: "cubic-bezier(.2,.8,.2,1)" }));
  }
  let busy = false;
  function go(to, dir) {
    const from = current();
    if (busy || to === from || !tab(to)) return;
    busy = true; setTimeout(() => (busy = false), 260);
    buzz(8);
    const slide = () => slideIn(to, dir);
    if (from === "banks") {
      // Banks is a page on top: close it first (its own back step), then switch underneath
      history.back();
      setTimeout(() => { tab(to)?.click(); slide(); place(); }, 60);
      return;
    }
    tab(to).click();
    requestAnimationFrame(() => { slide(); place(); });
  }
  function step(dir) {
    const list = sections(), i = list.indexOf(current());
    const to = list[i + dir];
    if (to) go(to, dir); else nudge(dir);
  }
  // at the first or last section: the page stays still, only the tab pill gives a tiny nudge
  function nudge(dir) {
    if (!pill || reduce.matches || !pill.animate) return;
    const x = pill.style.transform || "none";
    pill.animate([{ transform: x }, { transform: `${x} translateX(${dir * 6}px)` }, { transform: x }], { duration: 220, easing: "ease-out" });
  }

  /* ── the gesture ────────────────────────────────── */
  const SKIP = ".nm-overlay, .sheet-overlay, .sheet, .th-overlay, .tx-big, .bank-page:not(.banks-page), .pn-card, input, textarea, select, canvas, [contenteditable], .tab-bar, .entry-acts, .no-swipe";
  const anyOpen = () => document.querySelector(".sheet-overlay.open, .nm-overlay:not(.closing), .th-overlay.open, .tx-big, #bankPage");
  function sideScroller(el) {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 4) { const o = getComputedStyle(el).overflowX; if (o === "auto" || o === "scroll") return true; }
    }
    return false;
  }
  let g = null;
  document.addEventListener("touchstart", (e) => {
    g = null;
    if (e.touches.length !== 1) return;
    const t = e.touches[0], w = innerWidth;
    if (t.clientX < 24 || t.clientX > w - 24) return;            // the phone's own back gesture lives at the edges
    const tgt = e.target;
    if (tgt.closest?.(SKIP) && !tgt.closest?.(".banks-page .bs-main, .banks-page .bp-header")) return;
    if (anyOpen() && !banksOpen()) return;
    if (sideScroller(tgt)) return;
    const row = tgt.closest?.(".entry");
    g = { x: t.clientX, y: t.clientY, t: Date.now(), dx: 0, dir: "", row: !!row, rowOpen: !!row?.classList.contains("swiped"), };
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!g) return;
    const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (!g.dir) {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      g.dir = Math.abs(dx) > Math.abs(dy) * 1.4 ? "x" : "y";
      if (g.dir === "y") { g = null; return; }
    }
    // a row's own swipe: left opens its delete button, so only a swipe right (on a closed row) moves sections
    if (g.row && (dx < 0 || g.rowOpen)) { g = null; return; }
    g.dx = dx;
  }, { passive: true });
  document.addEventListener("touchend", () => {
    if (!g) return;
    const { dx, t, dir } = g; g = null;
    if (dir !== "x") return;
    // a short quick flick is enough; a slow swipe needs about a sixth of the screen
    const fast = Math.abs(dx) / Math.max(1, Date.now() - t) > 0.3;
    const far = Math.abs(dx) > Math.min(70, innerWidth * 0.18);
    if (far || (fast && Math.abs(dx) > 30)) step(dx < 0 ? 1 : -1);
  }, { passive: true });
  document.addEventListener("touchcancel", () => { g = null; }, { passive: true });

  /* ── the sliding pill under the active tab ──────── */
  let pill = null, lastActive = "";
  function place() {
    const b = bar(); if (!b) return;
    if (!pill || !b.contains(pill)) { pill = document.createElement("span"); pill.className = "tab-pill"; pill.setAttribute("aria-hidden", "true"); b.prepend(pill); b.classList.add("has-pill"); }
    const v = current(), a = tab(v) && shown(tab(v)) ? tab(v) : b.querySelector(".tab-item.active");
    b.querySelectorAll(".tab-item").forEach((x) => { const on = x === a; x.classList.toggle("is-on", on); x.setAttribute("aria-current", on ? "page" : "false"); });
    if (!a) { pill.style.opacity = "0"; return; }
    pill.style.opacity = "1";
    pill.style.width = a.offsetWidth + "px";
    pill.style.transform = `translate3d(${a.offsetLeft}px,0,0)`;
    if (lastActive && lastActive !== v && !reduce.matches) { a.classList.remove("pop"); void a.offsetWidth; a.classList.add("pop"); setTimeout(() => a.classList.remove("pop"), 450); }
    lastActive = v;
  }
  // tapping a tab: slide the page in from the right side too
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.(".tab-bar .tab-item"); if (!t) return;
    const list = sections(), from = list.indexOf(current()), to = list.indexOf(t.dataset.view);
    // on the Banks page, another tab first closes Banks
    if (banksOpen() && t.dataset.view !== "banks" && e.isTrusted) { e.stopImmediatePropagation(); e.preventDefault(); go(t.dataset.view, to > from ? 1 : -1); return; }
    if (banksOpen() && t.dataset.view === "banks") return;
    setTimeout(() => {
      place();
      if (from !== to && from >= 0 && to >= 0 && !busy) slideIn(t.dataset.view, to > from ? 1 : -1);
    }, 30);
  }, true);

  function start() {
    let tries = 0;
    const t = setInterval(() => { place(); if ((tab("banks") && pill) || ++tries > 30) clearInterval(t); }, 300);
    // only what changes the section: the three views, and the Banks page coming and going
    let queued = false;
    const soon = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; place(); }); };
    const views = new MutationObserver(soon);
    document.querySelectorAll(".view").forEach((v) => views.observe(v, { attributes: true, attributeFilter: ["class"] }));
    new MutationObserver(() => { soon(); setTimeout(place, 80); const p = document.getElementById("banksPage"); if (p) views.observe(p, { attributes: true, attributeFilter: ["class"] }); }).observe(document.body, { childList: true });
    addEventListener("resize", () => requestAnimationFrame(place));
    addEventListener("popstate", () => setTimeout(place, 320));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.plnrSwipe = { go, step, place };
})();
