/* plnr. PC motion: panels rise in, numbers count up, light follows the mouse,
   and the daily chart is redrawn when its box changes size. PC only. */
(() => {
  const pc = () => matchMedia("(min-width:66rem) and (pointer:fine)").matches;
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const PANELS = ".main > .card:not(.budget-insights-card), .main > .hero, .main .budget-donut, .main .budget-daily, .main .breakdown";
  const NUMS = ".main .hero-amount, .main .td-v, .main .hc-val, .main .donut-center-val, #bankRail .hero-amount";

  /* ── rise in, once, when the page opens ── */
  function riseIn() {
    if (!pc() || still()) return;
    const view = document.querySelector(".view.active") || document;
    const items = [...view.querySelectorAll(PANELS)].filter((el) => el.offsetParent);
    items.sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return (ra.top - rb.top) || (ra.left - rb.left); });
    items.forEach((el, i) => {
      el.style.setProperty("--gi", Math.min(i, 10));
      el.classList.add("g-in");
      el.addEventListener("animationend", () => { el.classList.remove("g-in"); el.style.removeProperty("--gi"); }, { once: true });
    });
  }

  /* ── numbers count up to their value (and between values when they change) ── */
  const last = new Map();          // where each number was last shown, so a redraw doesn't restart from 0
  const mine = new WeakMap();      // text we wrote ourselves, so we don't react to it
  const keyOf = (el) => {
    const host = el.closest("[id]");
    const list = host ? [...host.querySelectorAll(el.className ? "." + [...el.classList].join(".") : el.tagName)] : [];
    return (host ? host.id : "") + "|" + el.className + "|" + list.indexOf(el);
  };
  const parse = (txt) => {
    const m = /^(\D*?)(\d[\d,]*(?:\.\d+)?)(.*)$/s.exec(txt.trim());
    if (!m) return null;
    const n = parseFloat(m[2].replace(/,/g, ""));
    return isFinite(n) ? { pre: m[1], n, post: m[3], dec: (m[2].split(".")[1] || "").length } : null;
  };
  const fmt = (n, dec) => n.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  function count(el, first) {
    if (el.children.length) return;
    const txt = el.textContent;
    if (mine.get(el) === txt) return;
    const p = parse(txt); if (!p) return;
    const tok = (el.__gTok = (el.__gTok || 0) + 1);   // a newer value stops an older count
    const k = keyOf(el);
    const from = el.__gNow != null ? el.__gNow : last.has(k) ? last.get(k) : (first ? 0 : p.n);
    last.set(k, p.n);
    if (from === p.n || !pc() || still()) return;
    const t0 = performance.now(), dur = Math.min(1100, 500 + Math.log10(Math.abs(p.n - from) + 1) * 120);
    let wrote = null;
    const step = (now) => {
      if (!el.isConnected || el.__gTok !== tok) return;
      if (wrote !== null && el.textContent !== wrote) { count(el, false); return; }   // plnr changed it meanwhile
      const t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
      const v = t < 1 ? from + (p.n - from) * e : p.n;
      el.__gNow = t < 1 ? v : null;
      const s = p.pre + fmt(t < 1 && !p.dec ? Math.round(v) : v, p.dec) + p.post;
      mine.set(el, s); el.textContent = s; wrote = s;
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const countAll = (first) => document.querySelectorAll(NUMS).forEach((el) => count(el, first));

  /* ── light follows the mouse inside a panel ── */
  document.addEventListener("pointermove", (e) => {
    if (!pc()) return;
    const el = e.target.closest?.(PANELS); if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", (e.clientX - r.left) + "px");
    el.style.setProperty("--my", (e.clientY - r.top) + "px");
  }, { passive: true });

  /* ── the daily chart is drawn once at its first size; redraw it when its box changes ── */
  let ro, watched, lastW = 0, redrawT;
  function watchChart() {
    const box = document.querySelector(".main .budget-daily");
    if (!box || box === watched || !window.ResizeObserver) return;
    ro?.disconnect(); watched = box; lastW = 0;
    ro = new ResizeObserver(([en]) => {
      const w = Math.round(en.contentRect.width);
      if (!w || w === lastW) return;
      const fresh = !lastW; lastW = w;
      const cv = box.querySelector("canvas");
      const tooWide = cv && cv.getBoundingClientRect().width > w + 1;
      if (fresh && !tooWide) return;
      clearTimeout(redrawT); redrawT = setTimeout(() => window.plnrRedraw?.(), 160);
    });
    ro.observe(box);
  }

  /* ── keep up with plnr's redraws ── */
  let pend = 0;
  new MutationObserver(() => {
    if (pend) return;
    pend = requestAnimationFrame(() => { pend = 0; countAll(false); watchChart(); });
  }).observe(document.body, { childList: true, subtree: true, characterData: true });

  function start() {
    riseIn(); countAll(true); watchChart();
    // a late layout change (fonts, the bank panel) can leave the chart too wide: check once more
    setTimeout(() => {
      const box = document.querySelector(".main .budget-daily"), cv = box?.querySelector("canvas");
      if (box && cv && cv.getBoundingClientRect().width > box.clientWidth) window.plnrRedraw?.();
    }, 900);
  }
  if (document.readyState === "complete") setTimeout(start, 60);
  else addEventListener("load", () => setTimeout(start, 60), { once: true });
})();
