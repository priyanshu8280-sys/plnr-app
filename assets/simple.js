/* plnr. Simple view (phones, on by default): one calm home screen.
   What's left → two buttons (I spent / I got money) → your latest entries. Charts, category cards, banks and the
   Today tiles are all still there behind "Charts and details". Nothing is removed; Settings → Simple view turns it off.
   theme-init.js puts html.simple on before the first paint, so the full screen never flashes. */
(() => {
  const KEY = "plnr-view-v1";                       // "full" = show everything (this device only)
  const phone = matchMedia("(max-width: 65.99rem)");
  const root = document.documentElement;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const rupees = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const FEW = 5;
  const wanted = () => localStorage.getItem(KEY) !== "full";
  const on = () => root.classList.contains("simple");
  let all = false;

  function apply() {
    root.classList.toggle("simple", phone.matches && wanted());
    if (!on()) root.classList.remove("simple-open");
    render(); settingsLabel();
  }

  /** The month on screen ("Income by category · December 2026" → 2026-12). */
  function shownMonth() {
    const m = /·\s*([A-Za-z]+)\s+(\d{4})/.exec($("incBdTitle")?.textContent || "");
    const i = m ? MONTHS.indexOf(m[1]) : -1;
    return i >= 0 ? `${m[2]}-${pad(i + 1)}` : iso(new Date()).slice(0, 7);
  }
  function dayName(date) {
    const now = new Date(), y = new Date(); y.setDate(now.getDate() - 1);
    if (date === iso(now)) return "Today";
    if (date === iso(y)) return "Yesterday";
    const [, m, d] = date.split("-");
    return `${+d} ${MONTHS[+m - 1].slice(0, 3)}`;
  }
  const nameOf = (t) => t.info?.party || (t.desc || "").replace(/^UPI~.*?---\s*/, "").trim() || t.category || (t.kind === "income" ? "Money in" : "Spending");

  /** Typed and tracked entries of a month, plus the ones that repeat every month (rent, salary). Newest first. */
  function entries(ym) {
    const list = (window.plnrTxList?.() || []).filter((t) => t.ym === ym);
    try {
      const v = JSON.parse(localStorage.getItem("plnr-v5") || "{}");
      const last = new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate();
      for (const [key, kind] of [["fixedIncomes", "income"], ["fixedExpenses", "expense"]])
        for (const f of v[key] || []) {
          if ((f.startMonth && f.startMonth > ym) || (f.endMonth && f.endMonth < ym)) continue;
          list.push({ ...f, kind, fixed: true, date: `${ym}-${pad(Math.min(+f.day || 1, last))}` });
        }
    } catch {}
    return list.map((t, i) => [t, i]).sort((a, b) => (b[0].date || "").localeCompare(a[0].date || "") || b[1] - a[1]).map(([t]) => t);
  }

  /** Things that need you, in plain words. At most two, so it never becomes a wall. */
  function needs() {
    const out = [], n = parseInt($("checksBar")?.querySelector("b")?.textContent, 10);
    if (n > 0) out.push(["checks", `${n} thing${n === 1 ? "" : "s"} to check in your banks`]);
    const ask = window.plnrAsk?.list?.()?.length || 0;
    if (ask) out.push(["ask", ask === 1 ? "What was 1 payment for?" : `What were ${ask} payments for?`]);
    for (const d of window.plnrToday?.dueSoon?.(3) || []) {
      const what = (d.f.desc || "").replace(/^UPI~.*?---\s*/, "").trim() || d.f.category || "Payment";
      out.push(["due", `${what} ${rupees(d.f.amount)} · due ${d.inDays === 0 ? "today" : d.inDays === 1 ? "tomorrow" : `in ${d.inDays} days`}`]);
    }
    if (!root.classList.contains("no-tasks")) try {
      const t = JSON.parse(localStorage.getItem("plnr-tasks-v1") || "[]").filter((x) => x && x.date === iso(new Date()) && !x.done && !x.completed).length;
      if (t) out.push(["tasks", `${t} task${t === 1 ? "" : "s"} for today`]);
    } catch {}
    return out.slice(0, 2);
  }

  /** With banks added: safe and unsafe money, and how your money adds up (calculator check). Shows only; saves nothing. */
  function moneyCard() {
    const A = window.plnrAccounts, k = window.plnrCalc?.known?.(), now = window.plnrMoneyNow?.();
    if (!A?.load().length || !k || !now || root.classList.contains("no-accounts")) return "";
    const t = A.totals(), I = window.plnrIcons || {}, calc = now.from === "calc", s = calc ? window.plnrCalc.state() : null;
    const money = (n) => (n < 0 ? "−" : "") + rupees(Math.abs(n));
    const gap = Math.round((now.total - k.total) * 100) / 100, shut = localStorage.getItem("plnr-calc-shut") === "1";
    const line = (name, v) => `<div><span>${name}</span><b>${v}</b></div>`;
    return `<div class="card sm-money">
      <div class="sm-tiles">
        <button type="button" class="sm-tile safe" data-money="safe"><span>${I.SHIELD_OK || ""}Safe money</span><b>${money(t.safe)}</b></button>
        <button type="button" class="sm-tile risk" data-money="risk"><span>${I.SHIELD_RISK || ""}Unsafe money</span><b>${money(t.risk)}</b></button>
      </div>
      <button type="button" class="sm-calc" data-go="calc" aria-expanded="${!shut}"><span>${calc ? "Calculator" : "Your money"}${s?.at ? `<small>checked ${esc(dayName(iso(new Date(s.at))).toLowerCase())}</small>` : ""}</span><b>${shut ? money(now.total) : ""}<i aria-hidden="true">${shut ? "⌄" : "⌃"}</i></b></button>
      ${shut ? "" : `<div class="sm-sum">
        ${line("All banks", money(k.banks))}
        ${k.lent ? line("Lent out", "+" + rupees(k.lent)) : ""}
        ${k.cash ? line("Cash / on hold", "+" + rupees(k.cash)) : ""}
        ${calc && Math.abs(gap) >= 1 ? line(gap < 0 ? "Less on your calculator" : "More on your calculator", (gap < 0 ? "−" : "+") + rupees(Math.abs(gap))) : ""}
        ${calc && gap >= 1 ? `<button type="button" class="sm-gaplent" data-go="gaplent" data-amt="${gap}">Someone has this ${rupees(gap)}? Put it in Lent ›</button>` : ""}
        <div class="eq"><span>Your money</span><b>${money(now.total)}</b></div>
        ${k.owe ? `<p>You also owe ${rupees(k.owe)}. It isn't taken off here.</p>` : ""}
        <div class="sm-links"><button type="button" data-go="check">Check with calculator</button>${k.lent || k.cash || k.owe ? `<button type="button" data-go="debts">Lent, cash and owed</button>` : ""}</div>
      </div>`}
    </div>`;
  }

  // a coloured first letter for each row: the same name always gets the same colour
  const initial = (n) => (String(n || "").trim().match(/[A-Za-z0-9]/) || ["•"])[0].toUpperCase();
  // green is kept for money in, so names get any colour but green
  const hue = (n) => { let h = 0; for (const c of String(n || "").toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 270; return h < 75 ? h : h + 90; };

  function render() {
    const hero = $("hero");
    if (!hero) return false;
    let el = $("simpleHome");
    if (!on()) { el?.remove(); return true; }
    if (!el) {
      el = document.createElement("section");
      el.id = "simpleHome"; el.setAttribute("aria-label", "This month");
      el.addEventListener("click", onClick);
    }
    if (hero.nextElementSibling !== el) hero.after(el);
    root.classList.toggle("sm-nobanks", !window.plnrAccounts?.load?.().length);

    const ym = shownMonth(), thisMonth = ym === iso(new Date()).slice(0, 7), list = entries(ym);
    const perDay = thisMonth ? document.querySelector("#todayCard .td-key .td-v")?.textContent || "" : "";
    const show = all ? list : list.slice(0, FEW);
    const open = root.classList.contains("simple-open");
    const html = `
      ${list.length && perDay && perDay !== "₹0" ? `<button type="button" class="sm-day" data-go="safe">You can spend <b>${esc(perDay)} a day</b></button>` : ""}
      <div class="sm-acts">
        <button type="button" class="sm-act out" data-go="out"><span aria-hidden="true">−</span>I spent</button>
        <button type="button" class="sm-act in" data-go="in"><span aria-hidden="true">+</span>I got money</button>
        <button type="button" class="sm-act lend" data-go="lend"><span aria-hidden="true">↗</span>I lent</button>
        <button type="button" class="sm-act shot" data-go="shot" aria-label="Add from a photo or screenshot"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1.2-1.8h6.2L16.300 6h1.200A2.500 2.500 0 0 1 20 8.500v8a2.500 2.500 0 0 1-2.500 2.500h-11A2.500 2.500 0 0 1 4 16.500z"/><circle cx="12" cy="12.300" r="3.400"/></svg></button>
      </div>
      ${needs().map(([go, text]) => `<button type="button" class="sm-need" data-go="${go}"><span>${esc(text)}</span><i aria-hidden="true">›</i></button>`).join("")}
      ${thisMonth ? moneyCard() : ""}
      <div class="card sm-list">
        <div class="sm-head"><h2>${thisMonth ? "This month" : MONTHS[+ym.slice(5) - 1]}</h2>${list.length ? `<span>In <b>${esc($("sumIncome")?.textContent || "₹0")}</b> · Out <b>${esc($("sumExpenses")?.textContent || "₹0")}</b></span>` : ""}</div>
        ${show.map((t) => `<button type="button" class="sm-row ${t.kind === "income" ? "in" : ""}" data-kind="${t.kind}" data-id="${esc(t.id)}"${t.fixed ? " data-fixed" : ""}>
          <span class="sm-av" style="--h:${hue(nameOf(t))}" aria-hidden="true">${esc(initial(nameOf(t)))}</span>
          <span class="sm-who"><b>${esc(nameOf(t))}</b><small>${esc([dayName(t.date), t.fixed ? "every month" : t.category && t.category !== nameOf(t) ? t.category : ""].filter(Boolean).join(" · "))}</small></span>
          <span class="sm-amt">${t.kind === "income" ? "+" : ""}${rupees(t.amount)}</span></button>`).join("")
          || `<p class="sm-empty">Nothing here yet.<br>Tap <b>I spent</b> to add your first one.</p>`}
        ${list.length > FEW ? `<button type="button" class="sm-all" data-go="all">${all ? "Show less" : `See all ${list.length}`}</button>` : ""}
      </div>
      <button type="button" class="sm-more" data-go="more" aria-expanded="${open}">${open ? "Hide charts and details" : "Charts and details"}<i aria-hidden="true">${open ? "⌃" : "⌄"}</i></button>`;
    if (el._html !== html) { el._html = html; el.innerHTML = html; }
    return true;
  }

  function onClick(e) {
    const row = e.target.closest(".sm-row");
    if (row) {
      if (!row.hasAttribute("data-fixed")) { window.plnrEditTx?.(row.dataset.kind, row.dataset.id); return; }
      openDetails(true);                              // repeating entries are edited in their own card
      const c = $(row.dataset.kind === "income" ? "incomeCard" : "expenseCard");
      c?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    const go = e.target.closest("[data-go]")?.dataset.go;
    if (go === "out") $("addExpenseBtn")?.click();
    else if (go === "in") $("addIncomeBtn")?.click();
    else if (go === "shot") window.plnrScan?.choose();
    else if (go === "safe") window.plnrDaily?.showSafe();
    else if (go === "checks") window.plnrChecks?.open();
    else if (go === "ask") window.plnrAsk?.open();
    else if (go === "tasks") document.querySelector('.tab-item[data-view="tasks"]')?.click();
    else if (go === "due") openDetails(true);
    else if (go === "calc") { localStorage.setItem("plnr-calc-shut", localStorage.getItem("plnr-calc-shut") === "1" ? "0" : "1"); render(); }
    else if (go === "check") window.plnrCalc?.ask("", window.plnrMoneyNow?.().total ?? 0);
    else if (go === "debts") window.plnrDebts?.open();
    else if (go === "lend") window.plnrDebts?.lend();
    else if (go === "gaplent") window.plnrDebts?.lend({ amount: +e.target.closest("[data-go]").dataset.amt || 0, fromCalc: true });
    else if (go === "all") { all = !all; render(); }
    else if (go === "more") openDetails(!root.classList.contains("simple-open"));
  }
  function openDetails(open) {
    root.classList.toggle("simple-open", open);
    render();
    // the charts were drawn while hidden (0 wide): draw them again at their real size
    if (open) requestAnimationFrame(() => { window.dispatchEvent(new Event("resize")); window.plnrRedraw?.(); });
  }

  /* ── Add sheet: amount and category. Date, note and "every month" wait behind one line. ── */
  function sheetLine() {
    const sheet = $("sheet"), acts = sheet?.querySelector(".sheet-actions");
    if (!acts) return;
    let b = $("smSheetMore");
    if (!b) {
      b = document.createElement("button");
      b.type = "button"; b.id = "smSheetMore"; b.className = "sm-sheetmore";
      b.addEventListener("click", () => sheet.classList.add("sm-full"));
      acts.before(b);
      const s = document.createElement("button");
      s.type = "button"; s.id = "smScan"; s.className = "sm-sheetmore"; s.textContent = "Fill from a photo or screenshot";
      s.addEventListener("click", () => { $("btnCancel")?.click(); setTimeout(() => window.plnrScan?.choose(), 250); });
      acts.before(s);
    }
    const date = $("fDate")?.value;
    b.textContent = `${date ? dayName(date) : "Today"} · Change date or add a note`;
  }
  function watchSheet() {
    const sheet = $("sheet");
    if (!sheet) return;
    let was = false;
    new MutationObserver(() => {
      const open = sheet.classList.contains("open");
      if (open && !was) {
        const editing = !$("btnDel")?.classList.contains("hidden");
        sheet.classList.toggle("sm-full", editing);     // editing shows every field
        sheet.classList.toggle("sm-editing", editing);
        sheetLine();
      }
      was = open;
    }).observe(sheet, { attributes: true, attributeFilter: ["class"] });
  }

  /* ── Settings: the everyday few first, the rest under "More settings" ── */
  const EVERYDAY = ["settingsGoogle", "settingsName", "settingsTheme", "settingsPay", "settingsCats", "settingsNotify"];
  function rowOf(id, label, onTap) {
    const row = document.createElement("div");
    row.className = "settings-item"; row.id = id; row.tabIndex = 0; row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">${label}</span><span class="si-arrow"><span class="si-sub"></span> ›</span>`;
    row.addEventListener("click", onTap);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onTap(); } });
    return row;
  }
  function settingsLabel() {
    const v = $("settingsSimple")?.querySelector(".si-sub"); if (v) v.textContent = wanted() ? "On" : "Off · showing everything";
    const m = $("settingsMore")?.querySelector(".si-sub"); if (m) m.textContent = $("settingsSheet")?.classList.contains("sm-allset") ? "Hide" : "Backup, banks, reminders";
  }
  function arrangeSettings() {
    const clear = $("settingsClear");
    if (!clear) return;
    if (!$("settingsSimple")) clear.before(rowOf("settingsSimple", "Simple view", () => {
      localStorage.setItem(KEY, wanted() ? "full" : "simple"); apply(); arrangeSettings();
      window.plnrNotify?.show(wanted() ? { title: "Simple view is on", body: "Just what's left and your latest entries.", tone: "good" } : { title: "Showing everything", body: "Charts, tiles and every setting are back.", tone: "good" });
    }));
    if (!$("settingsMore")) clear.before(rowOf("settingsMore", "More settings", () => { $("settingsSheet").classList.toggle("sm-allset"); settingsLabel(); }));
    if (on()) {
      const top = [...EVERYDAY.map($), $("settingsSimple"), $("settingsMore")].filter(Boolean);
      const first = clear.parentNode.querySelector(".settings-item");
      if (first !== top[0] || top.some((r, i) => i && top[i - 1].nextElementSibling !== r)) { const mark = document.createComment(""); first.before(mark); mark.before(...top); mark.remove(); }
      top.forEach((r) => r.classList.add("sm-keep"));
    }
    settingsLabel();
  }

  window.plnrSimple = { render, apply, on };

  function init() {
    apply(); watchSheet();
    phone.addEventListener("change", apply);
    $("settingsBtn")?.addEventListener("click", () => { $("settingsSheet")?.classList.remove("sm-allset"); arrangeSettings(); });
    // Follow the budget: anything that redraws the lists or totals updates this screen too.
    let t = 0;
    const soon = () => { if (!t) t = setTimeout(() => { t = 0; render(); }, 60); };
    const o = new MutationObserver(soon);
    for (const id of ["incomeList", "expenseList", "sumIncome", "sumExpenses", "incBdTitle"]) if ($(id)) o.observe($(id), { childList: true, characterData: true, subtree: true });
    document.addEventListener("visibilitychange", soon);
    // Bank balances, payments, debts and the calculator check change this screen as well
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { set.call(this, k, v); if (this === localStorage && /^plnr-(accounts|alerts|debts|calc|tasks)-v1$/.test(k)) setTimeout(soon, 120); };
    const td = new MutationObserver(soon);
    let tries = 0;
    const wait = setInterval(() => {
      render();
      if ($("todayCard") && !td._on) { td._on = true; td.observe($("todayCard"), { childList: true }); }
      if ((td._on && $("simpleHome")) || ++tries > 40) clearInterval(wait);
    }, 250);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
