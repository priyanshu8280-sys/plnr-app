/* plnr. categories for every transaction, and a one-time tidy-up of entries added before the current format.
   - Uncategorised one-time entries get a category (Food, Shopping, Bills, … / One-time income / Other)
   - Old auto-tracked descriptions become "UPI~BANK--- NAME" and show up in Alerts (no ring) */
(() => {
  const RULES = {
    expense: [
      ["Food", /zomato|swiggy|domino|pizza|kfc|mcdonald|burger|cafe|café|chai|tea|restaurant|dhaba|bakery|biryani|food|eats|starbucks|haldiram|blinkit|zepto|instamart|bigbasket|grocer|kirana|dmart|milk|hotel|sweets?/i],
      ["Shopping", /amazon|flipkart|myntra|ajio|meesho|nykaa|tata ?cliq|croma|reliance|decathlon|ikea|store|mart|shop|fashion|lenskart|traders|enterprises|retail/i],
      ["Bills", /jio|airtel|\bvi\b|vodafone|bsnl|electric|bescom|tneb|msedcl|power|gas|water|recharge|dth|tata ?play|bill|insurance|lic\b/i],
      ["Internet", /broadband|fibernet|fiber|internet|wifi|wi-fi|act\b|hathway|excitel/i],
      ["Rent", /\brent\b|landlord|\bpg\b|hostel|nobroker|housing|society|maintenance/i],
    ],
    income: [
      ["Salary", /salary|payroll|wages|stipend/i],
      ["Business", /business|client|invoice|order|sale/i],
    ],
  };
  const FALLBACK = { income: "One-time", expense: "Other" };

  /** Category for a transaction from its name/description; creates One-time / Other when nothing matches. */
  function guess(kind, text) {
    const cats = window.plnrCategories?.(kind) || [];
    for (const [name, re] of RULES[kind] || []) if (re.test(text || "") && cats.includes(name)) return name;
    return FALLBACK[kind];
  }
  window.plnrGuessCategory = guess;

  const APPS = /^(google pay|phonepe|paytm|bhim|amazon pay|cred|mobikwik|navi|super\.money|whatsapp pay|upi|bank sms)$/i;
  // Old auto-track formats:
  //   "Rahul · 12:36 pm · Google Pay · Ref 123"
  //   "From Rahul · 12:36 pm · into HDFC Bank ••1234 · Google Pay · Ref 123"
  const OLD = /^(?:(From|To) )?(.+?) · (\d{1,2}:\d{2}\s?(?:am|pm)) · (?:(?:into|from) )?(.+?)(?: · Ref (\d+))?$/i;

  function toTime(date, t) {
    const m = /^(\d{1,2}):(\d{2})\s?(am|pm)$/i.exec(t || "");
    const d = new Date(date + "T00:00:00");
    if (m) { let h = +m[1] % 12; if (/pm/i.test(m[3])) h += 12; d.setHours(h, +m[2]); }
    return d.getTime();
  }

  function tidy() {
    if (typeof window.plnrEachTx !== "function") return false;
    if (localStorage.getItem("plnr-tidy-v1")) return true;
    const alerts = [];
    const needs = new Set();
    window.plnrEachTx((t, kind) => {
      let changed = false;
      const m = OLD.exec(String(t.desc || ""));
      if (m) {
        const via = m[4].split(" · ").map((s) => s.trim()).filter(Boolean);
        let bank = "", acct = "", app = "";
        for (const v of via) {
          const b = /^(.+?)\s*••(\d+)$/.exec(v);
          if (b) { bank = b[1]; acct = b[2]; } else if (APPS.test(v)) app = v; else if (!bank) bank = v;
        }
        let party = m[2];
        if (/^(money received|upi payment)$/i.test(party)) party = "";
        t.desc = `UPI~${bank || (app && !/bank sms|upi/i.test(app) ? app : "Bank")}--- ${party || (kind === "income" ? "Unknown sender" : "Unknown")}`;
        alerts.push({ kind, amount: t.amount, party, bank, acct, app, ref: m[5] || "", time: toTime(t.date, m[3]) });
        changed = true;
      }
      if (!t.category) {
        const name = String(t.desc || "").replace(/^UPI~[^-]*---\s*/, "");
        t.category = guess(kind, name + " " + (t.desc || ""));
        needs.add(kind + ":" + t.category);
        changed = true;
      }
      return changed;
    });
    for (const k of needs) { const [kind, name] = k.split(":"); window.plnrEnsureCategory?.(kind, name); }
    if (alerts.length) {
      window.plnrAlerts?.add(alerts, { sound: false });
      // past payments: already seen, so don't light up the badge
      try {
        const a = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]").map((x) => ({ ...x, read: true }));
        localStorage.setItem("plnr-alerts-v1", JSON.stringify(a));
      } catch {}
      window.plnrAlerts?.refresh?.();
    }
    localStorage.setItem("plnr-tidy-v1", String(Date.now()));
    return true;
  }

  /* If you categorised a payee once (e.g. "UPI~YES Bank--- Zomato" -> Food), earlier auto-tracked entries
     of that payee still sitting in Other / One-time get the same category. */
  function learn() {
    if (typeof window.plnrTxList !== "function" || typeof window.plnrEachTx !== "function") return false;
    const GENERIC = new Set(["", "Other", "One-time", "Self transfer"]);
    const partyOf = (d) => { const m = /^UPI~.*?---\s*(.+)$/.exec(d || ""); return m ? m[1].trim().toLowerCase() : ""; };
    const best = {};
    for (const x of window.plnrTxList().sort((a, b) => (a.date || "").localeCompare(b.date || ""))) {
      const p = partyOf(x.desc);
      if (p && !/^unknown/.test(p) && !GENERIC.has(x.category || "")) best[x.kind + "|" + p] = x.category;
    }
    if (!Object.keys(best).length) return true;
    window.plnrEachTx((x, kind) => {
      const c = best[kind + "|" + partyOf(x.desc)];
      if (c && (x.category === "Other" || x.category === "One-time" || !x.category)) { x.category = c; return true; }
      return false;
    });
    return true;
  }
  let ltries = 0;
  const runLearn = () => { if (!learn() && ++ltries < 40) setTimeout(runLearn, 250); };
  setTimeout(runLearn, 900);

  let tries = 0;
  const run = () => { if (!tidy() && ++tries < 40) setTimeout(run, 250); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(run, 400)); else setTimeout(run, 400);
})();
