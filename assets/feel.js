/* plnr. Feel: small touches that make it smooth to use every day.
   - A light buzz on taps and saves (phone)
   - Swipe an entry left for Edit / Delete
   - Pull down at the top to sync
   - Faster adding: quick amounts and your recent entries as one-tap chips in the Add sheet
   - Home-screen shortcuts "Add expense" / "Add income" (?add=expense, #view=add-expense) */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const buzz = (ms = 8) => { try { if (!reduce) navigator.vibrate?.(ms); } catch {} };
  const rupees = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  window.plnrBuzz = buzz;

  /* ── Haptics ── */
  const TAPPABLE = "button, .tab-item, .fab, .fab-option, .entry, .al-chip, .settings-item, .acc-row, .ob-opt, .cat-chip, [role=button]";
  document.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse" && e.target.closest?.(TAPPABLE)) buzz(6); }, { passive: true, capture: true });
  document.addEventListener("click", (e) => { if (e.target.closest?.("#btnSave, .nm-save")) buzz(14); }, true);

  /* ── Swipe an entry left: Edit / Delete ── */
  let sw = null, swallowClick = false;
  const closeSwiped = (except) => document.querySelectorAll(".entry.swiped").forEach((x) => { if (x !== except) { x.classList.remove("swiped"); x.style.transform = ""; } });
  document.addEventListener("touchstart", (e) => {
    const row = e.target.closest?.(".entry");
    if (!row || e.target.closest(".entry-acts")) { if (!e.target.closest?.(".entry-acts")) closeSwiped(); return; }
    const t = e.touches[0];
    sw = { row, x: t.clientX, y: t.clientY, dx: 0, dir: "" };
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!sw) return;
    const t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (!sw.dir) { if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return; sw.dir = Math.abs(dx) > Math.abs(dy) ? "x" : "y"; }
    if (sw.dir !== "x") return;
    sw.dx = Math.min(0, dx + (sw.row.classList.contains("swiped") ? -132 : 0));
    sw.row.style.transition = "none";
    sw.row.style.transform = `translateX(${Math.max(-160, sw.dx)}px)`;
  }, { passive: true });
  document.addEventListener("touchend", () => {
    if (!sw) return;
    const { row, dir, dx } = sw; sw = null;
    if (dir !== "x") return;
    swallowClick = true; setTimeout(() => (swallowClick = false), 350);
    row.style.transition = "";
    if (dx < -60) {
      closeSwiped(row);
      if (!row.querySelector(".entry-acts")) {
        const a = document.createElement("div");
        a.className = "entry-acts";
        a.innerHTML = `<button type="button" data-a="edit">Edit</button><button type="button" data-a="del">Delete</button>`;
        row.appendChild(a);
      }
      row.classList.add("swiped"); row.style.transform = "translateX(-132px)"; buzz(10);
    } else { row.classList.remove("swiped"); row.style.transform = ""; }
  });
  document.addEventListener("click", (e) => {
    const act = e.target.closest?.(".entry-acts button");
    if (act) {
      e.stopPropagation(); e.preventDefault();
      const row = act.closest(".entry");
      row.classList.remove("swiped"); row.style.transform = "";
      act.parentNode.remove();
      swallowClick = false;
      row.click();                                   // opens the app's own edit sheet
      if (act.dataset.a === "del") setTimeout(() => document.getElementById("btnDel")?.click(), 260);   // and its own delete (asks first)
      return;
    }
    if (swallowClick && e.target.closest?.(".entry")) { e.stopPropagation(); e.preventDefault(); }
  }, true);

  /* ── Pull down at the top to sync ── */
  let pull = null;
  const scroller = () => document.scrollingElement || document.documentElement;
  const ind = () => {
    let el = document.getElementById("pullSync");
    if (!el) { el = document.createElement("div"); el.id = "pullSync"; el.innerHTML = `<span class="ps-dot"></span><span class="ps-txt"></span>`; document.body.appendChild(el); }
    return el;
  };
  document.addEventListener("touchstart", (e) => {
    if (scroller().scrollTop > 0 || e.target.closest?.(".nm-overlay, .sheet-overlay.open, .entry, canvas, input, textarea, select")) return;
    if (document.querySelector(".sheet-overlay.open, .nm-overlay.open")) return;
    pull = { y: e.touches[0].clientY, d: 0 };
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!pull) return;
    pull.d = e.touches[0].clientY - pull.y;
    if (pull.d <= 0 || scroller().scrollTop > 0) return;
    const el = ind(), p = Math.min(1, pull.d / 90);
    el.style.opacity = String(p); el.style.transform = `translate(-50%, ${Math.min(70, pull.d * 0.6)}px)`;
    el.classList.toggle("ready", p >= 1);
    el.querySelector(".ps-txt").textContent = p >= 1 ? "Release to sync" : "Pull to sync";
  }, { passive: true });
  document.addEventListener("touchend", async () => {
    if (!pull) return;
    const d = pull.d; pull = null;
    const el = document.getElementById("pullSync");
    if (!el) return;
    if (d >= 90) {
      buzz(12);
      el.classList.add("busy"); el.querySelector(".ps-txt").textContent = "Syncing…";
      const signed = !!window.plnrSync?.meta?.().email;
      if (signed) await window.plnrSync.sync("both", { interactive: true }); else window.plnrRedraw?.();
      el.querySelector(".ps-txt").textContent = signed ? "Up to date ✓" : "Refreshed";
      setTimeout(() => { el.style.opacity = "0"; el.style.transform = "translate(-50%, 0)"; el.classList.remove("busy", "ready"); }, 700);
    } else { el.style.opacity = "0"; el.style.transform = "translate(-50%, 0)"; }
  });

  /* ── Faster adding: quick chips in the Add sheet ── */
  function recent(kind) {
    const seen = new Set(), out = [];
    const list = (window.plnrTxList?.() || []).filter((t) => t.kind === kind).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    for (const t of list) {
      const name = (t.desc || "").replace(/^UPI~.*?---\s*/, "").trim();
      const key = (name || t.category || "").toLowerCase();
      if (!key || seen.has(key) || /^unknown/.test(key)) continue;
      seen.add(key); out.push({ name: name || t.category, desc: t.desc, category: t.category, amount: t.amount });
      if (out.length >= 6) break;
    }
    return out;
  }
  function setVal(el, v) { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }
  function pickCategory(name) {
    const chip = [...document.querySelectorAll("#catRow > *")].find((c) => c.textContent.trim().toLowerCase() === String(name || "").toLowerCase());
    chip?.click();
  }
  function enhanceSheet() {
    const sheet = document.getElementById("sheet");
    if (!sheet?.classList.contains("open")) return;
    const adding = document.getElementById("btnDel")?.classList.contains("hidden");
    sheet.querySelectorAll(".qa-row").forEach((x) => x.remove());
    if (!adding) return;
    const kind = /income/i.test(document.getElementById("sheetTitle")?.textContent || "") ? "income" : "expense";
    const amt = document.getElementById("fAmount");
    if (!amt) return;
    const quick = kind === "income" ? [500, 1000, 2000, 5000] : [20, 50, 100, 200, 500];
    const q = document.createElement("div");
    q.className = "qa-row";
    q.innerHTML = quick.map((n) => `<button type="button" class="al-chip" data-amt="${n}">${rupees(n)}</button>`).join("");
    amt.parentNode.appendChild(q);
    q.addEventListener("click", (e) => { const b = e.target.closest("[data-amt]"); if (!b) return; setVal(amt, b.dataset.amt); buzz(8); });
    const r = recent(kind);
    if (r.length) {
      const desc = document.getElementById("fDesc");
      const row = document.createElement("div");
      row.className = "qa-row qa-recent";
      row.innerHTML = `<span class="qa-lbl">Recent</span>` + r.map((x, i) => `<button type="button" class="al-chip" data-i="${i}">${esc(x.name)} <small>${rupees(x.amount)}</small></button>`).join("");
      desc.parentNode.appendChild(row);
      row.addEventListener("click", (e) => {
        const b = e.target.closest("[data-i]"); if (!b) return;
        const x = r[+b.dataset.i];
        setVal(desc, x.desc || x.name); if (!amt.value) setVal(amt, x.amount); pickCategory(x.category); buzz(8);
      });
    }
  }
  let lastOpen = false;
  setInterval(() => { const open = !!document.getElementById("sheet")?.classList.contains("open"); if (open && !lastOpen) enhanceSheet(); lastOpen = open; }, 300);

  /* ── Home-screen shortcuts ── */
  function shortcut() {
    const u = new URL(location.href);
    const want = u.searchParams.get("add") || (/view=add-(expense|income)/.exec(location.hash) || [])[1];
    if (!want) return;
    u.searchParams.delete("add"); if (/view=add-/.test(u.hash)) u.hash = "";
    history.replaceState(null, "", u.toString());
    const go = () => document.getElementById(want === "income" ? "addIncomeBtn" : "addExpenseBtn")?.click();
    const wait = () => (document.getElementById("plnrSplash") || document.getElementById("obOverlay") ? setTimeout(wait, 250) : setTimeout(go, 300));
    wait();
  }
  window.plnrQuickAdd = (k) => document.getElementById(k === "income" ? "addIncomeBtn" : "addExpenseBtn")?.click();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", shortcut); else shortcut();
})();
