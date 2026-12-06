// Interactive touches for plnr:
//  - calendar "reveal" glow: the date under the cursor lights up and its
//    neighbours catch a gold edge-light that fades with distance
//  - card spotlight: a soft gold edge-light follows the cursor around cards
//  - tap ripple on dates, buttons and rows
(() => {
  const GRIDS = ["calGrid", "pCalGrid", "monthPickGrid"];
  const RIPPLE =
    ".cal-day:not(.empty), .p-cal-cell, .month-pick-item, .add-btn, .btn-save, .btn-cancel, .btn-del, " +
    ".nav-btn, .icon-btn, .tab-item, .pri-chip, .bd-row, .entry, .expense-cat-head, .settings-item, " +
    ".manage-tab, .fab-option, .fab";
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");

  function attachGrid(grid) {
    if (!grid || grid.dataset.glow) return;
    grid.dataset.glow = "1";
    grid.classList.add("glow-grid");
    let frame = 0, x = 0, y = 0;
    const paint = () => {
      frame = 0;
      for (const cell of grid.children) {
        const r = cell.getBoundingClientRect();
        cell.style.setProperty("--gx", `${x - r.left}px`);
        cell.style.setProperty("--gy", `${y - r.top}px`);
      }
    };
    grid.addEventListener("pointermove", (e) => {
      x = e.clientX;
      y = e.clientY;
      grid.classList.add("glow-on");
      if (!frame) frame = requestAnimationFrame(paint);
    });
    const off = () => grid.classList.remove("glow-on");
    grid.addEventListener("pointerleave", off);
    grid.addEventListener("pointercancel", off);
    grid.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") setTimeout(off, 350); });
  }

  // One listener for all cards (cards are static, but this also covers new ones).
  function setupSpotlight() {
    let current = null, frame = 0, x = 0, y = 0;
    const paint = () => {
      frame = 0;
      if (!current) return;
      const r = current.getBoundingClientRect();
      current.style.setProperty("--sx", `${x - r.left}px`);
      current.style.setProperty("--sy", `${y - r.top}px`);
    };
    document.addEventListener("pointermove", (e) => {
      if (!finePointer.matches) return;
      const card = e.target.closest?.(".card:not(.budget-insights-card), .p-day-panel, .p-stats > *");
      if (card !== current) {
        current?.classList.remove("spot-on");
        current = card;
        if (current) current.classList.add("spot", "spot-on");
      }
      x = e.clientX;
      y = e.clientY;
      if (current && !frame) frame = requestAnimationFrame(paint);
    }, { passive: true });
    document.addEventListener("pointerleave", () => { current?.classList.remove("spot-on"); current = null; });
  }

  function ripple(host, x, y) {
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      const r = host.getBoundingClientRect();
      const wrap = document.createElement("span");
      wrap.className = "rp-wrap";
      const dot = document.createElement("span");
      dot.className = "rp";
      dot.style.left = `${x - r.left}px`;
      dot.style.top = `${y - r.top}px`;
      dot.style.setProperty("--rs", String(Math.ceil((Math.hypot(r.width, r.height) * 2) / 8)));
      wrap.appendChild(dot);
      host.appendChild(wrap);
      dot.addEventListener("animationend", () => wrap.remove(), { once: true });
      setTimeout(() => wrap.remove(), 1000);
  }

  // Mouse: ripple on press. Touch: only on a real tap (finger lifted without moving),
  // so starting a scroll on a row never triggers work mid-scroll.
  function setupRipple() {
    let start = null;
    document.addEventListener("pointerdown", (e) => {
      if (reduceMotion.matches || e.button > 0) return;
      const host = e.target.closest?.(RIPPLE);
      if (!host) return;
      if (e.pointerType === "mouse") ripple(host, e.clientX, e.clientY);
      else start = { host, x: e.clientX, y: e.clientY, t: performance.now() };
    }, { passive: true });
    const cancel = () => { start = null; };
    document.addEventListener("pointercancel", cancel, { passive: true });
    document.addEventListener("pointerup", (e) => {
      if (!start) return;
      const s0 = start;
      start = null;
      if (Math.hypot(e.clientX - s0.x, e.clientY - s0.y) < 10 && performance.now() - s0.t < 600) ripple(s0.host, s0.x, s0.y);
    }, { passive: true });
  }

  document.addEventListener("DOMContentLoaded", () => {
    // The glow and card spotlight follow a mouse; on touch phones they'd only add work while scrolling.
    if (finePointer.matches) {
      GRIDS.forEach((id) => attachGrid(document.getElementById(id)));
      setupSpotlight();
    }
    setupRipple();
  });
})();
