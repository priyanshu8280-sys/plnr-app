/* plnr. Banks: every bank with its balance beside the Budget page (a right-hand column on wide screens,
   a row of swipeable chips on phones). Tap one for its own page, laid out like Budget:
   balance, money in / out / self transfers for the month, a daily chart, payments by app, and every payment. */
(() => {
  const A = () => window.plnrAccounts;
  const rupees = (n) => (n < 0 ? "−" : "") + "₹" + Math.abs(Math.round(Number(n) || 0)).toLocaleString("en-IN");
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const alerts = () => { try { const a = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
  /* ── Bank logos: the real logo (Google's free icon service, kept by the service worker after the first
     load) over a badge in the bank's colours, which shows if the logo can't load. ── */
  const BRAND = [
    // payment apps (for the income / expense lists grouped by platform)
    [/google pay|\bgpay\b/i, "pay.google.com", "#ffffff", "#1a73e8", "G"], [/phonepe/i, "phonepe.com", "#5f259f", "#fff", "Pe"], [/^paytm$/i, "paytm.com", "#00baf2", "#fff", "PT"],
    [/\bcred\b/i, "cred.club", "#111", "#fff", "CR"], [/^navi\b/i, "navi.com", "#0e1b3d", "#fff", "N"], [/amazon/i, "amazon.in", "#232f3e", "#ff9900", "a"],
    [/whatsapp/i, "whatsapp.com", "#25d366", "#fff", "WA"], [/\bbhim\b/i, "bhimupi.org.in", "#00447c", "#f58220", "B"], [/mobikwik/i, "mobikwik.com", "#1e88e5", "#fff", "MK"],
    [/^atm cash$/i, "", "#334155", "#fff", "ATM"], [/^cash deposit$/i, "", "#166534", "#fff", "₹"],
    [/kotak/i, "kotak.com|kotak.bank.in", "#ed1c24", "#fff", "K"], [/hdfc/i, "hdfcbank.com|hdfc.bank.in", "#004c8f", "#fff", "HD"], [/idfc/i, "idfcfirstbank.com|idfcfirst.bank.in", "#9c1d26", "#fff", "ID"],
    [/canara/i, "canarabank.com|canarabank.bank.in", "#0091d5", "#ffd400", "CB"], [/\bpnb\b|punjab national/i, "pnb.bank.in|pnbindia.in|pnbnet.org.in", "#a20a3a", "#fbbc09", "PNB"], [/axis/i, "axisbank.com|axis.bank.in", "#97144d", "#fff", "AX"],
    [/ujjivan/i, "ujjivansfb.in|ujjivan.bank.in", "#00a5a8", "#fff", "UJ"], [/\byes\b/i, "yesbank.in|yes.bank.in", "#00539b", "#fff", "YES"], [/utkarsh/i, "utkarsh.bank|utkarsh.bank.in|utkarshsmallfinancebank.com", "#f37021", "#fff", "UT"],
    [/\bsbi\b|state bank/i, "sbi.co.in|onlinesbi.sbi|sbi.bank.in", "#2d5fa6", "#fff", "SBI"], [/icici/i, "icicibank.com|icici.bank.in", "#ae282e", "#f58220", "IC"], [/baroda|\bbob\b/i, "bankofbaroda.in|bankofbaroda.bank.in", "#f15a22", "#fff", "BoB"],
    [/union bank/i, "unionbankofindia.co.in", "#1c4f9c", "#e11b22", "UB"], [/indusind/i, "indusind.com", "#8b1e3f", "#fff", "IN"], [/indian overseas|\biob\b/i, "iob.in", "#1f3f8f", "#fff", "IOB"],
    [/indian bank/i, "indianbank.in", "#003a70", "#f7a823", "IB"], [/federal/i, "federalbank.co.in", "#1a3a7a", "#f5a623", "FB"], [/\bau\b/i, "au.bank.in", "#5b2a86", "#f7941d", "AU"],
    [/bank of india/i, "bankofindia.co.in", "#0b4ea2", "#f58220", "BOI"], [/central bank/i, "centralbankofindia.co.in", "#d71920", "#fff", "CBI"], [/paytm/i, "paytmbank.com", "#00baf2", "#fff", "PT"],
    [/airtel/i, "airtel.in", "#e40000", "#fff", "AT"], [/\brbl\b/i, "rblbank.com", "#21409a", "#fff", "RBL"], [/\bidbi\b/i, "idbibank.in", "#00836c", "#f58220", "IDBI"],
    [/bandhan/i, "bandhanbank.com", "#e31e24", "#fff", "BB"], [/equitas/i, "equitasbank.com", "#f37021", "#fff", "EQ"], [/\bdbs\b/i, "dbs.com", "#e2001a", "#fff", "DBS"],
    [/standard chartered/i, "sc.com", "#0473ea", "#38d200", "SC"], [/jupiter/i, "jupiter.money", "#f26b3a", "#fff", "JU"], [/\bfi\b/i, "fi.money", "#00b899", "#fff", "Fi"],
  ];
  // Two free icon services. Each answers an unknown site with a stand-in of a fixed size (Google: a 16px globe,
  // DuckDuckGo: a 48px one), so a picture of exactly that size from that service means "no logo": try the next.
  const SRC = { g: (d) => `https://www.google.com/s2/favicons?domain=${d}&sz=64`, d: (d) => `https://icons.duckduckgo.com/ip3/${d}.ico`, u: (x) => x };
  const STAND_IN = { g: 16, d: 48, u: -1 };
  // Banks whose sites the icon services don't know: a direct picture (Wikimedia Commons, or the bank's own icon) first.
  const DIRECT = [
    [/\bpnb\b|punjab national/i, "https://commons.wikimedia.org/wiki/Special:FilePath/Punjab_National_Bank_new_logo.svg?width=128"],
    [/\byes\b/i, "https://commons.wikimedia.org/wiki/Special:FilePath/Yes_Bank_Logo_in_2024.png?width=128"],
    [/utkarsh/i, "https://www.utkarsh.bank.in/uploads/setting/favicon.png"],
    [/\bbhim\b/i, "https://commons.wikimedia.org/wiki/Special:FilePath/BHIM_logo.svg?width=128"],
    [/ujjivan/i, "https://www.ujjivansfb.bank.in/favicon.ico"],
  ];
  const cut = (t) => { const i = t.indexOf(":"); return [t.slice(0, i), t.slice(i + 1)]; };
  window.plnrLogoLoad = (img, failed) => {
    const [kind] = cut(img.dataset.at || "g:");
    const w = img.naturalWidth;
    if (!failed && w && w !== STAND_IN[kind] && !(kind === "g" && w < 16)) {
      img.parentNode?.classList.add("has-img");
      if (w < 32) img.classList.add("tiny");
      if (img.naturalHeight && w / img.naturalHeight > 1.6) img.classList.add("wide");
      return;
    }
    const next = (img.dataset.next || "").split("|").filter(Boolean);   // "|" never appears in these links
    if (!next.length) { img.remove(); return; }
    img.dataset.next = next.slice(1).join("|");
    img.dataset.at = next[0];
    const [k, d] = cut(next[0]);
    img.src = SRC[k](d);
  };
  function logo(bank, size = "") {
    const name = String(bank || "");
    const b = BRAND.find(([re]) => re.test(name));
    const mark = b ? b[4] : (name.trim()[0] || "?").toUpperCase();
    const style = b ? `--bk:${b[2]};--bk2:${b[3]}` : "";
    const doms = b && b[1] ? b[1].split("|") : [];
    const direct = DIRECT.filter(([re]) => re.test(name)).map(([, u]) => "u:" + u);
    const tries = [...direct, ...doms.flatMap((d) => ["g:" + d, "d:" + d])];
    const [k0, d0] = cut(tries[0] || "g:");
    const img = b && tries.length ? `<img src="${esc(SRC[k0](d0))}" data-at="${esc(tries[0])}" data-next="${esc(tries.slice(1).join("|"))}" alt="" loading="lazy" referrerpolicy="no-referrer" onload="plnrLogoLoad(this)" onerror="plnrLogoLoad(this,1)">` : "";
    return `<span class="bk-logo ${size}" style="${style}" aria-hidden="true"><b>${esc(mark)}</b>${img}</span>`;
  }
  const SH = () => window.plnrIcons || { SHIELD_OK: "", SHIELD_RISK: "" };
  const tagsHtml = (a, status) => [a.use === "business" ? "Business" : "Personal", a.risk === "risk" ? `<span class="tg-risk">${SH().SHIELD_RISK}Unsafe</span>` : `<span class="tg-ok">${SH().SHIELD_OK}Safe</span>`, (status || a.status) === "frozen" ? "Frozen" : ""].filter(Boolean).join(" · ");
  const short = (b) => String(b || "").replace(/\s*(bank|first bank|first)\s*$/i, "").replace(/\s+FIRST$/i, "") || b;

  /** Your accounts, or (before setup) the banks seen in payments. */
  function banks() {
    const acc = A()?.load() || [];
    if (acc.length) return acc.map((a) => ({ id: a.id, a, name: a.bank, acct: a.acct, status: a.status, risk: a.risk }));
    const seen = new Map();
    for (const x of alerts()) {
      if (!x.bank) continue;
      const k = A()?.bankKey(x.bank) || x.bank;
      if (!seen.has(k)) seen.set(k, { id: "seen:" + k, a: null, name: x.bank, acct: x.acct || "" });
    }
    return [...seen.values()];
  }
  function paymentsOf(b, al = alerts()) {
    if (b.a) { const list = A().load(); return al.filter((x) => A().accountFor(x, list)?.id === b.a.id); }
    const k = b.id.slice(5);
    return al.filter((x) => (A()?.bankKey(x.bank) || x.bank) === k);
  }
  const balanceOf = (b) => (b.a ? A().balanceOf(b.a) : { known: false, amount: 0 });

  /* ── The panel beside Budget: "All banks ▾" dropdown → all banks, or one bank's summary ── */
  const SEL = "plnr-rail-bank";   // this device: which bank the panel shows
  let menuOpen = false;
  function renderRail() {
    renderHeroBiz();
    const main = document.getElementById("incomeCard")?.parentNode;
    if (!main || document.documentElement.classList.contains("no-accounts")) return;
    let el = document.getElementById("bankRail");
    if (!el) {
      el = document.createElement("aside");
      el.id = "bankRail"; el.className = "card bank-rail"; el.setAttribute("aria-label", "Your banks");
      main.appendChild(el);
      el.addEventListener("click", onRailClick);
      document.addEventListener("click", (e) => { if (menuOpen && !e.composedPath().includes(el)) { menuOpen = false; renderRail(); } });   // a click outside the panel closes the menu
    }
    const list = banks();
    if (!list.length) { el.innerHTML = `<div class="br-head">Banks</div><button type="button" class="br-empty" data-setup>Add your banks ›</button>`; return; }
    let sel = localStorage.getItem(SEL) || "";
    if (sel && !list.some((b) => b.id === sel)) { sel = ""; localStorage.removeItem(SEL); }
    let total = 0, known = 0;
    const bals = new Map(list.map((b) => { const v = balanceOf(b); if (v.known && b.status !== "frozen") { total += v.amount; known++; } return [b.id, v]; }));
    const t = A()?.load().length ? A().totals() : null;
    const cur = list.find((b) => b.id === sel);
    const menu = `<div class="br-menu ${menuOpen ? "open" : ""}" role="listbox">
        <button type="button" class="br-opt ${!sel ? "on" : ""}" data-pick="" role="option"><span>All banks</span><b>${known ? rupees(total) : ""}</b></button>
        ${list.map((b) => { const v = bals.get(b.id); return `<button type="button" class="br-opt ${sel === b.id ? "on" : ""}" data-pick="${esc(b.id)}" role="option"><span>${esc(short(b.name))}${b.acct ? ` <small>••${esc(String(b.acct).slice(-4))}</small>` : ""}</span><b>${v.known ? rupees(v.amount) : "—"}</b></button>`; }).join("")}
        <button type="button" class="br-opt manage" data-setup><span>Manage banks ›</span></button></div>`;
    const dd = `<div class="br-dd"><button type="button" class="br-ddbtn" data-dd aria-haspopup="listbox" aria-expanded="${menuOpen}"><span>${cur ? esc(short(cur.name)) + (cur.acct ? ` <small>••${esc(String(cur.acct).slice(-4))}</small>` : "") : "All banks"}</span><i aria-hidden="true">▾</i></button>${menu}</div>`;

    if (!cur) {
      const split = t ? [`Personal ${rupees(t.personal)}`, `Business ${rupees(t.business)}`, t.risk ? `<i class="risk">Unsafe ${rupees(t.risk)}</i>` : "", t.frozen ? `<i class="frozen">Frozen ${rupees(t.frozen)}</i>` : ""].filter(Boolean).join(" · ") : "";
      const rows = list.map((b) => {
        const v = bals.get(b.id);
        const tag = b.status === "frozen" ? `<span class="br-tag frozen">frozen</span>` : b.risk === "risk" ? `<span class="br-tag risk">${SH().SHIELD_RISK}unsafe</span>` : "";
        return `<button type="button" class="br-row ${b.status === "frozen" ? "frozen" : ""} ${b.risk === "risk" ? "risk" : ""}" data-b="${esc(b.id)}">
          ${logo(b.name)}
          <span class="br-name">${esc(short(b.name))}${b.acct ? `<small>••${esc(String(b.acct).slice(-4))}</small>` : ""}</span>
          <span class="br-bal">${v.known ? rupees(v.amount) : "—"}${tag}</span></button>`;
      }).join("");
      el.innerHTML = `${dd}<div class="br-total">${known ? rupees(total) : "—"}</div>${split ? `<div class="br-split">${split}</div>` : ""}<div class="br-list">${rows}</div>`;
      return;
    }
    // One bank: its balance, this month in / out, latest payments.
    const v = bals.get(cur.id), now = new Date();
    const pays = paymentsOf(cur).sort((a, b) => b.time - a.time);
    const month = pays.filter((x) => { const d = new Date(x.time); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear() && !x.self; });
    const inn = month.filter((x) => x.kind === "income").reduce((s2, x) => s2 + (+x.amount || 0), 0), out = month.filter((x) => x.kind !== "income").reduce((s2, x) => s2 + (+x.amount || 0), 0);
    const tags = cur.a ? [cur.a.use === "business" ? "Business" : "Personal", cur.a.risk === "risk" ? "Unsafe" : "Safe", cur.a.status === "frozen" ? "Frozen" : ""].filter(Boolean).join(" · ") : "Not set up";
    el.innerHTML = `${dd}
      <div class="br-one ${cur.status === "frozen" ? "frozen" : ""}"><small>${esc(tags)}</small><div class="br-onebal">${v.known ? rupees(v.amount) : "—"}</div></div>
      <div class="br-io"><div><small>In · ${now.toLocaleDateString("en-IN", { month: "short" })}</small><b class="in">+${rupees(inn)}</b></div><div><small>Out · ${now.toLocaleDateString("en-IN", { month: "short" })}</small><b>−${rupees(out)}</b></div></div>
      <div class="br-recent">${pays.slice(0, 5).map((x) => { const inc = x.kind === "income"; return `<button type="button" class="br-pay" data-tx="${esc(x.id)}"><span class="br-payico ${x.self ? "self" : inc ? "in" : ""}">${x.self ? "⇄" : inc ? "↙" : "↗"}</span><span class="br-paywho">${esc(x.party || (inc ? "Money in" : "Money out"))}<small>${esc(new Date(x.time).toLocaleDateString("en-IN", { day: "numeric", month: "short" }))}</small></span><b class="${x.self ? "" : inc ? "in" : ""}">${x.self ? "" : inc ? "+" : "−"}${rupees(x.amount)}</b></button>`; }).join("") || `<div class="bd-empty">No payments yet</div>`}</div>
      <button type="button" class="br-open" data-b="${esc(cur.id)}">Open full page ›</button>`;
  }
  function onRailClick(e) {
    if (e.target.closest("[data-dd]")) { if (isPhone()) { openBanksPage(); return; } menuOpen = !menuOpen; renderRail(); return; }
    const pick = e.target.closest("[data-pick]");
    if (pick) { if (pick.dataset.pick) localStorage.setItem(SEL, pick.dataset.pick); else localStorage.removeItem(SEL); menuOpen = false; window.plnrBuzz?.(8); renderRail(); return; }
    if (e.target.closest("[data-setup]")) { menuOpen = false; renderRail(); A()?.open(); return; }
    const tx = e.target.closest("[data-tx]");
    if (tx) { openTx(tx.dataset.tx); return; }
    const r = e.target.closest("[data-b]");
    if (r) openBank(r.dataset.b);
  }

  /* ── A bank's own page ── */
  let cur = null, ym = "", filter = "all";
  const ymNow = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
  const shiftYm = (s, n) => { const [y, m] = s.split("-").map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
  const ymLabel = (s) => { const [y, m] = s.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" }); };

  function openBank(id) {
    cur = banks().find((b) => b.id === id);
    if (!cur) return;
    ym = ymNow(); filter = "all";
    let p = document.getElementById("bankPage");
    if (!p) {
      p = document.createElement("div");
      p.id = "bankPage"; p.className = "bank-page"; p.setAttribute("role", "dialog"); p.setAttribute("aria-modal", "true");
      document.body.appendChild(p);
      p.addEventListener("click", onPageClick);
    }
    renderPage();
    requestAnimationFrame(() => p.classList.add("open"));
    history.pushState({ bankPage: 1 }, "");
  }
  function closePage() {
    const p = document.getElementById("bankPage");
    if (!p) return;
    p.classList.remove("open"); setTimeout(() => p.remove(), 300);
  }
  window.addEventListener("popstate", () => { if (document.getElementById("bankPage")) closePage(); });

  function onPageClick(e) {
    const row = e.target.closest("[data-tx]");
    if (row) { openTx(row.dataset.tx); return; }
    const t = e.target.closest("[data-act]");
    if (!t) return;
    const a = t.dataset.act;
    if (a === "back") history.back();
    else if (a === "prev") { ym = shiftYm(ym, -1); renderPage(); }
    else if (a === "next") { if (ym < ymNow()) { ym = shiftYm(ym, 1); renderPage(); } }
    else if (a === "filter") { filter = t.dataset.f; renderPage(); }
    else if (a === "remove") { if (cur.a && A().removeAccount(cur.a.id)) { history.back(); renderRail(); renderBanksPage(); } }
    else if (a === "edit") { if (cur.a) { history.back(); setTimeout(() => A().open("detail", cur.a.id), 320); } else { history.back(); setTimeout(() => A().open(), 320); } }
  }

  function renderPage() {
    const p = document.getElementById("bankPage");
    if (!p || !cur) return;
    const all = paymentsOf(cur).filter((x) => { const d = new Date(x.time); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` === ym; }).sort((x, y) => y.time - x.time);
    const inn = all.filter((x) => x.kind === "income" && !x.self), out = all.filter((x) => x.kind !== "income" && !x.self), self = all.filter((x) => x.self);
    const sum = (l) => l.reduce((s, x) => s + (+x.amount || 0), 0);
    const bal = balanceOf(cur);
    const tags = cur.a ? [cur.a.use === "business" ? "Business" : "Personal", cur.a.risk === "risk" ? "Unsafe" : "Safe", cur.a.status === "frozen" ? "Frozen" : ""].filter(Boolean).join(" · ") : "Not set up yet";
    const src = bal.known ? (bal.fromSms ? "From your bank's SMS · " : "Set by you · ") + new Date(bal.since).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "Balance not set";

    const tin = sum(inn), tout = sum(out), tself = sum(self);
    const outPct = tin ? Math.min(100, Math.round((tout / tin) * 100)) : (tout ? 100 : 0);

    // Daily line chart, drawn like plnr's "Daily Income vs Expenses".
    const [y, m] = ym.split("-").map(Number), days = new Date(y, m, 0).getDate();
    const din = Array(days).fill(0), dout = Array(days).fill(0);
    for (const x of all) { if (x.self) continue; const d = new Date(x.time).getDate() - 1; (x.kind === "income" ? din : dout)[d] += +x.amount || 0; }
    const max = Math.max(1, ...din, ...dout), W = 640, H = 190, L = 56, B = 22;
    const X = (i) => L + (i * (W - L - 8)) / Math.max(1, days - 1), Yv = (v) => H - B - (v / max) * (H - B - 10);
    const line = (arr) => arr.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Yv(v).toFixed(1)}`).join(" ");
    const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => { const v = max * f, yy = Yv(v); return `<line x1="${L}" y1="${yy}" x2="${W - 8}" y2="${yy}" class="bp-grid"/><text x="${L - 6}" y="${yy + 3}" class="bp-tick" text-anchor="end">₹${Math.round(v).toLocaleString("en-IN")}</text>`; }).join("");
    const xt = [5, 10, 15, 20, 25, 30].filter((d) => d <= days).map((d) => `<text x="${X(d - 1)}" y="${H - 6}" class="bp-tick" text-anchor="middle">${d}</text>`).join("");

    // Which apps the money moved through.
    const apps = {};
    for (const x of all) { if (x.self) continue; const k = x.app || "Other"; apps[k] = (apps[k] || 0) + (+x.amount || 0); }
    const appList = Object.entries(apps).sort((a2, b2) => b2[1] - a2[1]).slice(0, 5);
    const appTotal = appList.reduce((t, a2) => t + a2[1], 0) || 1;
    const APPC = ["var(--accent)", "#22c55e", "#f59e0b", "#a855f7", "var(--text-3)"];
    let off = 0;
    const ring = appList.map(([, v], k) => { const f = v / appTotal, C = 289.03, seg = `<circle r="46" cx="60" cy="60" fill="none" stroke="${APPC[k]}" stroke-width="14" stroke-dasharray="${Math.max(0, f * C - 2).toFixed(1)} ${C}" stroke-dashoffset="${(-off * C).toFixed(1)}" transform="rotate(-90 60 60)"/>`; off += f; return seg; }).join("");

    const shown = all.filter((x) => filter === "all" || (filter === "in" ? x.kind === "income" && !x.self : filter === "out" ? x.kind !== "income" && !x.self : x.self));
    let lastDay = "";
    const rows = shown.map((x) => {
      const d = new Date(x.time), day = d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" });
      const head = day !== lastDay ? `<div class="date-group">${esc(day)}</div>` : ""; lastDay = day;
      const inc = x.kind === "income";
      // on this bank's page, name only the other bank: "To HDFC Bank ••0381" / "From Kotak Bank ••6995"
      const peerLbl = x.peer ? x.peer.bank + (x.peer.acct ? " ••" + String(x.peer.acct).slice(-4) : "") : "your other account";
      const who = x.self ? (inc ? "From " : "To ") + peerLbl : (x.party || (inc ? "Money in" : "Money out"));
      const meta = [x.app && x.app !== "Bank SMS" ? x.app : x.app ? "Bank SMS" : "", x.ref ? "Ref ••" + String(x.ref).slice(-6) : "", x.self ? "not counted" : ""].filter(Boolean).join(" · ");
      return `${head}<div class="entry bp-entry ${x.self ? "self" : ""}" data-tx="${esc(x.id)}" role="button" tabindex="0"><div class="entry-date">${esc(d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }))}</div>
        <div class="entry-mid"><div class="entry-desc">${esc(who)}</div><div class="entry-cat">${esc(meta)}</div></div>
        <div class="entry-amt ${x.self ? "" : inc ? "pos" : "neg"}">${x.self ? "⇄ " : inc ? "+" : "−"}${rupees(x.amount)}</div></div>`;
    }).join("") || `<div class="empty-list">No payments ${filter === "all" ? "" : "of this kind "}in ${esc(ymLabel(ym))}</div>`;

    p.innerHTML = `<header class="header bp-header">
        <button type="button" class="icon-btn" data-act="back" aria-label="Back">‹</button>
        <div class="bp-title"><b>${logo(cur.name, "sm")}<span class="bp-name">${esc(cur.name)}</span></b><small>${cur.acct ? "••" + esc(String(cur.acct).slice(-4)) + " · " : ""}${esc(tags)}</small></div>
        <div class="bp-month"><button type="button" class="icon-btn" data-act="prev" aria-label="Previous month">‹</button><span>${esc(ymLabel(ym))}</span><button type="button" class="icon-btn" data-act="next" aria-label="Next month" ${ym >= ymNow() ? "disabled" : ""}>›</button></div>
      </header>
      <div class="main bp-main">
        <section class="hero bp-hero ${cur.status === "frozen" ? "over" : ""}">
          <div class="hero-top">
            <div class="hero-who"><span class="hero-hello">${esc(cur.a ? (cur.a.use === "business" ? "Business account" : "Personal account") : "Bank")}</span><span class="hero-name">${esc(short(cur.name))}</span></div>
            <button type="button" class="hero-avatar" data-act="edit" aria-label="Edit this bank">${cur.a ? "✎" : "+"}</button>
          </div>
          <div class="hero-label">Balance now${cur.status === "frozen" ? " · frozen" : cur.a?.risk === "risk" ? " · unsafe" : ""}</div>
          <div class="hero-amount">${bal.known ? rupees(bal.amount) : "—"}</div>
          <div class="hero-meter" aria-hidden="true"><span style="width:${outPct}%"></span></div>
          <div class="hero-meter-cap"><span>${outPct}% of money in went out</span><span>${esc(src)}</span></div>
          <div class="hero-chips">
            <div class="hero-chip in"><span class="hc-ico">↗</span><span><span class="hc-lbl">Money in</span><span class="hc-val">${rupees(tin)}</span></span></div>
            <div class="hero-chip out"><span class="hc-ico">↘</span><span><span class="hc-lbl">Money out</span><span class="hc-val">${rupees(tout)}</span></span></div>
          </div>
          ${tself ? `<div class="bp-selfnote">⇄ ${rupees(tself)} moved between your own accounts · not counted</div>` : ""}
        </section>
        <section class="card bp-chartcard">
          <div class="chart-title">Daily in vs out · ${esc(ymLabel(ym))}</div>
          <div class="bp-legend"><span class="in">Money in</span><span class="out">Money out</span></div>
          <svg viewBox="0 0 ${W} ${H}" class="bp-chart" role="img" aria-label="Money in and out per day">${grid}${xt}
            <path d="${line(dout)}" class="bp-lout"/><path d="${line(din)}" class="bp-lin"/></svg>
        </section>
        <section class="card bp-apps">
          <div class="chart-title">By app · ${esc(ymLabel(ym))}</div>
          ${appList.length ? `<div class="donut-wrap"><svg viewBox="0 0 120 120" class="bp-ring" aria-hidden="true"><circle r="46" cx="60" cy="60" fill="none" stroke="var(--border)" stroke-width="14"/>${ring}</svg>
            <div class="donut-center"><div class="donut-center-lbl">Payments</div><div class="donut-center-val">${all.filter((x) => !x.self).length}</div></div></div>
            <div class="donut-legend">${appList.map(([n, v], k) => `<div class="leg-item"><div class="leg-dot" style="background:${APPC[k]}"></div>${esc(n)} ${Math.round((v / appTotal) * 100)}%</div>`).join("")}</div>` : `<div class="bd-empty">No payments yet</div>`}
        </section>
        <section class="card bp-listcard">
          <div class="card-head bp-listhead"><div><div class="card-title">Payments</div><div class="card-total">${all.length}</div></div>
            <div class="bp-chips">${[["all", "All"], ["in", "In"], ["out", "Out"], ["self", "⇄"]].map(([f, n]) => `<button type="button" class="al-chip ${filter === f ? "on" : ""}" data-act="filter" data-f="${f}">${n}</button>`).join("")}</div></div>
          <div class="bp-rows">${rows}</div>
        </section>
        ${cur.a ? `<div class="bp-foot"><button type="button" class="bp-remove" data-act="remove">Remove this bank</button><small>Its payments and your budget entries stay.</small></div>` : ""}
      </div>`;
  }

  /* ── Screenshots: kept on this device only (IndexedDB), never synced ── */
  const shotDb = () => new Promise((res, rej) => { const r = indexedDB.open("plnr-shots", 1); r.onupgradeneeded = () => r.result.createObjectStore("shots"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function shotGet(id) { try { const db = await shotDb(); return await new Promise((res) => { const q = db.transaction("shots").objectStore("shots").get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch { return null; } }
  async function shotPut(id, blob) { const db = await shotDb(); return new Promise((res, rej) => { const t = db.transaction("shots", "readwrite"); t.objectStore("shots").put({ blob, at: Date.now() }, id); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
  async function shotDel(id) { const db = await shotDb(); return new Promise((res) => { const t = db.transaction("shots", "readwrite"); t.objectStore("shots").delete(id); t.oncomplete = res; t.onerror = res; }); }
  /** Shrink to at most 1400 px on the long side, JPEG, so it stays small. */
  function shrink(file) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { const k = Math.min(1, 1400 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); c.toBlob((b) => (b ? res(b) : rej(new Error("image"))), "image/jpeg", 0.82); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("image")); };
      img.src = url;
    });
  }
  window.plnrShots = { get: shotGet, put: shotPut, del: shotDel, shrink };

  /** The budget entry this payment created (to show its category and note). */
  function entryFor(x) {
    const d = new Date(x.time), date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return (window.plnrTxList?.() || []).find((t) => t.kind === (x.kind === "income" ? "income" : "expense") && Math.abs(t.amount - x.amount) < 0.005 && t.date === date && (!x.party || (t.desc || "").toLowerCase().endsWith(String(x.party).toLowerCase())));
  }

  /* ── A payment's details ── */
  async function openTx(id) {
    const x = alerts().find((a) => a.id === id);
    if (!x) return;
    const inc = x.kind === "income", d = new Date(x.time), e = entryFor(x);
    const acct = A()?.accountFor(x), bankLbl = x.bank ? x.bank + (x.acct ? " ••" + String(x.acct).slice(-4) : "") : "";
    const row = (k, v, extra = "") => v ? `<div class="tx-row"><span>${k}</span><b>${v}</b>${extra}</div>` : "";
    const fix = /^found by (calculator|balance) check$/i.test(x.party || "") && !x.ref;   // added by a check, not a real bank message
    document.getElementById("txOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "txOverlay"; o.className = "nm-overlay tx-overlay";
    o.innerHTML = `<div class="nm-card tx-card ${x.self ? "self" : inc ? "in" : "out"}" role="dialog" aria-modal="true" aria-label="Payment details"><div class="tx-info">
      <div class="tx-top"><span class="tx-ico">${x.self ? "⇄" : inc ? "↙" : "↗"}</span><span class="tx-topacts"><button type="button" class="tx-cam" data-add aria-label="Add screenshot" title="Add the payment screenshot">📷</button><button type="button" class="al-x" data-x aria-label="Close">✕</button></span></div>
      <div class="tx-kind">${x.self ? "Self transfer" : inc ? "Money in" : "Money out"}</div>
      <div class="tx-amt">${x.self ? "" : inc ? "+" : "−"}${rupees(x.amount)}</div>
      <div class="tx-who">${esc(x.self ? (window.plnrAlerts?.route?.(x) || "Between your accounts") : (x.party || (inc ? "Unknown sender" : "Unknown")))}</div>
      <div class="tx-rows">
        ${row("When", esc(d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) + " · " + d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })))}
        ${x.self ? row("From", esc(inc ? (x.peer ? x.peer.bank + (x.peer.acct ? " ••" + String(x.peer.acct).slice(-4) : "") : "Your other account") : bankLbl)) + row("To", esc(inc ? bankLbl : (x.peer ? x.peer.bank + (x.peer.acct ? " ••" + String(x.peer.acct).slice(-4) : "") : "Your other account"))) : row(inc ? "Into" : "From", esc(bankLbl))}
        ${row("App", esc(x.app || ""))}
        ${x.ref ? row("UPI ref", esc(x.ref), `<button type="button" class="tx-copy" data-copy="${esc(x.ref)}">Copy</button>`) : ""}
        ${row("Category", esc(x.self ? "Self transfer · not counted" : e?.category || ""))}
        ${row("Note", esc(e?.note || ""))}
        ${x.bal != null && x.bal !== "" ? row("Bank balance after", rupees(x.bal)) : ""}
        ${acct?.status === "frozen" ? row("Account", "Frozen") : ""}
      </div>
      ${e ? `<button class="nm-skip" type="button" data-edit>Edit in budget</button>` : ""}${fix ? `<button class="nm-skip tx-rm" type="button" data-fixrm>Remove this correction</button>` : ""}</div>
      <div class="tx-shot" id="txShot" hidden></div>
      <input type="file" accept="image/*" id="txFile" hidden></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 300); };
    o.addEventListener("click", async (ev) => {
      if (ev.target === o || ev.target.closest("[data-x]")) return close();
      const c = ev.target.closest("[data-copy]");
      if (c) { try { await navigator.clipboard.writeText(c.dataset.copy); c.textContent = "Copied"; } catch { c.textContent = "Can't copy"; } return; }
      if (ev.target.closest("[data-add]")) return o.querySelector("#txFile").click();
      if (ev.target.closest("[data-del]")) { if (confirm("Remove this screenshot from plnr.? (It stays in your gallery.)")) { await shotDel(x.id); showShot(); } return; }
      if (ev.target.closest("[data-fixrm]")) {
        if (!confirm(`Remove this ${rupees(x.amount)} correction from ${bankLbl || "plnr"}?\n\n${bankLbl || "The bank"} goes ${inc ? "down" : "up"} by ${rupees(x.amount)}.${e ? " Its entry in your budget is removed too." : ""}`)) return;
        // made after your last calculator check: that total already allowed for it
        if (/-calc-/.test(x.id) && x.time > (+window.plnrCalc?.state?.()?.at || Infinity)) window.plnrCalc.explained(inc ? -x.amount : +x.amount);
        localStorage.setItem("plnr-alerts-v1", JSON.stringify(alerts().filter((a) => a.id !== x.id)));
        if (e) window.plnrRemoveTx?.((t) => t.id === e.id);
        close();
        window.plnrAlerts?.refresh?.(); window.plnrAccounts?.redraw?.(); window.plnrBanks?.render?.(); window.plnrCalc?.refresh?.();
        window.plnrNotify?.show({ title: "Correction removed", body: `${rupees(x.amount)} is no longer counted in ${bankLbl || "your banks"}.`, tone: "good" });
        return;
      }
      const v = ev.target.closest("[data-view]");
      if (v) { const big = document.createElement("div"); big.className = "tx-big"; big.innerHTML = `<img src="${v.dataset.view}" alt="Payment screenshot">`; big.onclick = () => big.remove(); document.body.appendChild(big); return; }
      if (ev.target.closest("[data-edit]")) { close(); if (document.getElementById("bankPage")) history.back(); document.getElementById("ckOverlay")?.remove(); setTimeout(() => window.plnrEditTx?.(e.kind, e.id), 360); }
    });
    o.querySelector("#txFile").addEventListener("change", async (ev) => {
      const f = ev.target.files?.[0]; if (!f) return;
      try { await shotPut(x.id, await shrink(f)); showShot(); window.plnrBuzz?.(12); }
      catch { window.plnrNotify?.show({ title: "Couldn't add that image", body: "Try another screenshot.", tone: "warn" }); }
    });
    let url = "";
    async function showShot() {
      const box = o.querySelector("#txShot"); if (!box) return;
      if (url) { URL.revokeObjectURL(url); url = ""; }
      const rec = await shotGet(x.id);
      const card = o.querySelector(".tx-card");
      if (rec?.blob) {
        url = URL.createObjectURL(rec.blob);
        box.hidden = false; card.classList.add("has-shot");
        box.innerHTML = `<button type="button" class="tx-thumb" data-view="${url}"><img src="${url}" alt="Payment screenshot"></button><div class="tx-shot-acts"><button type="button" class="acc-link" data-add>Replace</button><button type="button" class="acc-link danger" data-del>Remove</button></div>`;
      } else { box.hidden = true; box.innerHTML = ""; card.classList.remove("has-shot"); }
    }
    showShot();
  }

  /* ── The name card shows the business money you can use (business banks that aren't frozen) ── */
  function renderHeroBiz() {
    const hero = document.getElementById("hero");
    const acc = A()?.load() || [];
    if (!hero) return;
    const biz = acc;   // every bank, business and personal
    if (!biz.length) { hero.classList.remove("has-biz"); document.getElementById("heroBiz")?.remove(); return; }
    let safe = 0, risk = 0, frozen = 0, unknown = 0;
    for (const a of biz) { const b = A().balanceOf(a); if (!b.known) { unknown++; continue; } if (a.status === "frozen") frozen += b.amount; else if (a.risk === "risk") risk += b.amount; else safe += b.amount; }
    const usable = safe + risk, pct = usable > 0 ? Math.round((safe / usable) * 100) : 0;
    let el = document.getElementById("heroBiz");
    if (!el) { el = document.createElement("div"); el.id = "heroBiz"; hero.appendChild(el); }
    hero.classList.add("has-biz");
    el.innerHTML = `<div class="hero-label">Available · all banks</div>
      <div class="hero-amount">${rupees(usable)}</div>
      <div class="hero-meter" aria-hidden="true"><span style="width:${pct}%"></span></div>
      <div class="hero-meter-cap"><span>${pct}% in safe accounts</span><span>${frozen ? rupees(frozen) + " frozen · not counted" : biz.length + " bank" + (biz.length === 1 ? "" : "s") + " combined"}${unknown ? ` · ${unknown} without balance` : ""}</span></div>
      <div class="hero-chips">
        <div class="hero-chip in hb-safe" data-money="safe" role="button" tabindex="0" aria-label="Safe money: banks and payments"><span class="hc-ico">${SH().SHIELD_OK}</span><span><span class="hc-lbl">Safe</span><span class="hc-val">${rupees(safe)}</span></span></div>
        <div class="hero-chip out hb-risk" data-money="risk" role="button" tabindex="0" aria-label="Unsafe money: banks and payments"><span class="hc-ico">${SH().SHIELD_RISK}</span><span><span class="hc-lbl">Unsafe</span><span class="hc-val">${rupees(risk)}</span></span></div>
      </div>${window.plnrDebts?.heroHtml?.() || ""}`;
  }

  /* ── Phones: a Banks section (bottom bar) — every bank on one smooth, full-width page ── */
  const isPhone = () => matchMedia("(max-width: 65.99rem)").matches;
  function openBanksPage() {
    let p = document.getElementById("banksPage");
    if (!p) {
      p = document.createElement("div");
      p.id = "banksPage"; p.className = "bank-page banks-page"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "Your banks");
      document.body.appendChild(p);
      p.addEventListener("click", (e) => {
        if (e.target.closest("[data-close]")) { history.back(); return; }
        if (e.target.closest("[data-manage]")) { history.back(); setTimeout(() => A()?.open(), 320); return; }
        if (e.target.closest("[data-payapps]")) { window.plnrPayApps?.open(); return; }
        const rm = e.target.closest("[data-rm]"); if (rm) { e.stopPropagation(); if (A().removeAccount(rm.dataset.rm)) { renderBanksPage(); renderRail(); } return; }
        const r = e.target.closest("[data-b]"); if (r) openBank(r.dataset.b);
      });
      history.pushState({ banksPage: 1 }, "");
    }
    renderBanksPage();
    requestAnimationFrame(() => p.classList.add("open"));
    document.querySelectorAll('.tab-item[data-view="banks"]').forEach((t) => t.classList.add("active"));
  }
  function closeBanksPage() {
    const p = document.getElementById("banksPage"); if (!p) return;
    p.classList.remove("open"); setTimeout(() => p.remove(), 300);
    document.querySelectorAll('.tab-item[data-view="banks"]').forEach((t) => t.classList.remove("active"));
  }
  addEventListener("popstate", () => { if (!document.getElementById("bankPage") && document.getElementById("banksPage")) closeBanksPage(); });
  function renderBanksPage() {
    const p = document.getElementById("banksPage"); if (!p) return;
    const list = banks(), t = A()?.load().length ? A().totals() : null, now = new Date();
    const rows = list.map((b) => {
      const v = balanceOf(b), pays = paymentsOf(b).filter((x) => { const d = new Date(x.time); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear() && !x.self; });
      const inn = pays.filter((x) => x.kind === "income").reduce((s2, x) => s2 + (+x.amount || 0), 0), out = pays.filter((x) => x.kind !== "income").reduce((s2, x) => s2 + (+x.amount || 0), 0);
      const tags = b.a ? tagsHtml(b.a, b.status) : "Not set up";
      return `<div class="bs-row ${b.status === "frozen" ? "frozen" : ""} ${b.risk === "risk" ? "risk" : ""}" data-b="${esc(b.id)}" role="button" tabindex="0">
        ${logo(b.name)}
        <span class="bs-mid"><b>${esc(b.name)}${b.acct ? ` <small>••${esc(String(b.acct).slice(-4))}</small>` : ""}</b><small>${tags}${inn || out ? ` · in ${rupees(inn)} · out ${rupees(out)}` : ""}</small></span>
        <span class="bs-bal">${v.known ? rupees(v.amount) : "—"}</span>
        ${b.a ? `<button type="button" class="bs-rm" data-rm="${esc(b.a.id)}" aria-label="Remove ${esc(b.name)}">✕</button>` : ""}</div>`;
    }).join("") || `<div class="bd-empty">No banks yet.</div>`;
    const tile = (n, v, c = "") => `<div class="bs-tile ${c}"><small>${n}</small><b>${rupees(v)}</b></div>`;
    p.innerHTML = `<header class="header bp-header"><button type="button" class="icon-btn" data-close aria-label="Back">‹</button>
        <div class="bp-title"><b>Banks</b><small>${list.length} bank${list.length === 1 ? "" : "s"}</small></div>
        <button type="button" class="bp-edit" data-manage>Manage</button></header>
      <div class="bs-main">
        ${t ? `<section class="hero bs-hero"><div class="hero-label">Usable money</div><div class="hero-amount">${rupees(t.usable)}</div>
          <div class="bs-tiles">${tile("Personal", t.personal)}${tile("Business", t.business)}${tile("Safe", t.safe, "safe")}${tile("Unsafe", t.risk, "risk")}${t.frozen ? tile("Frozen", t.frozen, "frozen") : ""}</div></section>` : ""}
        <section class="card bs-list">${rows}</section>
        <button type="button" class="bs-manage" data-manage>+ Add or change banks</button>
        <button type="button" class="bs-manage bs-apps" data-payapps>Payment apps · Google Pay, PhonePe… ›</button>
      </div>`;
  }
  function addBanksTab() {
    const bar = document.querySelector(".tab-bar");
    if (!bar || bar.querySelector('[data-view="banks"]')) return !!bar;
    const tasks = bar.querySelector('.tab-item[data-view="tasks"]');
    const b = document.createElement("button");
    b.type = "button"; b.className = "tab-item banks-tab"; b.dataset.view = "banks";
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10 12 4l9 6"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8"/><path d="M3 20h18"/></svg><span>Banks</span>`;
    // Its own handler (capture), so plnr's tab switching doesn't look for a view that isn't there
    b.addEventListener("click", (e) => { e.stopImmediatePropagation(); e.preventDefault(); window.plnrBuzz?.(8); openBanksPage(); }, true);
    tasks ? tasks.after(b) : bar.appendChild(b);
    return true;
  }

  window.plnrBanks = { open: openBank, render: renderRail, openTx, openBanks: openBanksPage, logo };
  function init() {
    let tries = 0;
    const t = setInterval(() => { renderRail(); const tab = addBanksTab(); if ((document.getElementById("bankRail") && tab) || ++tries > 40) clearInterval(t); }, 300);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  let pending = 0;
  const origSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    origSet.call(this, k, v);
    if (this === localStorage && (k === "plnr-accounts-v1" || k === "plnr-alerts-v1") && !pending) pending = setTimeout(() => { pending = 0; renderRail(); if (document.getElementById("bankPage")) { cur = banks().find((b) => b.id === cur?.id) || cur; renderPage(); } }, 80);
  };
})();
