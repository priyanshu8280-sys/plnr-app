/* plnr. Swipe between sections, and a tab bar that moves with you.
   - Swipe left: next section (Budget → Planner → Tasks → Banks). Swipe right: the one before.
   - The page follows your finger a little, then slides in from the side you swiped to.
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
  let busy = false;
  function go(to, dir) {
    const from = current();
    if (busy || to === from || !tab(to)) return;
    busy = true; setTimeout(() => (busy = false), 360);
    buzz(8);
    const slide = () => {
      const el = viewEl(to);
      if (!el || reduce.matches) return;
      el.classList.remove("sw-in-l", "sw-in-r"); void el.offsetWidth;
      el.classList.add(dir > 0 ? "sw-in-l" : "sw-in-r");
      setTimeout(() => el.classList.remove("sw-in-l", "sw-in-r"), 420);
    };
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
  // at the first or last section: a small bounce says "nothing more this way"
  function nudge(dir) {
    const el = viewEl(current()); if (!el || reduce.matches) return;
    el.classList.remove("sw-end-l", "sw-end-r"); void el.offsetWidth;
    el.classList.add(dir > 0 ? "sw-end-l" : "sw-end-r");
    setTimeout(() => el.classList.remove("sw-end-l", "sw-end-r"), 380);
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
    g = { x: t.clientX, y: t.clientY, t: Date.now(), dx: 0, dir: "", row: !!row, rowOpen: !!row?.classList.contains("swiped"), el: viewEl(current()) };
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
    if (g.el && !reduce.matches) {
      const list = sections(), i = list.indexOf(current()), edge = (dx < 0 && i === list.length - 1) || (dx > 0 && i === 0);
      const move = edge ? dx * 0.12 : dx * 0.3;                 // follows the finger, heavier at the ends
      g.el.style.transition = "none";
      g.el.style.transform = `translate3d(${move}px,0,0)`;
      g.el.style.opacity = String(1 - Math.min(0.25, Math.abs(move) / 600));
    }
  }, { passive: true });
  const reset = (el) => { if (!el) return; el.style.transition = "transform .28s cubic-bezier(.2,.9,.3,1.2), opacity .28s"; el.style.transform = ""; el.style.opacity = ""; setTimeout(() => (el.style.transition = ""), 300); };
  document.addEventListener("touchend", () => {
    if (!g) return;
    const { dx, t, el, dir } = g; g = null;
    if (dir !== "x") return;
    const fast = Math.abs(dx) / Math.max(1, Date.now() - t) > 0.5;
    const far = Math.abs(dx) > Math.min(110, innerWidth * 0.26);
    if (el) { el.style.transition = "none"; el.style.transform = ""; el.style.opacity = ""; }
    if ((far || (fast && Math.abs(dx) > 40))) step(dx < 0 ? 1 : -1); else reset(el);
  }, { passive: true });
  document.addEventListener("touchcancel", () => { if (g?.el) reset(g.el); g = null; }, { passive: true });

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
      const el = viewEl(t.dataset.view);
      if (el && from !== to && from >= 0 && to >= 0 && !reduce.matches && !busy) {
        el.classList.remove("sw-in-l", "sw-in-r"); void el.offsetWidth;
        el.classList.add(to > from ? "sw-in-l" : "sw-in-r");
        setTimeout(() => el.classList.remove("sw-in-l", "sw-in-r"), 420);
      }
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
