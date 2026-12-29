/* plnr. Look helpers (see look.css)
   - Marks an empty Planner month so its rows of zeros stay hidden.
   - Lets cards and rows ease in once when a screen opens (not on every update).
   - Marks the task you just ticked, so only that one animates. */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

  /* empty Planner month */
  const mark = () => {
    const v = document.getElementById("viewPlanner"); if (!v) return;
    const total = parseInt(v.querySelector(".p-stat .p-stat-val")?.textContent || "0", 10) || 0;
    v.classList.toggle("pl-empty", total === 0);
  };
  let q = false;
  const soon = () => { if (q) return; q = true; requestAnimationFrame(() => { q = false; mark(); }); };

  /* ease in once: the container gets .lk-in for a moment, then it is taken off */
  function easeIn(el, cls = "lk-in", ms = 700) {
    if (!el || reduce.matches) return;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    clearTimeout(el._lk); el._lk = setTimeout(() => el.classList.remove(cls), ms);
  }
  const screenOf = (view) => view === "budget" ? document.querySelector("#viewBudget .main") : document.querySelector(`#view${view[0].toUpperCase()}${view.slice(1)} .p-main, #view${view[0].toUpperCase()}${view.slice(1)} .t-main, #view${view[0].toUpperCase()}${view.slice(1)} > :last-child`);
  function opened(view) {
    if (view === "banks") { setTimeout(() => easeIn(document.querySelector("#banksPage .bs-main")), 30); return; }
    const el = screenOf(view); easeIn(el);
    if (view === "budget") easeIn(document.querySelector("#simpleHome .sm-list"), "lk-rows", 900);
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.(".tab-bar .tab-item"); if (t) setTimeout(() => opened(t.dataset.view), 40);
    // a task tick: remember which one, and mark it once the list is drawn again
    const tog = e.target.closest?.("[data-tog]");
    if (tog) { const id = tog.dataset.tog; [60, 160].forEach((ms) => setTimeout(() => document.querySelectorAll(`[data-tid="${CSS.escape(id)}"]`).forEach((x) => { if (!x.classList.contains("lk-ticked")) { x.classList.add("lk-ticked"); setTimeout(() => x.classList.remove("lk-ticked"), 600); } }), ms)); }
  }, true);   // first, before plnr's own handlers (some stop the tap from going further)

  function start() {
    const v = document.getElementById("viewPlanner");
    if (!v) { setTimeout(start, 300); return; }
    new MutationObserver(soon).observe(v, { childList: true, subtree: true, characterData: true });
    mark();
    // first open of plnr: Budget eases in after the splash
    setTimeout(() => opened("budget"), 350);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.plnrLook = { opened };
})();
