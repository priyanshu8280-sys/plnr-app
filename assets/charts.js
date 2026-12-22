/* plnr. Charts: an animated "Income vs Expenses" ring (plnr.'s own daily chart stays as it is). The category breakdowns move to their own card lower down. */
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const rupees = (n) => (n < 0 ? "−" : "") + "₹" + Math.abs(Math.round(Number(n) || 0)).toLocaleString("en-IN");
  const json = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch { return d; } };
  const pad = (n) => String(n).padStart(2, "0");
  const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** The month the Budget page shows (from its "Left to spend · December 2026" label). */
  function shownYm() {
    const t = (document.getElementById("heroLabel")?.textContent || "").toLowerCase();
    const m = MONTHS.findIndex((x) => t.includes(x)), y = (/(\d{4})/.exec(t) || [])[1];
    const d = new Date();
    return m >= 0 && y ? `${y}-${pad(m + 1)}` : `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  }
  function series(ym) {
    const v = json("plnr-v5", {}), mo = v.months?.[ym] || {};
    const [y, m] = ym.split("-").map(Number), days = new Date(y, m, 0).getDate();
    const active = (f) => (!f.startMonth || f.startMonth <= ym) && (!f.endMonth || f.endMonth >= ym);
    const inc = Array(days).fill(0), exp = Array(days).fill(0);
    const fixedIn = (v.fixedIncomes || []).filter(active).reduce((s, f) => s + (+f.amount || 0), 0);
    const fixedOut = (v.fixedExpenses || []).filter(active).reduce((s, f) => s + (+f.amount || 0), 0);
    for (const t of mo.incomes || []) { const d = +String(t.date || "").slice(8, 10); if (d >= 1 && d <= days) inc[d - 1] += +t.amount || 0; }
    for (const t of mo.expenses || []) { const d = +String(t.date || "").slice(8, 10); if (d >= 1 && d <= days) exp[d - 1] += +t.amount || 0; }
    // Fixed monthly amounts are spread across the month, as plnr. does.
    for (let i = 0; i < days; i++) { inc[i] += fixedIn / days; exp[i] += fixedOut / days; }
    const totalIn = inc.reduce((a, b) => a + b, 0), totalOut = exp.reduce((a, b) => a + b, 0);
    return { y, m, days, inc, exp, totalIn, totalOut };
  }
  const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); parent?.appendChild(e); return e; };

  /* ── Ring ── */
  function ring(s) {
    const wrap = document.querySelector(".donut-wrap");
    if (!wrap) return;
    let svg = wrap.querySelector(".pc-ring");
    if (!svg) { svg = el("svg", { class: "pc-ring", viewBox: "0 0 200 200", "aria-hidden": "true" }); wrap.prepend(svg); }
    svg.innerHTML = "";
    const R = 80, C = 2 * Math.PI * R;
    el("circle", { cx: 100, cy: 100, r: R, class: "pc-track" }, svg);
    const spent = s.totalIn > 0 ? Math.min(1, s.totalOut / s.totalIn) : s.totalOut > 0 ? 1 : 0;
    const left = s.totalIn > 0 ? 1 - spent : 0;
    const gap = 4;
    const seg = (frac, off, cls) => {
      if (frac <= 0) return;
      const len = Math.max(0, frac * C - gap);
      const c = el("circle", { cx: 100, cy: 100, r: R, class: cls, "stroke-dasharray": `${len} ${C}`, "stroke-dashoffset": String(-off * C), transform: "rotate(-90 100 100)" }, svg);
      if (!reduce) { c.style.setProperty("--len", len); c.style.setProperty("--C", C); c.classList.add("pc-draw"); }
    };
    seg(left, 0, "pc-left");
    seg(spent, left, "pc-spent");
    // Tick where today is, if this is the current month.
    const now = new Date();
    if (now.getFullYear() === s.y && now.getMonth() + 1 === s.m) {
      const a = (now.getDate() / s.days) * 2 * Math.PI - Math.PI / 2;
      el("circle", { cx: 100 + (R + 15) * Math.cos(a), cy: 100 + (R + 15) * Math.sin(a), r: 3.5, class: "pc-today" }, svg);
    }
    wrap.classList.add("pc-on");
  }

  /* ── Category breakdowns: their own card, lower down ── */
  function moveBreakdowns() {
    const main = document.getElementById("incomeCard")?.parentNode;
    const bds = [...document.querySelectorAll(".budget-insights-card .breakdown")];
    if (!main || !bds.length || document.getElementById("bdCard")) return;
    const card = document.createElement("div");
    card.id = "bdCard"; card.className = "card budget-insights-card bd-card";
    bds.forEach((b) => card.appendChild(b));      // the app keeps filling them by id
    const hist = document.getElementById("budgetHistory");
    hist ? main.insertBefore(card, hist) : main.appendChild(card);
  }

  let pending = 0, lastKey = "";
  function draw(force) {
    pending = 0;
    const ym = shownYm(), s = series(ym);
    const key = ym + "|" + s.totalIn + "|" + s.totalOut;
    if (!force && key === lastKey) return;
    lastKey = key;
    moveBreakdowns(); ring(s);
  }
  const soon = (force) => { if (!pending) pending = setTimeout(() => draw(force), 120); };
  window.plnrCharts = { draw: () => draw(true) };


  function init() {
    let tries = 0;
    const t = setInterval(() => { if (document.querySelector(".month-chart") && document.getElementById("heroLabel")) { draw(true); clearInterval(t); } else if (++tries > 40) clearInterval(t); }, 250);
    // Redraw when the shown month or the numbers change.
    const watch = () => { const h = document.getElementById("heroLabel"), dv = document.getElementById("donutVal"); if (!h || !dv) return setTimeout(watch, 500); const mo = new MutationObserver(() => soon()); mo.observe(h, { childList: true, characterData: true, subtree: true }); mo.observe(dv, { childList: true, characterData: true, subtree: true }); };
    watch();
    let rt = 0; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => draw(true), 200); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
