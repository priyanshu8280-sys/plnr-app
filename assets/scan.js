/* plnr. Scan a payment screenshot (GPay, PhonePe, Paytm, a bank app or a bank SMS).
   The picture is read on the device (Android: ML Kit, offline; web: Tesseract.js, loaded only when used).
   plnr. then reads every detail, finds the entry if it already exists and fills in / corrects it,
   or adds it as a new entry. A failed or pending payment is never added. Money to or from yourself is a
   self transfer (kept in Alerts only). Nothing is sent anywhere; the screenshot stays on this device. */
(() => {
  const rupees = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const card = (o) => window.plnrNotify?.show(o);
  const app = window.PlnrAndroid || null;

  /* ═════════════ 1. Read the details ═════════════ */
  // Same bank names as android/.../PaymentParser.java
  const BANKS = [
    [/YES ?BANK|YESBNK/i, "YES Bank"], [/HDFC/i, "HDFC Bank"], [/\bSBI\b|STATE BANK/i, "SBI"], [/ICICI/i, "ICICI Bank"], [/\bAXIS\b/i, "Axis Bank"],
    [/KOTAK|KMBL/i, "Kotak Bank"], [/\bPNB\b|PUNJAB NATIONAL/i, "PNB"], [/CANARA/i, "Canara Bank"], [/IDFC/i, "IDFC FIRST Bank"], [/UNION BANK/i, "Union Bank"],
    [/BANK OF BARODA|\bBOB\b/i, "Bank of Baroda"], [/INDIAN OVERSEAS/i, "IOB"], [/INDUSIND/i, "IndusInd Bank"], [/FEDERAL/i, "Federal Bank"], [/\bAU (SMALL|BANK)/i, "AU Bank"],
    [/UJJIVAN/i, "Ujjivan Bank"], [/UTKARSH/i, "Utkarsh Bank"], [/BANK OF INDIA/i, "Bank of India"], [/CENTRAL BANK/i, "Central Bank"], [/PAYTM PAYMENTS/i, "Paytm Payments Bank"],
    [/AIRTEL PAYMENTS/i, "Airtel Payments Bank"], [/\bRBL\b/i, "RBL Bank"], [/\bIDBI\b/i, "IDBI Bank"], [/BANDHAN/i, "Bandhan Bank"], [/EQUITAS/i, "Equitas Bank"], [/INDIAN BANK/i, "Indian Bank"],
  ];
  const APPS = [[/google ?pay|\bg ?pay\b|gpay|google transaction id/i, "Google Pay"], [/phone ?pe|banking name\s*:[\s\S]*transfer details/i, "PhonePe"], [/paytm/i, "Paytm"], [/\bbhim\b/i, "BHIM"], [/amazon ?pay/i, "Amazon Pay"],
    [/\bcred\b/i, "CRED"], [/super\.?money/i, "super.money"], [/mobikwik/i, "MobiKwik"], [/\bnavi\b/i, "Navi"], [/whatsapp/i, "WhatsApp Pay"], [/\bkotak ?811|\b811\b/i, "Kotak 811"],
    [/\bjupiter\b/i, "Jupiter"], [/\bfi money|\bfi\.money|\bfederal.*\bfi\b/i, "Fi"], [/\bslice\b/i, "slice"], [/payzapp/i, "PayZapp"], [/imobile|icici.*imobile/i, "iMobile"], [/\byono\b/i, "YONO SBI"],
    [/airtel thanks|airtel payments/i, "Airtel Thanks"], [/freecharge/i, "Freecharge"], [/groww/i, "Groww"], [/samsung (pay|wallet)/i, "Samsung Wallet"], [/\bpop\b.*upi|popclub/i, "POP"],
    [/axis mobile|open by axis/i, "Axis Mobile"], [/hdfc ?bank ?mobile|mobilebanking/i, "HDFC Mobile"], [/bob world/i, "bob World"], [/canara ai1|canara ?ai/i, "Canara ai1"], [/pnb one/i, "PNB ONE"], [/idfc first bank app|idfc mobile/i, "IDFC FIRST app"], [/yes pay|iris by yes/i, "YES Bank app"]];
  const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  const NOT_NAME = /^(upi|transaction|txn|ref|reference|id|utr|bank|paid|received|completed|successful|success|from|to|debited|credited|google|phonepe|paytm|payment|details|share|done|view|split|amount|total|wallet|balance|a\/c|account|mobile|phone|powered|banking name|upi id)\b/i;

  // the amount written in words ("Four Thousand Rupees") is not a name
  const WORDS = /\b(rupees?|thousand|hundred|lakhs?|crores?|paise|only)\b/i;
  function titleCase(s) {
    s = String(s || "").replace(/\s+/g, " ").trim();
    if (s === s.toUpperCase() || s === s.toLowerCase()) s = s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
    return s;
  }
  function cleanName(s) {
    s = String(s || "").replace(/[@][\w.-]+/g, "").replace(/\b(mr|mrs|ms|shri|smt)\.?\s+/i, "").replace(/[^A-Za-z0-9 .&'-]/g, " ").replace(/\s+/g, " ").trim();
    if (!s || s.length < 2 || /\d/.test(s) || NOT_NAME.test(s) || WORDS.test(s)) return "";
    return titleCase(s.slice(0, 40));
  }

  /** text → {amount, kind, status, date, time, ref, party, vpa, phone, bank, acct, app, note, conf:{...}} */
  function parse(raw) {
    const text = String(raw || "").replace(/\r/g, "");
    // OCR often reads ₹ as "%", "Z", "&", "¥", "€" or "£" right before a number
    const norm = text
      // the green tick next to the amount, read as "©" or "&"
      .replace(/^([^\w\s]?\s?\d[\d,]*(?:\.\d{1,2})?)[ \t]*[©®&@°✓✔•]{1,2}[ \t]*$/gm, "$1")
      .replace(/^\?\s?(?=\d[\d,]*(\.\d{1,2})?\s*$)/gm, "₹")
      // a line that is only "F650", "X 1,200", "T250": the big amount, with ₹ read as a letter
      .replace(/^[FfXxTt%Z&¥€£]\s?(?=\d[\d,]*(\.\d{1,2})?\s*$)/gm, "₹")
      .replace(/(^|\s)[%Z&¥€£]\s?(?=\d[\d,]*(\.\d{1,2})?\b)/gm, "$1₹").replace(/\bRs\.?\s?/gi, "₹").replace(/\bINR\s?/gi, "₹")
      // a space read before or after the @ ("syedsaif72 @fam", "rahul@ ybl")
      .replace(/\b([A-Za-z0-9._-]{2,40}) ?@ ?([A-Za-z]{2,20})\b/g, "$1@$2")
      // a UPI ID broken over two lines ("name8512" / "-4@oksbi")
      .replace(/^([\w.-]{4,})[ \t]*\n\s*(?:[^\n]{1,2}\n\s*)?([-._\d][\w.-]{0,12}@[a-z]{2,20})\b/gim, "$1$2");
    const lines = norm.split("\n").map((l) => l.trim()).filter(Boolean);
    const flat = lines.join(" \n ");
    const out = { conf: {} };
    const set = (k, v, c = "high") => { if (v !== "" && v != null) { out[k] = v; out.conf[k] = c; } };
    const own = (n) => !!(n && window.plnrSelf?.isOwn?.(n));

    // status
    if (/\b(failed|declined|unsuccessful|was not successful|could not be completed|reversed)\b/i.test(flat)) set("status", "failed");
    else if (/\b(pending|processing|in progress|awaiting|under process)\b/i.test(flat)) set("status", "pending");
    else if (/\b(success|successful|completed|paid|sent|received|credited|debited|transferred)\b/i.test(flat)) set("status", "success");
    else set("status", "success", "low");

    // kind
    const exp = /\b(paid to|sent to|you paid|payment to|transferred to|debited|money sent|paid successfully|pay again|fund transfer|beneficiary|amount paid|payment done|transfer to|you sent|paid ₹|sent ₹|paying)\b/i,
      inc = /\b(received from|paid you|sent you|credited|money received|has sent you|received|amount received|you received|added to your)\b/i;
    // Who is on each side. Your name on the "to" side: you received it. On the "from" side: you paid.
    const TO = /^(paid successfully to|paid to|sent to|you paid|payment to|transferred to|transfer to|money sent to|beneficiary(?: name)?|to)\b[:\s]*/i,
      FROM = /^(received from|money received from|paid by|sent by|from)\b[:\s]*/i;
    const isThing = (l) => APPS.some(([re]) => re.test(l)) || BANKS.some(([re]) => re.test(l));
    const isAmt = (l) => /^₹\s?\d|^\d{1,3}(,\d{2,3})+(\.\d{1,2})?$|^\d{2,6}(\.\d{1,2})?$/.test(l.trim());
    const amtAt = lines.map((l, i) => (isAmt(l) ? i : -1)).filter((i) => i >= 0);
    const toAmt = (i) => Math.min(99, ...amtAt.map((j) => Math.abs(j - i)));
    const tags = [];
    lines.forEach((l, i) => {
      const to = TO.test(l), from = !to && FROM.test(l);
      if (!to && !from) return;
      let rest = l.replace(to ? TO : FROM, ""), at = i;
      if (!rest.trim()) { rest = lines[i + 1] || ""; at = i + 1; }
      rest = rest.replace(/\(.*$/, "").trim();
      const me = own(cleanName(rest)) || (/@/.test(rest) && own(rest)), name = me || isThing(rest) ? "" : cleanName(rest);
      if (me || name) tags.push({ i, at, to, me, name });
    });
    const has = (to, me) => tags.find((t) => t.to === to && t.me === me);
    const toMe = !!has(true, true), fromMe = !!has(false, true), fromOther = has(false, false), toOther = has(true, false);
    // PhonePe and Paytm show the sender only your name, by the amount or above your UPI ID, with no "to"
    const bare = toMe || fromMe || toOther ? -1 : lines.findIndex((l, i) => !tags.some((t) => t.at === i) && !/@/.test(l) && own(cleanName(l)) && l.split(/\s+/).length <= 4
      && (toAmt(i) <= 4 || /@/.test(lines.slice(i + 1, i + 3).join(" "))));
    const gotIt = (toMe || bare >= 0) && !fromMe, gaveIt = fromMe && !toMe;
    // Whose phone is it? On the other person's screen, the app and the bank shown can be theirs.
    const head = tags.filter((t) => toAmt(t.at) <= 3).sort((x, y) => toAmt(x.at) - toAmt(y.at) || x.i - y.i)[0];
    const theirs = gotIt ? (head || tags[0] ? (head || tags[0]).to : true) && !/\b(you received|money received|received from|credited to)\b/i.test(flat)
      : gaveIt ? !!(head && head.me && !head.to && !toOther) && !/\b(paid successfully|you paid|paid to|debited from|paid from|sent successfully)\b/i.test(flat) : false;
    // the lines under your own name, up to the next label
    const mySide = [];
    for (const i of [...tags.filter((t) => t.me).map((t) => t.i), ...(bare >= 0 ? [bare] : [])])
      for (let j = i; j < Math.min(lines.length, i + 4); j++) { if (j > i && !(tags.some((t) => t.at === j && t.i === i)) && (TO.test(lines[j]) || FROM.test(lines[j]) || /^(debited|credited|paid from|google|upi (ref|trans|txn))/i.test(lines[j]))) break; mySide.push(lines[j]); }
    const myVpas = [...mySide.join(" \n ").matchAll(/\b([A-Za-z0-9._-]{2,40}@[A-Za-z]{2,20})\b/g)].map((x) => x[1]);
    if ((gotIt || gaveIt) && myVpas[0]) out.myVpa = myVpas[0].toLowerCase();
    if (gotIt || gaveIt) out.byName = true;
    // a real self transfer shows you on both sides (your name to and from)
    if (toMe && fromMe) out.bothMe = true;
    if (theirs) out.theirs = true;
    if (gotIt) set("kind", "income");
    else if (gaveIt) set("kind", "expense");
    // two names and neither is yours: ask
    else if (fromOther && toOther && !toMe) set("kind", "expense", "low");
    else if (exp.test(flat) && !/\b(paid you|sent you|received from|credited to your)\b/i.test(flat)) set("kind", "expense");
    else if (inc.test(flat)) set("kind", "income");
    else { const first = lines.find((l) => /^(to|from)\b/i.test(l)); if (first) set("kind", /^to/i.test(first) ? "expense" : "income", "low"); }

    // amount: a "₹ 1,234" line (the big one on the screen) or "₹" in a sentence
    let amt = null, amtConf = "high";
    const PROMO = /=|get up to|up to|cashback|reward|coins?|scratch|offer|earn|win\b|points/i;
    const real = lines.filter((l) => !PROMO.test(l));
    {   // several "₹" lines (another screen behind it): the one shown twice, or next to a name or the status
      const found = [];
      lines.forEach((l, i) => {
        if (PROMO.test(l)) return;
        const m = /^₹([\d,]+(?:\.\d{1,2})?)[^\d]{0,3}$/.exec(l.replace(/\s/g, ""));
        if (m) found.push({ v: m[1], n: (real.filter((x) => x.includes("₹" + m[1])).length > 1 ? 1 : 0) + (tags.some((t) => Math.abs(t.at - i) <= 2) || /successful|completed|received/i.test(lines.slice(Math.max(0, i - 2), i + 3).join(" ")) ? 1 : 0) });
      });
      if (found.length) amt = found.reduce((x, y) => (y.n > x.n ? y : x)).v;
    }
    if (!amt) { const m = /₹\s?([\d,]+(?:\.\d{1,2})?)/.exec(real.join("\n")); if (m) amt = m[1]; }
    // the ₹ sign itself not read: a line that is only an amount like "1,000" or "250.00"
    if (!amt) { const l = real.find((x) => /^\d{1,3}(,\d{2,3})+(\.\d{1,2})?$|^\d{1,6}\.\d{2}$/.test(x.replace(/\s/g, ""))); if (l) { amt = l.replace(/\s/g, ""); amtConf = "low"; } }
    if (!amt) { const m = /\b(?:debited|credited)\s+(?:by|with|for)\s+([\d,]+(?:\.\d{1,2})?)\b/i.exec(norm); if (m) amt = m[1]; }
    // still nothing: a line that is only a number (2–7 digits), right after the "to / from" name or the status line
    if (!amt) {
      const i = lines.findIndex((l, j) => /^\d{2,7}$/.test(l.replace(/[,\s]/g, "")) && !/^(19|20)\d{2}$/.test(l.trim()) && j > 0
        && /^(to|from|paid to|received from)\b|successful|completed|received|paid\b|@/i.test(lines.slice(Math.max(0, j - 3), j).join(" ")));
      // or the big number just above "Paid to …" / "Received from …"
      const top = i >= 0 ? i : lines.findIndex((l, j) => /^\d{2,7}(\.\d{1,2})?$/.test(l.replace(/[,\s]/g, "")) && /^(paid to|sent to|received from|you paid|to|from)\b/i.test(lines.slice(j + 1, j + 3).join(" ")));
      if (top >= 0) { amt = lines[top].replace(/[\s]/g, ""); amtConf = "low"; }
    }
    // …or a line by your name / UPI ID that is a number with a misread "₹" or tick stuck to it ("{500", "R500 v")
    if (!amt) {
      const at = [...tags.map((t) => t.at), ...(bare >= 0 ? [bare] : []), ...lines.map((l, i) => (/upi id|@/i.test(l) ? i : -1)).filter((i) => i >= 0)];
      const cand = lines.map((l, i) => ({ i, m: /^(?:[^\d\s,]{1,2}\s?)?(\d{1,3}(?:,\d{2,3})+|\d{2,6})(\.\d{2})?\s?[^\d\s%:]{0,2}$/.exec(l) })).filter((x) => x.m && !/^(19|20)\d{2}$/.test(x.m[1]) && !/%|kb|mb|:|@|°|5g|4g/i.test(lines[x.i]))
        .map((x) => ({ ...x, d: Math.min(99, ...at.map((j) => Math.abs(j - x.i))) })).filter((x) => x.d <= 3).sort((x, y) => x.d - y.d)[0];
      if (cand) { amt = cand.m[1] + (cand.m[2] || ""); amtConf = "low"; out.gaps = true; }
    }
    // no ₹ seen and the number starts with 7 / 2 / 3: the reader may have turned "₹" into that digit ("₹650" → "7650")
    if (amt && amtConf === "low" && /^[723]\d{2,}/.test(amt.replace(/,/g, ""))) {
      const alt = parseFloat(amt.replace(/,/g, "").slice(1));
      if (alt > 0) out.altAmount = alt;
    }
    if (amt && amtConf === "low" && lines.some((l) => /^\d(\s\d)+$/.test(l) && l.replace(/\s/g, "") === amt)) out.gaps = true;
    if (amt) { const v = Math.round(parseFloat(amt.replace(/,/g, "")) * 100) / 100; if (v > 0 && v < 1e8) set("amount", v, amtConf); }

    // UPI ref / UTR / transaction id
    // The UPI ref / UTR (what bank SMS use) wins over an app's own transaction id.
    let m = /(?:utr(?:\s*no\.?)?|upi\s*(?:transaction\s*|txn\s*)?(?:id|ref(?:erence)?(?:\s*no\.?)?)|ref(?:erence)?\.?\s*(?:no\.?|number))[\s:.#-]*(\d{12}|\d{4} \d{4} \d{4})\b/i.exec(norm)
      || /(?:upi\s*(?:transaction\s*)?(?:id|ref(?:erence)?(?:\s*no\.?)?)|utr(?:\s*no\.?)?|transaction\s*id|txn\s*id|ref(?:erence)?\.?\s*(?:no\.?|number))[\s:.#-]*([A-Z0-9]{9,24})/i.exec(norm);
    if (m) set("ref", m[1].replace(/ /g, "").toUpperCase());
    else if ((m = /\b(\d{12})\b/.exec(norm))) set("ref", m[1], "low");

    // VPA and phone
    // your own name / UPI ID is printed on most receipts: skip it while looking for the other side
    {
      const vpas = [...norm.matchAll(/\b([A-Za-z0-9._-]{2,40}@[A-Za-z]{2,20})\b/g)].map((x) => x[1]).filter((v) => !/@(gmail|yahoo|outlook|hotmail)$/i.test(v) && !/@(gmail|yahoo|outlook|hotmail)\./i.test(v));
      // the other person's UPI ID sits under their side: "From:" when you received, "To:" when you paid
      const li = lines.findIndex((l) => (out.kind === "income" ? /^from\b/i : /^to\b/i).test(l) && /:/.test(l));
      const other = li >= 0 ? vpas.find((x) => lines.slice(li, li + 3).join(" ").includes(x)) : "";
      const not = (x) => !own(x) && !(out.byName && myVpas.includes(x));
      const v = (other && not(other) && other) || vpas.find(not) || (out.byName ? "" : vpas[0]);
      if (v) set("vpa", v.toLowerCase());
    }
    if ((m = /(?:\+91[\s-]?)?\b([6-9]\d{9})\b/.exec(norm.replace(/(\d{5})\s(\d{5})/g, "$1$2")))) set("phone", m[1], "low");

    // the other person
    let party = "", ownSeen = "";
    // a bank or app name ("HDFC Bank", "Yes Bank", "Paytm") is never the other person
    const bankOnly = (n) => n.split(" ").length <= 3 && isThing(n) && !n.replace(new RegExp(BANKS.map(([re]) => re.source).join("|"), "gi"), " ").replace(new RegExp(APPS.map(([re]) => re.source).join("|"), "gi"), " ").replace(/\b(bank|ltd|limited|of|india|a\/c|app|upi|pay|payments?)\b/gi, " ").trim();
    const pick = (n) => { if (!n) return ""; if (own(n)) { ownSeen = ownSeen || n.replace(/\s+(\S+\s+)?bank\b.*$/i, ""); return ""; } if (bankOnly(n)) return ""; return n; };
    const nameAfter = (re) => {
      for (let i = 0; i < lines.length; i++) {
        const mm = re.exec(lines[i]);
        if (!mm) continue;
        const rest = pick(cleanName(lines[i].slice(mm.index + mm[0].length)));
        if (rest) return rest;
        const next = !/₹|\d{6,}/.test(lines[i + 1] || "") ? pick(cleanName(lines[i + 1] || "")) : "";
        if (next) return next;
      }
      return "";
    };
    // a long name that goes on in the next line ("SUJEET RAJENDRA" / "CHAVATHE", then the UPI ID)
    const whole = (t) => { const n = lines[t.at + 1] || ""; return /^[A-Z][A-Z .]{2,24}$/.test(n) && /@/.test(lines[t.at + 2] || "") && !NOT_NAME.test(n) && !isThing(n) ? cleanName(`${lines[t.at].replace(t.to ? TO : FROM, "")} ${n}`) : t.name; };
    const side = out.kind === "income" ? fromOther : toOther;
    if (side) party = whole(side);
    else if (theirs && gotIt) party = "";   // the sender's own screen doesn't show their name: don't guess it from an advert
    else if (out.kind === "income") party = nameAfter(/^(received from|from|by)\b[:\s]*/i) || nameAfter(/\b(received from|paid you by|from|sent by|by)\b[:\s]*/i);
    else party = nameAfter(/^(paid successfully to|paid to|sent to|you paid|to)\b[:\s]*/i) || nameAfter(/\b(paid successfully to|paid to|sent to|payment to|transferred to|beneficiary(?: name)?|to)\b[:\s]*/i);
    if (!(theirs && gotIt)) {
    if (!party) for (const mm of norm.matchAll(/(?:paid|sent|received|transferred)\s+₹?\s?[\d,.]+\s+(?:to|from)\s+([A-Za-z][A-Za-z .]{2,40}?)(?:\s+(?:on|ref|upi|via|using|a\/c|at)\b|[.,\n]|$)/gi)) { party = pick(cleanName(mm[1])); if (party) break; }
    if (!party) for (const mm of norm.matchAll(/\b(?:to|from|by)\s+(?:vpa\s+)?([A-Za-z][A-Za-z .]{2,40}?)(?:\s+(?:on|ref|upi|a\/c|at)\b|[.,\n]|$)/gi)) { party = pick(cleanName(mm[1])); if (party) break; }
    // Paytm and Navi print the name right above the other person's UPI ID
    if (!party && out.vpa) { const i = lines.findIndex((l) => l.toLowerCase().includes(out.vpa)); const l = i > 0 ? lines[i - 1] : "", n = cleanName(l);
      if (n && /^[A-Za-z][A-Za-z .'-]{1,40}$/.test(n) && !/\b(paid|received|successful|payment|transaction|completed|upi|to|from)\b/i.test(l) && !APPS.some(([re]) => re.test(l)) && !BANKS.some(([re]) => re.test(l))) party = pick(n); }
    // Some apps show only the name, big, right under the amount
    if (!party) { const i = lines.findIndex((l) => /^₹\s?[\d,]/.test(l)); for (const l of i >= 0 ? [lines[i - 1], lines[i + 1], lines[i - 2]] : []) { const n = cleanName(l || ""); if (n && /^[A-Z][a-z]+(\s[A-Z][a-z.]+){0,3}$/.test(n) && !/\b(paid|received|successful|payment|transaction|completed|upi)\b/i.test(l) && !APPS.some(([re]) => re.test(l)) && !BANKS.some(([re]) => re.test(l))) { if (pick(n)) { party = n; break; } } } }
    if (!party && out.vpa && /[a-z]{3,}/i.test(out.vpa.split("@")[0].replace(/\d+/g, " "))) party = pick(cleanName(out.vpa.split("@")[0].replace(/[._-]+/g, " ").replace(/\d+/g, " ").replace(/\b(paytm|phonepe|gpay|upi|pay|razorpay|bharatpe|mab|q)\b/gi, " ")));
    // Only your own name anywhere: both sides are you (a real self transfer)
    if (!party && ownSeen && (out.bothMe || (!gaveIt && !gotIt && !(out.vpa && !own(out.vpa))))) party = ownSeen;
    }
    if (party) set("party", party, out.vpa || /paid to|received from/i.test(flat) ? "high" : "low");

    // my bank and account
    // your bank: a line about your account (not someone's UPI ID like name@okhdfcbank)
    const bankLine = lines.find((l) => !/@/.test(l) && !/\b(powered by|in partnership with|upi partner)\b/i.test(l) && /bank|a\/c|account|debited from|credited to|xx\d|•+\s?\d|\*{2,}\d/i.test(l) && BANKS.some(([re]) => re.test(l))) || "";
    // "Powered by YES BANK" is the app's partner bank, not yours
    const noVpa = norm.replace(/^.*\b(powered by|in partnership with|upi partner)\b.*$/gim, " ").replace(/[\w.-]+@[\w.-]+/g, " ");
    for (const [re, name] of BANKS) if (re.test(bankLine || noVpa)) { set("bank", name, bankLine ? "high" : "low"); break; }
    const noVpa2 = norm.replace(/[•*xX.\w-]*@[\w.-]+/g, " ");
    if ((bankLine && (m = /\bbank\b\s*[-–:•·]*\s*[xX*•]*\s*(\d{3,4})\b/i.exec(bankLine)))
      || (m = /(?:a\/?c|acct|account|card)(?:\s*(?:no\.?|number|ending(?:\s+with)?))?[\s:.]*[xX*•]*\s*[xX*•]+\s*(\d{3,6})\b/i.exec(noVpa2)) || (m = /[xX*•]{2,}\s?(\d{3,4})\b/.exec(noVpa2))
      || (m = /\bbank\b\s*[-–:•·]*\s*(\d{4})\b/i.exec(noVpa2))) set("acct", m[1].slice(-4));

    // Their screen: that bank and app are theirs, unless a bank is written under your own name
    if (theirs) {
      if (out.bank) out.otherBank = { bank: out.bank, acct: out.acct || "" };
      delete out.bank; delete out.acct;
      const l = mySide.find((x) => !/@/.test(x) && BANKS.some(([re]) => re.test(x)));
      if (l) { set("bank", BANKS.find(([re]) => re.test(l))[1]); if ((m = /(\d{3,4})\)?\s*$/.exec(l))) set("acct", m[1]); }
    }

    // which app
    // "…@ibl on PhonePe" is the other person's app, not the one this screen is from
    const appText = norm.replace(/@[\w.-]+\s+on\s+[a-z .]{3,20}$/gim, " ");
    for (const [re, name] of APPS) if (re.test(appText)) { set("app", name); break; }
    if (!out.app && /\b(dear customer|a\/c|avl bal|available balance)\b/i.test(norm)) set("app", "Bank SMS");
    if (!out.app && out.bank) set("app", out.bank + " app", "low");

    if (theirs) { out.theirApp = out.app || ""; delete out.app; }

    // date and time
    const today = new Date();
    let date = null;
    if (/\btoday\b/i.test(norm)) date = new Date(today);
    else if (/\byesterday\b/i.test(norm)) { date = new Date(today); date.setDate(date.getDate() - 1); }
    if (!date && (m = /\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})[,\s-]+(\d{2,4})\b(?!\s*[:.]\s*\d)/.exec(norm))) {   // not the hour in "22 Dec, 05:12 PM"
      const mo = MON[m[2].slice(0, 4).toLowerCase()] ?? MON[m[2].slice(0, 3).toLowerCase()];
      if (mo != null) date = new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], mo, +m[1]);
    }
    if (!date && (m = /\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/.exec(norm)) && MON[m[1].slice(0, 3).toLowerCase()] != null) date = new Date(+m[3], MON[m[1].slice(0, 3).toLowerCase()], +m[2]);
    if (!date && (m = /\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})\b/.exec(norm))) date = new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]);
    if (!date && (m = [...norm.matchAll(/\b(\d{1,2})\s+([A-Za-z]{3,9})\b/g)].find((x) => MON[x[2].slice(0, 3).toLowerCase()] != null))) date = new Date(today.getFullYear(), MON[m[2].slice(0, 3).toLowerCase()], +m[1]);
    if (date && !/\b20\d{2}\b/.test(norm) && date > new Date(today.getTime() + 864e5)) date.setFullYear(date.getFullYear() - 1);   // "28 Dec" seen in January
    if (date && !isNaN(date) && date <= new Date(today.getTime() + 864e5)) set("date", iso(date));
    else set("date", iso(today), "low");
    {
      const times = [...norm.matchAll(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?/gi),
        // the reader sometimes turns ":" into "." ("7.00 PM"): only with AM / PM, so amounts aren't taken as times
        ...norm.matchAll(/\b(\d{1,2})\.(\d{2})\s*([ap]\.?m\.?)(?![a-z])/gi)];
      const firstLine = lines[0] || "";
      m = times.find((t) => t[3]) || times.find((t) => !(firstLine.includes(t[0].trim()) && /^\d{1,2}:\d{2}$/.test(firstLine.split(/\s/)[0]))) || null;
    }
    if (m) {
      let h = +m[1]; const mi = +m[2], ap = (m[3] || "").toLowerCase();
      if (ap.startsWith("p") && h < 12) h += 12; if (ap.startsWith("a") && h === 12) h = 0;
      if (h < 24 && mi < 60) set("time", `${pad(h)}:${pad(mi)}`, ap ? "high" : "low");
    }

    // a note written on the payment
    if ((m = /\b(?:note|message|remarks?|purpose|description)\s*[:-]\s*(.{2,60})/i.exec(norm))) set("note", m[1].trim());
    else {
      // GPay / PhonePe show your note as a short line just under the amount and name
      const i = lines.findIndex((l) => /^₹\s?[\d,]/.test(l));
      for (const cand of i >= 0 ? lines.slice(i + 1, i + 4) : []) {
        if (/^[A-Za-z][A-Za-z0-9 ,.'!&-]{2,40}$/.test(cand) && !NOT_NAME.test(cand) && !/^(pay again|check.{0,2}balance|balance pay|split (expense|bill)|view details|share|having issues|send again|repeat|congratulations|scratch|cashback|home|scan)\b/i.test(cand) && !BANKS.some(([re]) => re.test(cand)) && !APPS.some(([re]) => re.test(cand))
          && cleanName(cand) !== out.party && !own(cleanName(cand)) && !WORDS.test(cand) && !/^(from|to|in|paid to|received from)$/i.test(lines[lines.indexOf(cand) - 1] || "") && !/@/.test(cand) && !/\b(paid|received|successful|completed|pending|failed|to|from)\b/i.test(cand)) { set("note", cand, "low"); break; }
      }
    }
    return out;
  }

  /* ═════════════ 2. Find the entry ═════════════ */
  const alertsLoad = () => { try { const a = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
  const alertsSave = (a) => localStorage.setItem("plnr-alerts-v1", JSON.stringify(a.slice(0, 1000)));
  const partyOf = (desc) => { const mm = /^UPI~.*?---\s*(.+)$/.exec(desc || ""); return mm ? mm[1].trim() : ""; };
  const sameName = (a, b) => { const x = String(a || "").toLowerCase().trim(), y = String(b || "").toLowerCase().trim(); if (x && x === y) return true; a = x.split(/\s+/)[0]; b = y.split(/\s+/)[0]; return a.length > 2 && a === b; };
  // a name made up from a UPI ID or cut short ("Qb A", "Rk"): a real name from a screenshot may replace it
  const WEAK = /^([a-z]{1,2}(\s|$))+$/i;
  const dayDiff = (a, b) => Math.round((new Date(a) - new Date(b)) / 864e5);
  const tsOf = (p) => { const [y, mo, d] = p.date.split("-").map(Number); const [h, mi] = (p.time || "12:00").split(":").map(Number); return new Date(y, mo - 1, d, h, mi).getTime(); };
  // names plnr writes when it doesn't know who it was: a screenshot's real name replaces them
  const PLACEHOLDER = /^(unknown|someone|found by (calculator|balance) check|added from bank balance)/i;
  function alertFor(t) {
    return alertsLoad().find((a) => (a.kind === "income" ? "income" : "expense") === t.kind && Math.abs(a.amount - t.amount) < 0.005 && iso(new Date(a.time)) === t.date && (!a.party || !partyOf(t.desc) || sameName(a.party, partyOf(t.desc)))) || null;
  }

  /** UTR against UTR: "same", "near" (one or two digits misread), "different", or "" when there's nothing to compare. */
  function refCompare(a, b) {
    a = String(a || "").toUpperCase(); b = String(b || "").toUpperCase();
    if (!a || !b) return "";
    if (a === b) return "same";
    if (!/^\d{12}$/.test(a) || !/^\d{12}$/.test(b)) return "";   // an app's own ID next to a UTR says nothing
    let off = 0; for (let i = 0; i < 12; i++) if (a[i] !== b[i]) off++;
    return off <= 2 ? "near" : "different";
  }
  const refOf = (t) => t.info?.ref || alertFor(t)?.ref || "";
  const nameOf = (t) => partyOf(t.desc) || t.info?.party || alertFor(t)?.party || "";
  const timeOf = (t) => { if (t.info?.time) return t.info.time; const a = alertFor(t); if (!a) return ""; const d = new Date(a.time); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  function findMatches(p) {
    let list = window.plnrTxList?.() || [];
    if (p.ref) {
      const byInfo = list.find((t) => t.info?.ref && String(t.info.ref).toUpperCase() === p.ref);
      if (byInfo) return { level: "exact", list: [byInfo] };
      const al = alertsLoad().find((a) => a.ref && String(a.ref).toUpperCase() === p.ref);
      if (al) {
        const t = list.find((x) => x.kind === (al.kind === "income" ? "income" : "expense") && Math.abs(x.amount - al.amount) < 0.005 && x.date === iso(new Date(al.time)))
          || list.find((x) => x.kind === (al.kind === "income" ? "income" : "expense") && Math.abs(x.amount - al.amount) < 0.005 && Math.abs(dayDiff(x.date, iso(new Date(al.time)))) <= 1 && sameName(nameOf(x), al.party));
        if (t) return { level: "exact", list: [t], alert: al };
        if (al.self) return { level: "exact-self", list: [], alert: al };
      }
    }
    // a different UTR is a different payment, even with the same name, amount and day
    const same = list.filter((t) => t.kind === p.kind && Math.abs(t.amount - p.amount) < 0.005 && !(p.conf?.ref !== "low" && Math.abs(dayDiff(t.date, p.date)) <= 1 && refCompare(p.ref, refOf(t)) === "different"));
    const likely = same.filter((t) => t.date === p.date && (() => {
      const al = alertFor(t);
      if (refCompare(p.ref, refOf(t)) === "near") return true;
      if (p.party && (sameName(partyOf(t.desc), p.party) || sameName(t.info?.party, p.party) || sameName(al?.party, p.party))) return true;
      if (p.bank && (A_bank(t.desc) === p.bank || al?.bank === p.bank)) return true;
      const nm = nameOf(t);
      if (p.time && t.info?.time && Math.abs(new Date(`2000-01-01T${t.info.time}`) - new Date(`2000-01-01T${p.time}`)) <= 10 * 60000 && (!p.party || !nm || PLACEHOLDER.test(nm))) return true;
      if (p.time && al && Math.abs(al.time - tsOf(p)) <= 30 * 60000) return true;
      return false;
    })());
    if (likely.length > 1) {   // the UTR, then the time, tells which one it is
      const mins = (x) => { const [h, mi] = String(x).split(":").map(Number); return h * 60 + mi; };
      const near = likely.filter((t) => refCompare(p.ref, refOf(t)) === "near"), timed = p.time ? likely.filter((t) => timeOf(t) && Math.abs(mins(timeOf(t)) - mins(p.time)) <= 2) : [];
      const best = near.length === 1 ? near : timed.length === 1 ? timed : null;
      if (best) return { level: "likely", list: best };
    }
    if (likely.length) return { level: likely.length === 1 ? "likely" : "several", list: likely };
    const possible = same.filter((t) => Math.abs(dayDiff(t.date, p.date)) <= 1).sort((a, b) => Math.abs(dayDiff(a.date, p.date)) - Math.abs(dayDiff(b.date, p.date)));
    if (possible.length) return { level: "possible", list: possible };
    return { level: "none", list: [] };
  }
  const A_bank = (desc) => { const mm = /^UPI~(.*?)---/.exec(desc || ""); return mm ? mm[1].trim() : ""; };

  /* ═════════════ 3. Category ═════════════ */
  const GENERIC = new Set(["", "Other", "One-time", "Other income", "Self transfer"]);
  const RULES = {
    expense: [["Food", /zomato|swiggy|domino|pizza|kfc|mcdonald|burger|cafe|café|chai|tea|restaurant|dhaba|bakery|biryani|food|eats|starbucks|blinkit|zepto|instamart|bigbasket|grocer|kirana|dmart|milk|dinner|lunch|breakfast/i],
      ["Shopping", /amazon|flipkart|myntra|ajio|meesho|nykaa|croma|reliance|decathlon|store|mart|shop|fashion/i],
      ["Bills", /jio|airtel|vodafone|bsnl|electric|power|gas|water|recharge|dth|bill|insurance/i], ["Rent", /\brent\b|landlord|\bpg\b|hostel/i], ["EMI", /\bemi\b|loan|finance/i]],
    income: [["Salary", /salary|payroll|stipend/i], ["Business", /business|client|invoice|order|sale/i]],
  };
  function guessCategory(kind, party, note) {
    const cats = window.plnrCategories?.(kind) || [];
    const key = String(party || "").toLowerCase();
    if (key) {
      const past = (window.plnrTxList?.() || []).filter((t) => t.kind === kind && (partyOf(t.desc).toLowerCase() === key || String(t.info?.party || "").toLowerCase() === key) && !GENERIC.has(t.category || "")).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
      if (past[0]) return past[0].category;
    }
    for (const [name, re] of RULES[kind] || []) if ((re.test(party || "") || re.test(note || "")) && cats.includes(name)) return name;
    return "";
  }
  const descFor = (p) => `UPI~${p.bank || p.app || "Bank"}--- ${p.party || (p.kind === "income" ? "Unknown sender" : "Unknown")}`;
  const infoFor = (p) => { const i = { source: "screenshot" }; for (const k of ["time", "ref", "party", "vpa", "phone", "bank", "acct", "app", "note"]) if (p[k]) i[k] = p[k]; return i; };

  /* ═════════════ 4. Apply ═════════════ */
  const undoStack = [];
  function upsertAlert(p, opts = {}) {
    const all = alertsLoad();
    // find it in the list that gets saved (alertFor reads its own copy: changes made there were lost)
    const hit = (opts.match && alertFor(opts.match)) || (opts.match2 && alertFor(opts.match2));
    let a = (p.ref && all.find((x) => x.ref && String(x.ref).toUpperCase() === p.ref)) || (hit && all.find((x) => x.id === hit.id)) || null;
    // the same payment (same kind and amount, same minute, same bank, no different ref) is the same alert
    if (!a) a = all.find((x) => x.id === `${tsOf(p)}-${p.kind}-${p.amount}`) || all.find((x) => x.kind === p.kind && Math.abs(x.amount - p.amount) < 0.005 && Math.abs(x.time - tsOf(p)) <= 2 * 60000
      && (!x.bank || !p.bank || x.bank === p.bank) && refCompare(x.ref, p.ref) !== "different" && !x.self === !opts.self) || null;
    const before = a ? { ...a } : null;
    if (!a) {
      a = { id: `${tsOf(p)}-${p.kind}-${p.amount}`, kind: p.kind, amount: p.amount, party: p.party || "", bank: p.bank || "", acct: p.acct || "", app: p.app || "", ref: p.ref || "", time: tsOf(p), read: true, source: "screenshot" };
      if (opts.self) a.self = true;
      all.unshift(a); all.sort((x, y) => y.time - x.time);
    } else {
      // a stand-in entry ("Found by calculator check", added before the real details were known): the screenshot's details win
      const standIn = PLACEHOLDER.test(a.party || "") || WEAK.test(a.party || "") || a.app === "Manual";
      for (const k of ["party", "bank", "acct", "app", "ref"]) if (p[k] && (!a[k] || (standIn && (k === "party" || k === "app")))) a[k] = p[k];
      if (standIn && p.time && p.conf?.time === "high" && iso(new Date(a.time)) === p.date) a.time = tsOf(p);
      if (opts.self) a.self = true;
      a.source = a.source || "screenshot";
    }
    alertsSave(all);
    window.plnrAlerts?.refresh?.();
    return { id: a.id, before, created: !before };
  }
  function restoreAlert(r) {
    const all = alertsLoad();
    const i = all.findIndex((x) => x.id === r.id);
    if (i < 0) return;
    if (r.created) all.splice(i, 1); else all[i] = r.before;
    alertsSave(all);
  }

  async function keepShot(ids, blob) {
    if (!blob || !window.plnrShots) return;
    for (const id of ids.filter(Boolean)) { try { await window.plnrShots.put(id, blob); } catch {} }
  }

  /* ═════════════ Check before saving: photos (easier to misread), or when something important is missing ═════════════ */
  function review(p, blob, why) {
    return new Promise((resolve) => {
      const A = window.plnrAccounts, accs = (A?.load?.() || []).filter((a) => a.status !== "frozen");
      const found = p.bank || p.acct || p.app ? A?.accountFor?.(p) : null;
      let kind = p.kind || "expense", acc = found && accs.some((a) => a.id === found.id) ? found.id : null, cat = null;
      const url = blob ? URL.createObjectURL(blob) : "";
      const digits = (a) => (a.acct ? " ••" + String(a.acct).slice(-4) : "");
      document.getElementById("scReview")?.remove(); document.getElementById("scToast")?.remove();
      const o = document.createElement("div");
      o.id = "scReview"; o.className = "nm-overlay";
      o.innerHTML = `<div class="nm-card al-card acc-sheet sc-review" role="dialog" aria-modal="true" aria-labelledby="scrTitle">
        <div class="al-head"><h2 id="scrTitle" class="nm-title">Check and save</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
        <form class="acc-picks scr-form" autocomplete="off" novalidate>
          <div class="scr-top">${url ? `<button type="button" class="scr-photo" data-photo aria-label="See the photo"><img src="${url}" alt=""></button>` : ""}
            <div class="scr-main"><div class="scr-kind" role="radiogroup" aria-label="Paid or received"><button type="button" role="radio" data-kind="expense">I paid</button><button type="button" role="radio" data-kind="income">I received</button></div>
            <label class="scr-amt"><span>₹</span><input name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" aria-label="Amount" placeholder="0" value="${p.amount || ""}"></label></div></div>
          ${p.altAmount ? `<button type="button" class="scr-alt" data-alt>Is it ${rupees(p.altAmount)}? Tap to use that</button>` : ""}
          <p class="acc-help">${esc(why)}${p.amount && p.conf?.date === "low" ? " <b>The date couldn't be read, so today is filled in. Please check it.</b>" : ""}</p>
          <label class="scr-f"><span data-who></span><input name="party" maxlength="40" value="${esc(p.party || "")}" placeholder="Name or shop"></label>
          ${accs.length ? `<div class="scr-f"><span data-bankq></span><div class="calc-banks scr-banks">${accs.map((a) => `<button type="button" data-acc="${esc(a.id)}">${window.plnrBanks?.logo?.(a.bank, "xs") || ""}<span>${esc(a.bank)}${esc(digits(a))}</span></button>`).join("")}<button type="button" data-acc="cash"><span>Cash / other</span></button></div></div><p class="scr-bal" data-bal aria-live="polite"></p>` : ""}
          <div class="scr-two"><label class="scr-f"><span>Date</span><input name="date" type="date" max="${iso(new Date())}" value="${esc(p.date || iso(new Date()))}"></label>
            <label class="scr-f"><span>Time</span><input name="time" type="time" value="${esc(p.time || "")}"></label></div>
          <label class="scr-f"><span>Category</span><select name="cat"></select></label>
          <label class="scr-f"><span>Note</span><input name="note" maxlength="60" value="${esc(p.note || "")}" placeholder="Optional"></label>
          ${p.ref || p.vpa || p.app ? `<p class="scr-more">${[p.app && p.conf?.app !== "low" ? esc(p.app) : "", p.ref ? "Ref " + esc(p.ref) : "", p.vpa ? esc(p.vpa) : ""].filter(Boolean).join(" · ")}</p>` : ""}
        </form>
        <p class="scr-err" role="alert" hidden></p>
        <div class="acc-actions"><button class="nm-save" type="button" data-save>Save</button></div></div>`;
      document.body.appendChild(o);
      requestAnimationFrame(() => o.classList.add("open"));
      const form = o.querySelector("form"), F = form.elements;
      const now = () => ({ ...p, kind, amount: Math.round((+F.amount.value || 0) * 100) / 100, date: F.date.value || iso(new Date()), time: F.time.value || "" });
      const cats = () => {
        const list = window.plnrCategories?.(kind) || [], sel = cat || guessCategory(kind, F.party.value.trim(), F.note.value) || (kind === "income" ? "One-time" : "Other");
        F.cat.innerHTML = [...new Set([...list, sel])].map((c) => `<option${c === sel ? " selected" : ""}>${esc(c)}</option>`).join("");
      };
      const draw = () => {
        o.querySelectorAll("[data-kind]").forEach((b) => { const on = b.dataset.kind === kind; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); });
        o.querySelector("[data-who]").textContent = kind === "income" ? "From" : "Paid to";
        if (!accs.length) return;
        o.querySelector("[data-bankq]").textContent = kind === "income" ? "Which bank did it come into?" : "Which bank was it paid from?";
        o.querySelectorAll("[data-acc]").forEach((b) => { b.classList.toggle("on", b.dataset.acc === acc); b.setAttribute("aria-pressed", String(b.dataset.acc === acc)); });
        const a = accs.find((x) => x.id === acc), bal = a && A.balanceOf(a), n = now(), el = o.querySelector("[data-bal]");
        el.textContent = !a || !n.amount ? "" : findMatches(n).level === "exact" ? "Duplicate: this payment is already in plnr, so it won't be added again."
          : !bal.known ? `${a.bank} has no balance set, so only the entry is added.`
          : tsOf(n) > (bal.since || 0) ? `${a.bank}: ${signed(bal.amount)} → ${signed(bal.amount + (kind === "income" ? n.amount : -n.amount))}`
          : `${a.bank}'s balance is newer than this payment, so it stays ${signed(bal.amount)}.`;
      };
      const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => { o.remove(); if (url) URL.revokeObjectURL(url); }, 300); };
      const fail = (msg, el) => { const e = o.querySelector(".scr-err"); e.textContent = msg; e.hidden = false; el?.focus?.(); };
      form.addEventListener("input", (e) => { if (e.target === F.cat) cat = F.cat.value; else if (e.target === F.party || e.target === F.note) cats(); o.querySelector(".scr-err").hidden = true; draw(); });
      form.addEventListener("submit", (e) => { e.preventDefault(); o.querySelector("[data-save]").click(); });
      o.addEventListener("click", (e) => {
        const t = e.target;
        if (t === o || t.closest(".al-x")) { close(); resolve(null); return; }
        const k = t.closest("[data-kind]"); if (k) { kind = k.dataset.kind; cat = null; cats(); draw(); return; }
        const b = t.closest("[data-acc]"); if (b) { acc = b.dataset.acc; o.querySelector(".scr-err").hidden = true; draw(); return; }
        if (t.closest("[data-alt]")) { F.amount.value = p.altAmount; t.closest("[data-alt]").remove(); draw(); return; }
        if (t.closest("[data-photo]")) { const big = document.createElement("div"); big.className = "tx-big"; big.innerHTML = `<img src="${url}" alt="The photo">`; big.onclick = () => big.remove(); document.body.appendChild(big); return; }
        if (!t.closest("[data-save]")) return;
        const n = now();
        if (!(n.amount > 0)) return fail("Type the amount.", F.amount);
        if (n.date > iso(new Date())) return fail("The date can't be in the future.", F.date);
        if (accs.length && !acc) return fail(kind === "income" ? "Choose the bank it came into." : "Choose the bank it was paid from.", o.querySelector("[data-acc]"));
        n.party = F.party.value.trim(); n.note = F.note.value.trim(); n.category = F.cat.value;
        const a = accs.find((x) => x.id === acc);
        if (a) { n.bank = a.bank; n.acct = a.acct ? String(a.acct).slice(-4) : ""; }
        else if (acc === "cash") { n.bank = ""; n.acct = ""; n.app = "Cash"; }
        n.status = "success"; delete n.altAmount;
        n.conf = { ...(p.conf || {}), amount: "high", kind: "high", date: "high", ...(n.time ? { time: "high" } : {}) };
        close(); resolve(n);
      });
      cats(); draw();
    });
  }
  const signed = (n) => (n < 0 ? "−" : "") + rupees(Math.abs(Math.round(n * 100) / 100));
  /** "HDFC Bank balance: ₹550" for the result card. */
  const balanceLine = (p) => { const a = window.plnrAccounts?.accountFor?.(p), b = a && window.plnrAccounts.balanceOf(a); return b?.known ? `${a.bank} balance: ${signed(b.amount)}` : ""; };

  /** The payment is already in plnr: show both side by side. sure = same UTR. → true when it should be added anyway. */
  function duplicate(t, p, { sure, blob, filled = [] } = {}) {
    return new Promise((resolve) => {
      const inc = p.kind === "income", mine = (x) => "You" + (x ? ` · ${x}` : "");
      const bankOld = A_bank(t.desc) || t.info?.bank || "", when = (d, tm) => `${new Date(d + "T12:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}${tm ? ", " + fmtTime(tm) : ""}`;
      const oldName = nameOf(t), oldTime = timeOf(t), oldRef = refOf(t), rc = refCompare(p.ref, oldRef);
      const nameSame = !p.party || !oldName ? null : sameName(p.party, oldName);
      const bankSame = !p.bank || !bankOld ? null : p.bank === bankOld;
      const other = [p.party || "not shown", oldName || "not saved", nameSame], me = [mine(p.bank), mine(bankOld), bankSame];
      const rows = [
        ["UTR / Ref", p.ref || "not shown", oldRef || "not saved", rc === "same" ? true : rc ? false : null],
        ["Amount", rupees(p.amount), rupees(t.amount), Math.abs(p.amount - t.amount) < 0.005],
        ["Date", when(p.date, p.time), when(t.date, oldTime), p.date === t.date],
        ["Sender", ...(inc ? other : me)], ["Receiver", ...(inc ? me : other)],
      ];
      const mark = (v) => v === true ? `<i class="ok" aria-label="same">✓</i>` : v === false ? `<i class="no" aria-label="different">≠</i>` : `<i aria-label="can't compare">–</i>`;
      document.getElementById("scDup")?.remove(); document.getElementById("scToast")?.remove();
      const o = document.createElement("div");
      o.id = "scDup"; o.className = "nm-overlay";
      o.innerHTML = `<div class="nm-card al-card acc-sheet sc-dup" role="alertdialog" aria-modal="true" aria-labelledby="scdTitle" aria-describedby="scdText">
        <div class="al-head"><h2 id="scdTitle" class="nm-title">${sure ? "Duplicate payment" : "Is this a duplicate?"}</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
        <div class="acc-picks scd-body">
          <p id="scdText" class="scd-msg">${sure ? "This payment is already in plnr, with the same UTR. It was not added again." : rc === "near" ? "A payment with almost the same UTR is already in plnr. A digit may have been misread." : "A payment like this is already in plnr, but there's no UTR to compare."}</p>
          <table class="scd-table"><thead><tr><th></th><th scope="col">Scanned</th><th scope="col">In plnr</th><th></th></tr></thead><tbody>
          ${rows.map(([k, a, b, v]) => `<tr class="${v === false ? "diff" : ""}"><th scope="row">${k}</th><td>${esc(a)}</td><td>${esc(b)}</td><td>${mark(v)}</td></tr>`).join("")}</tbody></table>
          ${filled.length ? `<p class="acc-help">Missing details added to the old entry: ${esc(filled.join(", "))}.</p>` : ""}
        </div>
        <div class="acc-actions">${sure ? `<button class="nm-skip" type="button" data-view>View entry</button><button class="nm-save" type="button" data-no>OK</button>`
          : `<button class="nm-skip" type="button" data-yes>It's a new payment, add it</button><button class="nm-save" type="button" data-no>Same payment, don't add</button>`}</div></div>`;
      document.body.appendChild(o);
      requestAnimationFrame(() => o.classList.add("open"));
      window.plnrBuzz?.(30);
      const close = (v) => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 300); resolve(v); };
      o.addEventListener("click", (e) => {
        if (e.target.closest("[data-yes]")) close("add");
        else if (e.target.closest("[data-no]")) close("same");
        else if (e.target.closest("[data-view]")) { close("same"); setTimeout(() => window.plnrEditTx?.(t.kind, t.id), 330); }
        else if (e.target === o || e.target.closest(".al-x")) close("closed");
      });
    });
  }

  /** The heart of it: one read screenshot → update, add, ask, or say why not. */
  async function handle(text, blob, opts = {}) {
    // the last text the reader got, kept on this device only (not synced) to find out why a picture was misread
    try { localStorage.setItem("plnr-scan-last-v1", JSON.stringify({ at: Date.now(), text: String(text || "").slice(0, 4000) })); } catch {}
    // A calculator screenshot (your own money count): compare it with plnr instead of reading a payment
    const calc = window.plnrCalc?.check?.(text);
    if (calc) return calc;
    let p = parse(text), checked = false;
    // the phone's reader can miss the big amount: read the picture once more with the other reader
    if ((!p.amount || p.gaps) && blob && !opts.read) {
      try {
        const two = await readPicture(blob, { photo: true }), q = parse(two.text);
        if (q.amount) {
          const agree = p.amount === q.amount || p.amount === q.altAmount;
          if (!p.amount || !q.gaps) { delete p.altAmount; delete p.gaps; for (const k of ["amount", "altAmount", "gaps"]) if (q[k]) p[k] = q[k]; p.conf.amount = q.conf.amount; }
          if (agree) { if (p.amount !== q.amount || q.altAmount) two.amount ||= q.altAmount; else { p.conf.amount = "high"; delete p.gaps; } }
          if (two.amount && p.altAmount === two.amount) { p.amount = two.amount; p.conf.amount = "high"; delete p.altAmount; }
          for (const k of ["ref", "date", "time", "party", "bank", "acct", "myVpa"]) if (q[k] && (!p[k] || (k === "date" && p.conf.date === "low")) && !(p.theirs && /party|bank|acct/.test(k))) { p[k] = q[k]; p.conf[k] = q.conf[k]; }
          if (!p.kind && q.kind) { p.kind = q.kind; p.conf.kind = q.conf.kind; p.byName = q.byName; p.theirs = q.theirs; }
        }
      } catch {} finally { busy(false); }
    }
    if (opts.amount && p.altAmount === opts.amount) { p.amount = opts.amount; p.conf.amount = "high"; delete p.altAmount; }
    const check = async (why) => { const n = await review(p, blob, why); if (n) { p = n; checked = true; delete p.guessed; } return !!n; };
    if (!p.amount || !p.kind) {
      if (!await check(p.amount ? "plnr couldn't tell if you paid or received this. Please check." : "plnr couldn't read the amount. Type it here, or close this and take a clearer photo.")) return { result: "cancelled", p };
    }
    if (p.status === "failed" || p.status === "pending") {
      card({ title: "This payment didn't go through", body: `${rupees(p.amount)} ${p.kind === "income" ? "from" : "to"} ${p.party || "someone"} shows as ${p.status}. Nothing was added.`, tone: "warn" });
      return { result: p.status, p };
    }
    // On the other person's screen, a bank that is one of yours (same bank, same digits) means the money came from you
    let fromMine = false;
    if (p.otherBank?.acct) {
      const mine = (window.plnrAccounts?.load?.() || []).find((a) => a.acct && window.plnrAccounts.bankKey(a.bank) === window.plnrAccounts.bankKey(p.otherBank.bank) && String(a.acct).endsWith(p.otherBank.acct));
      if (mine && p.kind === "income") fromMine = true; else if (mine && !p.bank) { p.bank = mine.bank; p.acct = p.otherBank.acct; }
    }
    const learn = () => { if (!p.myVpa || p.guessed) return; const a = window.plnrAccounts?.accountFor?.(p); if (a && (p.bank || p.acct)) window.plnrAccounts.learnVpa?.(p.myVpa, a.id, p.kind !== "income"); };
    { const a = window.plnrAccounts?.accountFor?.(p); if (a && !p.bank && !p.acct) p.guessed = true;   // not on the picture: worked out from your UPI ID or app
      if (a?.bank && p.bank !== a.bank) p.bank = a.bank;
      if (a?.acct && !p.acct) p.acct = String(a.acct).slice(-4);
      // the screenshot shows the app and your bank ("Google Pay" + "Canara Bank 7219"): remember it for that app's notifications
      if (a && (p.bank || p.acct) && p.app && p.app !== "Bank SMS") window.plnrAccounts.learnApp?.(p.app, a.id); }   // ••7219 is your Canara account, whatever the message says
    const seen = findMatches(p).level, known = !checked && ((p.ref && p.conf.ref !== "low" && seen === "exact") || fromMine);
    const hasBank = () => !(window.plnrAccounts?.load?.() || []).length || !!window.plnrAccounts.accountFor(p) || p.app === "Cash";
    const askBank = () => p.kind === "income" && p.myVpa ? `This came to your UPI ID ${p.myVpa}. Pick the bank it goes to. plnr will remember it.` : p.kind === "income" ? "You received this. Pick the bank it came into, then save." : "plnr couldn't tell which of your banks this was. Pick it, then save.";
    // everything important was read clearly: no need to ask, even for a photo
    const clear = p.conf.kind === "high" && p.conf.amount === "high" && !p.altAmount && p.conf.date === "high" && (p.party || p.byName);
    if (!checked && !known) {
      const accs = window.plnrAccounts?.load?.() || [], noBank = accs.length && !window.plnrAccounts.accountFor(p);
      const doubt = p.conf.kind === "low" || p.gaps || (opts.photo && !clear);
      if (doubt || (noBank && seen !== "likely")) {
        const why = noBank ? askBank() : "This is what plnr read. Fix anything that's wrong, then save.";
        if (!await check(why)) return { result: "cancelled", p };
      }
    }
    // Self transfer only when both sides are you: the reader found no one else's name (only yours)
    if (fromMine && !p.party) p.party = "You";
    let self = fromMine || !!(p.party && window.plnrSelf?.isOwn?.(p.party));
    // only your name was read, not both sides: ask before calling it a self transfer
    if (self && !fromMine && !p.bothMe && !checked) {
      if (!await check("Only your own name was read on this picture. If you paid someone else, type their name; if it really went to your own account, just save.")) return { result: "cancelled", p };
      self = !!(p.party && window.plnrSelf?.isOwn?.(p.party));
    }
    // you paid, but no name was read: ask who it went to
    if (!self && !checked && !p.party && p.kind === "expense" && !p.theirs) {
      if (!await check("plnr couldn't read who you paid. Type the name, then save.")) return { result: "cancelled", p };
    }
    // your own transfer, already noted from the other side
    if (!self && p.theirs && p.kind === "income" && !p.party && p.time && alertsLoad().some((a) => a.self && Math.abs(a.amount - p.amount) < 0.005 && Math.abs(a.time - tsOf(p)) <= 10 * 60000)) {
      card({ title: `Self transfer · ${rupees(p.amount)}`, body: "This is already in plnr as money moved between your own accounts. Nothing was added.", tone: "info" });
      return { result: "duplicate", p };
    }
    // remember which bank your UPI ID pays into
    learn();
    if (self && !window.plnrSelf.counted()) {
      const old = p.ref && alertsLoad().find((a) => a.self && refCompare(a.ref, p.ref) === "same" && a.kind === p.kind);
      if (old) {
        await duplicate({ kind: p.kind, id: "", amount: +old.amount, date: iso(new Date(old.time)), desc: "", info: { ref: old.ref, party: old.party, bank: old.bank } }, p, { sure: true });
        return { result: "duplicate", p };
      }
      const r = upsertAlert(p, { self: true });
      await keepShot([r.id], blob);
      // the picture shows both of your banks: the other one goes down by the same amount
      let r2 = null;
      if (fromMine && !alertsLoad().some((a) => a.kind === "expense" && Math.abs(a.amount - p.amount) < 0.005 && ((a.ref && a.ref === p.ref) || Math.abs(a.time - tsOf(p)) <= 10 * 60000)))
        r2 = upsertAlert({ ...p, kind: "expense", bank: p.otherBank.bank, acct: p.otherBank.acct, ref: "" }, { self: true });
      undoStack.push({ type: "alert", r, r2 });
      toast({ title: `Self transfer · ${rupees(p.amount)}`, lines: ["Money moved between your own accounts", "Kept in Alerts, not counted"], alertId: r.id });
      return { result: "self", p };
    }
    // "₹650" read as "7650": if a payment for the shorter amount is already there, it's that one; otherwise ask
    if (p.altAmount) {
      const ma = findMatches({ ...p, amount: p.altAmount });
      if (ma.level === "exact" || ma.level === "likely") { p.amount = p.altAmount; }
      else if (!checked && !await check(`Please check the amount. The picture reads ${rupees(p.amount)}, but the "₹" may have been read as a digit.`)) return { result: "cancelled", p };
    }
    const m = findMatches(p);
    if (m.level === "exact" || m.level === "likely") {
      const t = m.list[0], nameNow = partyOf(t.desc), sure = m.level === "exact";
      // an entry still waiting for its details ("Found by calculator check", no name yet): this scan completes it
      if (!sure && (!nameNow || PLACEHOLDER.test(nameNow)) && refCompare(p.ref, refOf(t)) !== "near") return update(t, p, blob, m.alert);
      if (sure) {
        const u = Math.abs(t.amount - p.amount) < 0.005 ? await update(t, p, blob, m.alert, true) : null;
        const now = (window.plnrTxList?.() || []).find((x) => x.id === t.id) || t;
        await duplicate(t, p, { sure, blob, filled: (u?.changes || []).map((c) => c.replace(/^\+ /, "")) });
        return { result: "duplicate", p, id: now.id };
      }
      const say = await duplicate(t, p, { sure, blob });
      if (say === "add") { if (!hasBank() && !await check(askBank())) return { result: "cancelled", p }; learn(); return add(p, blob); }
      if (say === "same") await update(t, p, blob, m.alert, true);
      return { result: "duplicate", p, id: t.id };
    }
    if (m.level === "several" || m.level === "possible") return pick(m.list, p, blob);
    return add(p, blob);
  }

  async function add(p, blob) {
    const category = p.category || guessCategory(p.kind, p.party, p.note) || (p.kind === "income" ? "One-time" : "Other");
    const n = window.plnrAddTx?.([{ kind: p.kind, amount: p.amount, date: p.date, desc: descFor(p), category, addCategory: true, info: infoFor(p) }]) || 0;
    if (!n) { card({ title: "Couldn't add it", body: "Please try again.", tone: "warn" }); return { result: "error", p }; }
    const id = (window.plnrLastAdded || [])[0];
    const r = upsertAlert(p);
    await keepShot([r.id, id], blob);
    undoStack.push({ type: "add", id, r });
    const bank = p.bank ? p.bank + (p.acct ? " ••" + p.acct : "") : "";
    toast({
      title: `Added ${rupees(p.amount)} ${p.kind === "income" ? "from" : "paid to"} ${p.party || (p.kind === "income" ? "someone" : "someone")}`,
      lines: [[category, p.time ? fmtTime(p.time) : "", bank].filter(Boolean).join(" · "), p.guessed && p.myVpa ? `${p.bank} found from your UPI ID ${p.myVpa}` : "", p.note ? `“${p.note}”` : "", balanceLine(p)].filter(Boolean),
      alertId: r.id, entry: { kind: p.kind, id },
      change: p.guessed ? async () => {
        const n = await review({ ...p, guessed: false }, blob, "Pick the right bank. plnr will remember it for this UPI ID.");
        if (!n || undoStack[undoStack.length - 1]?.id !== id) return;
        undo(true); delete n.guessed;
        const a = window.plnrAccounts.accountFor(n); if (a && n.bank && p.myVpa) window.plnrAccounts.learnVpa?.(p.myVpa, a.id);
        await add(n, blob);
      } : null,
    });
    window.plnrAccounts?.redraw?.(); window.plnrBanks?.render?.();
    return { result: "added", p, id };
  }

  /** quiet: no questions and no message (the duplicate window says it). */
  async function update(t, p, blob, al, quiet) {
    const changes = [], prev = { desc: t.desc, category: t.category, info: t.info ? { ...t.info } : undefined, date: t.date };
    const next = { desc: t.desc, category: t.category, info: { ...(t.info || {}) }, date: t.date };
    // Ask before changing the amount or the day.
    if (Math.abs(t.amount - p.amount) > 0.005) {
      if (!confirm(`The screenshot says ${rupees(p.amount)}, but the entry is ${rupees(t.amount)}. Keep the entry's amount?\n\nOK = keep ${rupees(t.amount)} · Cancel = stop`)) return { result: "cancelled", p };
    }
    if (!quiet && p.date !== t.date && p.conf.date === "high" && Math.abs(dayDiff(p.date, t.date)) === 1) {
      if (confirm(`The screenshot is dated ${p.date}, the entry ${t.date}. Move the entry to ${p.date}?`)) { next.date = p.date; changes.push(`${t.date} → ${p.date}`); }
    }
    const nameNow = partyOf(t.desc);
    if (p.party && (!nameNow || PLACEHOLDER.test(nameNow) || (WEAK.test(nameNow) && !WEAK.test(p.party)))) { next.desc = descFor({ ...p, bank: p.bank || A_bank(t.desc) }); changes.push(`${nameNow || "No name"} → ${p.party}`); }
    else if (!t.desc && p.party) { next.desc = descFor(p); changes.push(`+ ${p.party}`); }
    if (GENERIC.has(t.category || "") && t.category !== "Self transfer") {
      const c = p.category && !GENERIC.has(p.category) ? p.category : guessCategory(p.kind, p.party, p.note);
      if (c && c !== t.category) { next.category = c; changes.push(`${t.category || "No category"} → ${c}`); }
    }
    const label = { ref: "UPI ref", time: "time", party: "name", vpa: "UPI ID", phone: "phone", bank: "bank", acct: "account", app: "app", note: "note" };
    for (const k of Object.keys(label)) {
      if (!p[k] || next.info[k]) continue;
      if (t.info?.source === "manual" && p.conf[k] === "low") continue;   // never overwrite your own edits with a guess
      next.info[k] = p[k];
      if (k === "party" && changes.some((c) => c.endsWith("→ " + p.party))) continue;   // already said
      changes.push(k === "time" ? `+ time ${fmtTime(p.time)}` : k === "note" ? `+ note “${p.note}”` : `+ ${label[k]}`);
    }
    next.info.source = next.info.source || "screenshot";
    if (next.date !== t.date) {
      const removed = window.plnrRemoveTx?.((x) => x.id === t.id) || [];
      window.plnrAddTx?.([{ kind: t.kind, amount: t.amount, date: next.date, desc: next.desc, category: next.category, addCategory: true, info: next.info }]);
      const newId = (window.plnrLastAdded || [])[0];
      undoStack.push({ type: "move", oldEntry: removed[0], newId });
      t = { ...t, id: newId, date: next.date };
    } else if (changes.length) {
      window.plnrEnsureCategory?.(t.kind, next.category);
      window.plnrEachTx?.((x) => { if (x.id !== t.id) return false; x.desc = next.desc; x.category = next.category; x.info = next.info; return true; });
      undoStack.push({ type: "update", id: t.id, prev });
    }
    // look for its payment alert under the entry's old name first (it still has the stand-in name), then the new one
    const r = upsertAlert({ ...p, date: next.date }, { match: { ...t, desc: prev.desc }, match2: { ...t, desc: next.desc } });
    if (!changes.length) undoStack.push({ type: "alert", r });
    await keepShot([r.id, t.id], blob);
    if (!quiet) toast({
      title: changes.length ? `Updated: ${rupees(t.amount)} ${t.kind === "income" ? "from" : "paid to"} ${p.party || nameNow || "someone"}` : `Already up to date · ${rupees(t.amount)}`,
      lines: changes.length ? changes.slice(0, 6) : ["This payment is already in plnr. Screenshot saved with it."],
      alertId: r.id, entry: { kind: t.kind, id: t.id },
    });
    window.plnrBanks?.render?.();
    return { result: changes.length ? "updated" : "same", p, changes, id: t.id };
  }

  function undo(quiet) {
    const u = undoStack.pop();
    if (!u) return;
    if (u.type === "add") { window.plnrRemoveTx?.((x) => x.id === u.id); restoreAlert(u.r); }
    if (u.type === "update") { window.plnrEachTx?.((x) => { if (x.id !== u.id) return false; x.desc = u.prev.desc; x.category = u.prev.category; if (u.prev.info) x.info = u.prev.info; else delete x.info; return true; }); }
    if (u.type === "move") { window.plnrRemoveTx?.((x) => x.id === u.newId); if (u.oldEntry) window.plnrAddTx?.([{ kind: u.oldEntry.kind, amount: u.oldEntry.amount, date: u.oldEntry.date, desc: u.oldEntry.desc, category: u.oldEntry.category, info: u.oldEntry.info }]); }
    if (u.type === "alert") { if (u.r2) restoreAlert(u.r2); restoreAlert(u.r); }
    // an update also kept its alert step; undo that too
    if (u.type === "update" && undoStack.length && undoStack[undoStack.length - 1]?.type === "alert") restoreAlert(undoStack.pop().r);
    window.plnrBanks?.render?.();
    if (quiet !== true) card({ title: "Undone", body: "plnr. is back to how it was.", tone: "info" });
  }
  window.plnrScanUndo = undo;

  /* Several possible entries: you pick, or say it's a new one. */
  function pick(list, p, blob) {
    return new Promise((resolve) => {
      document.getElementById("scPick")?.remove();
      const o = document.createElement("div");
      o.id = "scPick"; o.className = "nm-overlay";
      o.innerHTML = `<div class="nm-card al-card sc-card" role="dialog" aria-modal="true" aria-label="Which payment is this?">
        <div class="al-head"><h2 class="nm-title">Is this a duplicate?</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
        <p class="acc-help">The screenshot shows <b>${rupees(p.amount)}</b> ${p.kind === "income" ? "from" : "to"} <b>${esc(p.party || "someone")}</b> on ${esc(p.date)}${p.time ? " at " + fmtTime(p.time) : ""}. Payments like it are already in plnr. If it's one of these, tap it and nothing is added twice.</p>
        <div class="sc-opts">${list.map((t, i) => `<button type="button" class="sc-opt" data-i="${i}"><b>${esc(partyOf(t.desc) || t.desc || "No detail")}</b><small>${esc(t.date)} · ${esc(t.category || "")}</small><span>${rupees(t.amount)}</span></button>`).join("")}</div>
        <button class="nm-save" type="button" data-new>It's a new payment, add it</button></div>`;
      document.body.appendChild(o);
      requestAnimationFrame(() => o.classList.add("open"));
      const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 300); };
      o.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-i]");
        if (b) { close(); resolve(await update(list[+b.dataset.i], p, blob)); return; }
        if (e.target.closest("[data-new]")) { close(); resolve(await add(p, blob)); return; }
        if (e.target === o || e.target.closest(".al-x")) { close(); resolve({ result: "cancelled", p }); }
      });
    });
  }

  const fmtTime = (t) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? "am" : "pm"}`; };

  /* Result card with Undo / View / Edit. */
  function toast({ title, lines = [], alertId, entry, change }) {
    document.getElementById("scToast")?.remove();
    const el = document.createElement("div");
    el.id = "scToast"; el.className = "sc-toast"; el.setAttribute("role", "status");
    el.innerHTML = `<div class="sc-t-head"><span class="sc-t-ico">📷</span><b>${esc(title)}</b><button type="button" class="sc-t-x" aria-label="Close">✕</button></div>
      ${lines.length ? `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}
      <div class="sc-t-acts"><button type="button" data-undo>Undo</button>${change ? `<button type="button" data-change>Change bank</button>` : ""}${alertId && window.plnrBanks ? `<button type="button" data-view>View</button>` : ""}${entry?.id && window.plnrEditTx ? `<button type="button" data-edit>Edit</button>` : ""}</div>`;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("on"));
    window.plnrBuzz?.(14);
    const close = () => { el.classList.remove("on"); setTimeout(() => el.remove(), 300); };
    let timer = setTimeout(close, 9000);
    el.addEventListener("pointerenter", () => clearTimeout(timer));
    el.addEventListener("click", (e) => {
      if (e.target.closest(".sc-t-x")) return close();
      if (e.target.closest("[data-undo]")) { close(); undo(); return; }
      if (e.target.closest("[data-change]")) { close(); change(); return; }
      if (e.target.closest("[data-view]")) { close(); window.plnrBanks.openTx(alertId); return; }
      if (e.target.closest("[data-edit]")) { close(); window.plnrEditTx(entry.kind, entry.id); }
    });
  }

  /* ═════════════ 5. Reading the picture ═════════════ */
  let tessLoading = null;
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    return tessLoading ||= new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
      s.onload = () => res(window.Tesseract); s.onerror = () => { tessLoading = null; rej(new Error("network")); };
      document.head.appendChild(s);
    });
  }
  function busy(on, msg = "Reading the screenshot…") {
    let el = document.getElementById("scBusy");
    if (!on) { el?.remove(); return; }
    if (!el) { el = document.createElement("div"); el.id = "scBusy"; el.className = "sc-busy"; document.body.appendChild(el); }
    el.innerHTML = `<span class="sc-spin"></span>${esc(msg)}`;
  }
  /** A photo of a screen: even out the light, make it grey with strong contrast and dark text on white. */
  async function cleanPhoto(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(2, 2200 / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(bmp, 0, 0, w, h);
    const s = document.createElement("canvas"); s.width = Math.max(1, w >> 5); s.height = Math.max(1, h >> 5);   // the light, without the text
    const sx = s.getContext("2d"); sx.imageSmoothingQuality = "high"; sx.drawImage(c, 0, 0, s.width, s.height);
    const l = document.createElement("canvas"); l.width = w; l.height = h;
    const lx = l.getContext("2d", { willReadFrequently: true }); lx.imageSmoothingQuality = "high"; lx.drawImage(s, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h), a = d.data, b = lx.getImageData(0, 0, w, h).data;
    for (let i = 0; i < a.length; i += 4) {
      const g = a[i] * .3 + a[i + 1] * .59 + a[i + 2] * .11, bg = b[i] * .3 + b[i + 1] * .59 + b[i + 2] * .11;
      const v = 255 - Math.min(255, Math.max(0, (Math.abs(g - bg) - 10) * 3.2));   // text differs from what's around it, light or dark
      a[i] = a[i + 1] = a[i + 2] = v;
    }
    x.putImageData(d, 0, 0); bmp.close?.();
    return c;
  }
  const readScore = (t) => { const p = parse(t || ""); return (p.amount ? 3 : 0) + (p.conf.amount === "high" ? 2 : 0) + (p.kind ? 2 : 0) + (p.ref ? 2 : 0) + (p.conf.date === "high" ? 1 : 0) + (p.myVpa ? 1 : 0) + (p.party ? 1 : 0) + (p.bank ? 1 : 0); };

  /** Read the text of a picture on this device → {text, amount: settled by two readings}. */
  async function readPicture(file, opts = {}) {
    const T = await loadTesseract();
    busy(true, "Reading the picture… (first time takes a moment)");
    // "Sparse text" suits app screens: big amount, scattered labels.
    const w = await T.createWorker("eng");
    let amount;
    try {
      await w.setParameters({ tessedit_pageseg_mode: "11" });
      let { data: { text } } = await w.recognize(file);
      if ((opts.photo || !text.trim() || readScore(text) < 7) && !window.plnrCalc?.read?.(text)) {   // read a cleaned-up copy too, keep the better one
        try {
          const t2 = (await w.recognize(await cleanPhoto(file))).data.text, a1 = parse(text), a2 = parse(t2);
          if (readScore(t2) > readScore(text) || window.plnrCalc?.read?.(t2)) text = t2;
          // both readings agree on an amount, one of them with a clear "₹": that settles it
          for (const [x, y] of [[a1, a2], [a2, a1]]) if (x.conf.amount === "high" && x.amount === y.altAmount) amount = x.amount;
        } catch {}
      }
      return { text: text || "", amount };
    } finally { await w.terminate(); }
  }
  async function scanFile(file, opts = {}) {
    if (!file) return;
    busy(true, opts.photo ? "Reading the photo…" : undefined);
    try {
      const blob = await window.plnrShots?.shrink?.(file).catch(() => file) || file;
      const got = await readPicture(file, opts);
      busy(false);
      return await handle(got.text || "", blob, { ...opts, amount: got.amount, read: true });
    } catch (e) {
      busy(false);
      card({ title: "Couldn't read the screenshot", body: /network/.test(String(e?.message)) ? "The reader needs the internet the first time. Your screenshot isn't uploaded." : "Try another screenshot.", tone: "warn" });
    }
  }
  const CAMERA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.200l1.200-1.800h6.200L16.300 6h1.200A2.500 2.500 0 0 1 20 8.500v8a2.500 2.500 0 0 1-2.500 2.500h-11A2.500 2.500 0 0 1 4 16.500z"/><circle cx="12" cy="12.300" r="3.400"/></svg>',
    GALLERY = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4.500" width="16" height="15" rx="2.500"/><circle cx="9" cy="9.500" r="1.500"/><path d="m4.500 17 4.500-4.500 3 3 3-3 4.500 4.500"/></svg>';
  /** Camera or photos? */
  function choose() {
    document.getElementById("scChoose")?.remove();
    const o = document.createElement("div");
    o.id = "scChoose"; o.className = "nm-overlay";
    o.innerHTML = `<div class="nm-card al-card sc-choose" role="dialog" aria-modal="true" aria-labelledby="sccTitle">
      <div class="al-head"><h2 id="sccTitle" class="nm-title">Add from a picture</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <p class="acc-help">A payment, a bank message or your calculator. plnr reads it on this device.</p>
      <div class="scc-two"><button type="button" data-cam>${CAMERA}<b>Take a photo</b><small>Paid from another phone? Photograph its screen.</small></button>
      <button type="button" data-gal>${GALLERY}<b>Choose a photo</b><small>Screenshots or pictures already on this device.</small></button></div>
      <button type="button" class="scc-sms" data-sms><b>💬 Paste bank SMS</b><small>Copied a bank message? Paste it.</small></button></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 300); };
    o.addEventListener("click", (e) => {
      if (e.target === o || e.target.closest(".al-x")) close();
      else if (e.target.closest("[data-cam]")) { close(); takePhoto(); }
      else if (e.target.closest("[data-gal]")) { close(); pickImage(); }
      else if (e.target.closest("[data-sms]")) { close(); pasteSms(); }
    });
  }
  function takePhoto() {
    if (app?.takePhoto) { app.takePhoto(); return; }
    if (app) { card({ title: "The camera needs the new plnr app", body: "Install the latest plnr app once. Until then, take the photo with your camera and use “Choose a photo”.", tone: "warn" }); return; }
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "image/*"; inp.setAttribute("capture", "environment");
    inp.onchange = () => scanFile(inp.files?.[0], { photo: true });
    inp.click();
  }
  function pickImage() {
    if (app?.scanImage) { app.scanImage(); return; }        // phone: its own picker + ML Kit
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "image/*"; inp.multiple = true;
    inp.onchange = async () => { for (const f of inp.files || []) await scanFile(f); };
    inp.click();
  }

  /* Bank SMS as text: shared from Messages (long-press > Share > plnr.) or pasted. No SMS permission needed,
     so it works in every plnr (phone app, web link, PC). Several messages at once are added one by one. */
  const AMT_RE = /(?:₹|\brs\.?|\binr)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?/i;
  function splitSms(text) {
    const parts = String(text || "").split(/\n\s*\n+/).map((x) => x.trim()).filter((x) => AMT_RE.test(x));
    return parts.length > 1 ? parts : [String(text || "").trim()];
  }
  async function handleSms(text) {
    const parts = splitSms(text).filter(Boolean);
    if (!parts.length) { card({ title: "Nothing to add", body: "Copy or share a bank payment message, then try again.", tone: "warn" }); return; }
    for (const t of parts) await handle(t, null, { sms: true });
  }
  async function readClipboard() {
    try { if (app?.clipboardText) return app.clipboardText() || ""; } catch {}
    try { return await navigator.clipboard.readText(); } catch { return ""; }
  }
  async function pasteSms() {
    document.getElementById("scPaste")?.remove();
    const o = document.createElement("div");
    o.id = "scPaste"; o.className = "nm-overlay";
    const shareTip = app ? "Faster: in Messages, long-press the bank SMS → Share → plnr." : "Copy the bank message on your phone or from the bank's email, then paste it here.";
    o.innerHTML = `<div class="nm-card al-card sc-paste" role="dialog" aria-modal="true" aria-labelledby="scpTitle">
      <div class="al-head"><h2 id="scpTitle" class="nm-title">Paste bank SMS</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <p class="acc-help">${shareTip} You can paste several messages; leave an empty line between them.</p>
      <textarea class="sc-paste-box" rows="6" placeholder="Rs.500.00 debited from A/c XX4521 on 23-12-26 to VPA rahul@ybl. UPI Ref 436512987000…"></textarea>
      <button class="nm-save" type="button" data-add>Add payment</button>
      <button class="nm-skip" type="button" data-cancel>Cancel</button></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const box = o.querySelector("textarea");
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 300); };
    const clip = await readClipboard();
    if (clip && AMT_RE.test(clip)) box.value = clip.slice(0, 6000);
    setTimeout(() => box.focus(), 60);
    o.addEventListener("click", async (e) => {
      if (e.target === o || e.target.closest(".al-x") || e.target.closest("[data-cancel]")) close();
      else if (e.target.closest("[data-add]")) { const t = box.value; close(); await handleSms(t); }
    });
  }

  /* Android: screenshots shared to plnr. (or picked) arrive read by ML Kit. */
  const b64ToBlob = (b64) => { try { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: "image/jpeg" }); } catch { return null; } };
  let taking = false;
  async function takeShared() {
    if (!app?.takeShared || taking) return;
    taking = true;
    try {
      let list = [];
      try { list = JSON.parse(app.takeShared() || "[]"); } catch {}
      for (const s of list) {
        const blob = s.thumb ? b64ToBlob(s.thumb) : null;
        // The phone's reader failed or found no text: try the in-app reader on the same picture.
        if ((s.error || !String(s.text || "").trim()) && blob) { await scanFile(new File([blob], "shot.jpg", { type: "image/jpeg" }), { photo: !!s.photo }); continue; }
        if (s.error) { card({ title: "Couldn't open the screenshot", body: "Try sharing it again from the Gallery or Photos app.", tone: "warn" }); continue; }
        if (s.sms) { await handleSms(s.text || ""); continue; }
        await handle(s.text || "", blob, { photo: !!s.photo });
      }
    } finally { taking = false; }
  }
  window.addEventListener("plnr-android", (e) => {
    if (e.detail?.event === "sharedScreenshot") setTimeout(takeShared, 200);
    if (e.detail?.event === "scanBusy") busy(e.detail.value === "on");
  });

  /* Buttons: "Scan screenshot" in the + menu; 📷 on a category page. */
  function addButtons() {
    const menu = document.getElementById("fabMenu");
    if (menu && !document.getElementById("fabScan")) {
      const b = document.createElement("div");
      b.className = "fab-option scan"; b.id = "fabScan"; b.innerHTML = `<span class="fo-icon">📷</span> Scan screenshot`;
      b.addEventListener("click", () => { document.getElementById("fab")?.click(); setTimeout(pickImage, 120); });
      menu.appendChild(b);
    }
    if (menu && !document.getElementById("fabSms")) {
      const b = document.createElement("div");
      b.className = "fab-option scan"; b.id = "fabSms"; b.innerHTML = `<span class="fo-icon">💬</span> Paste bank SMS`;
      b.addEventListener("click", () => { document.getElementById("fab")?.click(); setTimeout(pasteSms, 120); });
      menu.appendChild(b);
    }
  }
  document.addEventListener("click", (e) => {
    const head = e.target.closest?.(".cp-head");
    if (head && !head.querySelector(".cp-scan")) return;
  }, true);
  new MutationObserver(() => {
    const h = document.querySelector(".cp-page .cp-head");
    if (h && !h.querySelector(".cp-scan")) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "cp-scan"; b.setAttribute("aria-label", "Scan a payment screenshot"); b.textContent = "📷";
      b.addEventListener("click", pickImage);
      h.appendChild(b);
    }
  }).observe(document.body, { childList: true });

  /* Settings → "Auto-check new screenshots" (phone app only, off by default). */
  const watchStatus = () => { try { return JSON.parse(app.screenshotWatchStatus()); } catch { return { on: false, access: false }; } };
  function watchLabel() { const s = watchStatus(); return s.on && s.access ? "On" : "Off"; }
  function addWatchRow() {
    if (!app?.screenshotWatchStatus || document.getElementById("settingsShots")) return !!document.getElementById("settingsShots") || !app?.screenshotWatchStatus;
    const anchor = document.getElementById("settingsClear");
    if (!anchor) return false;
    const row = document.createElement("div");
    row.className = "settings-item"; row.id = "settingsShots"; row.tabIndex = 0; row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">Auto-check new screenshots</span><span class="si-arrow"><span id="settingsShotsVal" class="si-sub">${watchLabel()}</span> ›</span>`;
    anchor.parentNode.insertBefore(row, anchor);
    const openIt = () => {
      document.getElementById("shOverlay")?.remove();
      const on = watchStatus().on && watchStatus().access;
      const o = document.createElement("div");
      o.id = "shOverlay"; o.className = "nm-overlay";
      o.innerHTML = `<div class="nm-card" role="dialog" aria-modal="true" aria-label="Auto-check new screenshots">
        <div class="nm-badge" aria-hidden="true" style="animation:none">📷</div>
        <h2 class="nm-title">Auto-check new screenshots</h2>
        <p class="nm-sub">When you take a screenshot that looks like a payment, plnr. shows a notification: <b>“Payment screenshot found · Add to plnr.?”</b> Tap Add and it's filled in. Screenshots are read on this phone and never uploaded. plnr. needs permission to see your photos for this.</p>
        <button class="nm-save" type="button" id="shToggle">${on ? "Turn off" : "Turn on"}</button>
        <button class="nm-skip" type="button" id="shClose">Close</button></div>`;
      document.body.appendChild(o);
      requestAnimationFrame(() => o.classList.add("open"));
      const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 300); };
      o.querySelector("#shToggle").onclick = () => { close(); app.setScreenshotWatch(!on); };
      o.querySelector("#shClose").onclick = close;
      o.addEventListener("click", (e) => { if (e.target === o) close(); });
    };
    row.addEventListener("click", openIt);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openIt(); } });
    return true;
  }
  window.addEventListener("plnr-android", (e) => {
    if (e.detail?.event !== "screenshotWatch") return;
    const v = e.detail.value, el = document.getElementById("settingsShotsVal");
    if (el) el.textContent = watchLabel();
    card(v === "on" ? { title: "Auto-check is on", body: "Take a payment screenshot and plnr. will offer to add it.", tone: "good" }
      : v === "off" ? { title: "Auto-check is off", body: "Share screenshots to plnr. whenever you like.", tone: "info" }
      : v === "limited" ? { title: "plnr. can only see some photos", body: "Choose “Allow all” for photos in Settings → Apps → plnr. → Permissions, so new screenshots can be checked.", tone: "warn" }
      : { title: "Photo access not allowed", body: "Auto-check stays off. You can still share screenshots to plnr.", tone: "warn" });
  });

  window.plnrScan = { parse, handle, findMatches, pick: pickImage, choose, takePhoto, scanFile, cleanPhoto, takeShared, pasteSms, handleSms, splitSms };
  function init() { addButtons(); takeShared(); let n = 0; const t = setInterval(() => { if (addWatchRow() || ++n > 40) clearInterval(t); }, 300); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") takeShared(); });
})();
