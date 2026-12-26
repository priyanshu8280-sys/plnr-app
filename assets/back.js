/* plnr. Back (swipe or button) closes only what is on top: a pop-up window first, then Planner / Tasks go
   back to Budget. Only on Budget with nothing open does it leave plnr.
   Each open window gets one history step ({win: id}). The app's own sheets and full pages push their own
   steps; this file leaves those alone and only keeps its steps in line with what is really open. */
(() => {
  const push = history.pushState.bind(history), goBack = history.back.bind(history);
  const WINDOWS = ".nm-overlay:not(.closing):not(#obOverlay), .tx-big, .th-overlay.open";
  const TAB = {};                    // stands for "on Planner or Tasks"
  const byId = new Map();            // step id → the window it closes
  let last = history.state, own = false, app = false, timer = 0;

  history.pushState = (s, ...r) => { push(s, ...r); last = history.state; };
  history.back = () => { app = true; wait(); goBack(); };
  const wait = () => { clearTimeout(timer); timer = setTimeout(() => { own = app = false; settle(); }, 700); };   // a back that never arrived

  const live = () => {
    const v = document.querySelector(".view.active");
    return [...(v && v.id !== "viewBudget" ? [TAB] : []), ...document.querySelectorAll(WINDOWS)];
  };
  const mark = (el, id) => { byId.set(id, el); if (el !== TAB) watch.observe(el, { attributes: true, attributeFilter: ["class"] }); };
  const step = (el) => { const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); push({ win: id }, ""); last = history.state; mark(el, id); };

  /** One step per open window; a step whose window was closed another way (✕, Done) is taken off again. */
  function settle() {
    if (own || app) return;          // a back is on its way: again when it lands
    const open = live();
    for (const [id, el] of byId) if (!open.includes(el)) byId.delete(id);
    const known = new Set(byId.values()), fresh = open.filter((el) => !known.has(el)), top = history.state?.win;
    const spare = top && !byId.has(top);
    if (fresh.length) { if (spare) mark(fresh.shift(), top); fresh.forEach(step); }
    else if (spare) { own = true; wait(); goBack(); }
  }

  function close(el) {
    if (el === TAB) { document.querySelector('.tab-item[data-view="budget"]')?.click(); return; }
    const shut = () => !el.isConnected || !el.matches(WINDOWS);
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));   // same as tapping outside it
    if (!shut()) el.querySelector(".al-x")?.click();
    if (!shut()) el.remove();
  }

  addEventListener("popstate", (e) => {
    const left = last, mine = own, asked = app;
    last = e.state; own = app = false; clearTimeout(timer);
    if (mine) { e.stopImmediatePropagation(); settle(); return; }
    if (!left?.win) { setTimeout(settle, 0); return; }              // a sheet or page of the app: it closes itself
    e.stopImmediatePropagation();
    const el = byId.get(left.win), isOpen = el && live().includes(el);
    byId.delete(left.win);
    if (asked) {                     // the app wanted its own page closed, not this step
      if (isOpen) step(el); else history.back();
      return;
    }
    if (isOpen) close(el);
    setTimeout(settle, 0);
  }, true);

  const watch = new MutationObserver(settle);
  function start() {
    watch.observe(document.body, { childList: true });
    document.querySelectorAll(".view, .th-overlay").forEach((v) => watch.observe(v, { attributes: true, attributeFilter: ["class"] }));
    settle();
  }
  // Steps left from before a reload: nothing is open any more
  const old = (s) => s && (s.win || s.plnr || s.bankPage || s.banksPage || s.cpPage);
  addEventListener("load", () => { if (old(history.state) && !document.querySelector(".bank-page, .cp-page, .sheet-overlay.open")) { own = true; wait(); goBack(); } start(); });
})();
