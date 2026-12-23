/* plnr. Income / expense lists grouped by platform: the app the payment went through (Google Pay, PhonePe,
   Paytm…) when plnr knows it, from the app's notification or a screenshot. Bank SMS don't say which app was
   used, so those show the bank (or ATM cash / Cash deposit). Entries you typed yourself keep their category. */
(() => {
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const isApp = (x) => !!x && !/^(bank sms|sms|upi|bank)$/i.test(String(x).trim());
  const NICE = { "google pay": "Google Pay", gpay: "Google Pay", phonepe: "PhonePe", paytm: "Paytm", "amazon pay": "Amazon Pay", cred: "CRED", bhim: "BHIM", navi: "Navi", "whatsapp pay": "WhatsApp Pay", mobikwik: "MobiKwik" };
  const nice = (x) => NICE[String(x).trim().toLowerCase()] || String(x).trim();

  // payment alerts by day + amount, rebuilt at most every couple of seconds (the list redraws often)
  let idx = null, at = 0;
  function index() {
    if (idx && Date.now() - at < 2000) return idx;
    idx = new Map(); at = Date.now();
    let al = []; try { al = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); } catch {}
    for (const a of al) {
      const k = ymd(a.time) + "|" + (+a.amount || 0).toFixed(2);
      if (!idx.has(k)) idx.set(k, []);
      idx.get(k).push(a);
    }
    return idx;
  }

  /** The platform name for one budget entry, or "" to keep its category. */
  const platforms = new Set();   // names this file gave out (categories keep their dot)
  const give = (n) => { if (n) platforms.add(n); return n; };
  window.plnrGroupName = (t) => {
    if (!t) return "";
    if (isApp(t.info?.app)) return give(nice(t.info.app));
    const m = /^UPI~([^-]*)---\s*(.*)$/.exec(t.desc || "");
    if (!m) return "";                                   // typed by you: keep the category
    const party = (m[2] || "").trim().toLowerCase();
    if (party === "atm cash") return give("ATM cash");
    if (party === "cash deposit") return give("Cash deposit");
    const list = index().get(t.date + "|" + (+t.amount || 0).toFixed(2)) || [];
    const ref = t.info?.ref;
    const a = (ref && list.find((x) => x.ref && String(x.ref) === String(ref))) || list.find((x) => isApp(x.app)) || null;
    if (a && isApp(a.app)) return give(nice(a.app));
    return give((m[1] || "").trim());
  };

  /** Inside a group: small logo + platform name in place of "One-time" (typed entries keep "One-time"). */
  window.plnrEntryTag = (t) => {
    const name = window.plnrGroupName(t);
    if (!name || !platforms.has(name)) return "";
    const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    return `<span class="ent-plat">${window.plnrBanks?.logo?.(name, "xs") || ""}${esc(name)}</span>`;
  };

  window.plnrGroupIcon = (name) => {
    if (!platforms.has(name)) return "";
    const l = window.plnrBanks?.logo?.(name);
    return l ? `<span class="grp-logo">${l}</span>` : "";
  };
})();
