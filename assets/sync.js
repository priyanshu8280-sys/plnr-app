/* plnr. Google sign-in + sync.
   Your data is kept as ONE private file (plnr-data.json) in your own Google Drive's hidden app folder
   (scope drive.appdata: plnr. can't see any other Drive file). Sign in with the same Gmail on another
   phone or on the web link and the same data shows up. Free: no server, no billing. */
(() => {
  const CLIENT_ID = "463096617808-2i6hr6u6mim3iodlt7f24rtuc15k1t73.apps.googleusercontent.com"; // Web client (public id)
  const SCOPE = "openid email profile https://www.googleapis.com/auth/drive.appdata";
  const FILE = "plnr-data.json";
  const SYNC_KEYS = ["plnr-v5", "plnr-tasks-v1", "plnr-profile-v1", "plnr-alerts-v1", "plnr-accounts-v1", "plnr-debts-v1", "plnr-calc-v1", "plnr-deleted-v1"];
  const DEL = "plnr-deleted-v1";          // {id: deletedAt} so deletions reach other devices (and aren't merged back)
  const KEEP_DELETED = 120 * 86400000;
  const META = "plnr-sync-v1";            // {email, name, fileId, syncedAt, changedAt}
  const app = window.PlnrAndroid && typeof window.PlnrAndroid.googleAuth === "function" ? window.PlnrAndroid : null;
  const card = (o) => window.plnrNotify?.show(o);

  const meta = () => { try { return JSON.parse(localStorage.getItem(META) || "{}"); } catch { return {}; } };
  const setMeta = (m) => origSet.call(localStorage, META, JSON.stringify({ ...meta(), ...m }));

  /* ── Entry ids per data key (to notice deletions) ── */
  function idsOf(k, str) {
    const out = new Set();
    let v; try { v = str ? JSON.parse(str) : null; } catch { return out; }
    if (!v) return out;
    if (k === "plnr-v5") {
      for (const m of Object.values(v.months || {})) for (const t of [...(m.incomes || []), ...(m.expenses || [])]) if (t?.id != null) out.add(String(t.id));
      for (const t of [...(v.fixedIncomes || []), ...(v.fixedExpenses || [])]) if (t?.id != null) out.add(String(t.id));
    } else if (Array.isArray(v)) for (const t of v) if (t?.id != null) out.add(String(t.id));
    return out;
  }
  const ID_KEYS = ["plnr-v5", "plnr-tasks-v1", "plnr-alerts-v1", "plnr-accounts-v1", "plnr-debts-v1"];
  const deleted = () => { try { return JSON.parse(localStorage.getItem(DEL) || "{}"); } catch { return {}; } };
  function noteDeleted(ids) {
    if (!ids.length) return;
    const d = deleted(), now = Date.now();
    for (const id of ids) d[id] = now;
    for (const [id, t] of Object.entries(d)) if (now - t > KEEP_DELETED) delete d[id];
    origSet.call(localStorage, DEL, JSON.stringify(d));
  }

  /* ── Notice local changes (any plnr data key written or removed) ── */
  const origSet = Storage.prototype.setItem;
  const origRemove = Storage.prototype.removeItem;
  const origClear = Storage.prototype.clear;
  let applying = false, pushTimer = 0;
  function changed(k, before, after) {
    if (ID_KEYS.includes(k)) {
      const now = idsOf(k, after);
      noteDeleted([...idsOf(k, before)].filter((id) => !now.has(id)));
    }
    setMeta({ changedAt: Date.now() });
    schedulePush();
  }
  // Push soon after a change (short pause so a burst of saves goes up as one write).
  function schedulePush(ms = 1200) { if (meta().email) { clearTimeout(pushTimer); pushTimer = setTimeout(() => sync("push"), ms); } }
  Storage.prototype.setItem = function (k, v) {
    const watch = this === localStorage && SYNC_KEYS.includes(k) && !applying;
    const before = watch ? localStorage.getItem(k) : null;
    origSet.call(this, k, v);
    if (watch && before !== String(v)) changed(k, before, String(v));
  };
  Storage.prototype.removeItem = function (k) {
    const watch = this === localStorage && SYNC_KEYS.includes(k) && k !== DEL && !applying;
    const before = watch ? localStorage.getItem(k) : null;
    origRemove.call(this, k);
    if (watch && before != null) changed(k, before, null);
  };
  Storage.prototype.clear = function () {
    if (this === localStorage && !applying) {
      const ids = []; for (const k of ID_KEYS) ids.push(...idsOf(k, localStorage.getItem(k)));
      const m = localStorage.getItem(META);
      origClear.call(this);
      if (m) origSet.call(this, META, m);
      noteDeleted(ids); setMeta({ changedAt: Date.now() });
      schedulePush();
      return;
    }
    origClear.call(this);
  };

  /* ── Access token ── */
  // Web: the token (1 hour, Drive app-folder only) is kept across reloads so opening the link syncs at once.
  const TOK = "plnr-gtok";
  let token = "", tokenAt = 0, waiters = [];
  if (!app) { try { const s = JSON.parse(localStorage.getItem(TOK) || "{}"); if (s.t) { token = s.t; tokenAt = s.at || 0; } } catch {} }
  const keepToken = () => { if (!app) try { origSet.call(localStorage, TOK, JSON.stringify(token ? { t: token, at: tokenAt } : {})); } catch {} };
  const fresh = () => token && Date.now() - tokenAt < 50 * 60 * 1000;
  function settle(ok, val) { const w = waiters; waiters = []; w.forEach((f) => f(ok, val)); }

  if (app) {
    window.addEventListener("plnr-android", (e) => {
      if (e.detail?.event !== "googleToken") return;
      const v = String(e.detail.value || "");
      if (v.startsWith("ok:")) { token = v.slice(3); tokenAt = Date.now(); settle(true, token); }
      else settle(false, v.slice(4) || "failed");
    });
  }

  let gisClient = null;
  function loadGis() {
    return new Promise((res, rej) => {
      if (window.google?.accounts?.oauth2) return res();
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client"; s.async = true;
      s.onload = () => res(); s.onerror = () => rej(new Error("network"));
      document.head.appendChild(s);
    });
  }

  /** interactive: may show Google's screens. Returns a token or throws. */
  function getToken(interactive) {
    if (fresh()) return Promise.resolve(token);
    return new Promise((resolve, reject) => {
      waiters.push((ok, v) => ok ? resolve(v) : reject(new Error(v)));
      if (waiters.length > 1) return;
      if (app) { app.googleAuth(!!interactive); return; }
      if (!interactive) { settle(false, "signin-needed"); return; }   // web: Google needs a tap to show its window
      loadGis().then(() => {
        gisClient = gisClient || google.accounts.oauth2.initTokenClient({
          client_id: CLIENT_ID, scope: SCOPE,
          callback: (r) => { if (r?.access_token) { token = r.access_token; tokenAt = Date.now(); keepToken(); settle(true, token); } else settle(false, r?.error || "failed"); },
          error_callback: (e) => settle(false, e?.type === "popup_closed" ? "cancelled" : (e?.type || "failed")),
        });
        gisClient.requestAccessToken({ prompt: meta().email ? "" : "select_account", login_hint: meta().email || undefined });
      }).catch(() => settle(false, "network"));
    });
  }

  /* ── Drive app folder ── */
  async function api(url, opts = {}) {
    const t = await getToken(false).catch(() => null) || await getToken(opts.interactive);
    const r = await fetch(url, { ...opts, headers: { Authorization: "Bearer " + t, ...(opts.headers || {}) } });
    if (r.status === 401) { token = ""; keepToken(); throw new Error("expired"); }
    if (!r.ok) throw new Error("drive-" + r.status);
    return r;
  }
  async function findFile() {
    const q = encodeURIComponent(`name='${FILE}'`);
    const r = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&pageSize=5`);
    const j = await r.json();
    return j.files?.[0]?.id || "";
  }
  /** Tiny request: when did the Drive copy last change? (no download) */
  async function remoteStamp(id) {
    const r = await api(`https://www.googleapis.com/drive/v3/files/${id}?fields=modifiedTime`);
    return (await r.json()).modifiedTime || "";
  }
  async function readRemote(id) {
    const r = await api(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
    return r.json();
  }
  async function writeRemote(id, body) {
    const json = JSON.stringify(body);
    if (id) {
      const r = await api(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media&fields=id,modifiedTime`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: json });
      setMeta({ remoteMod: (await r.json()).modifiedTime || "" });
      return id;
    }
    const b = "plnr" + Math.random().toString(36).slice(2);
    const multipart = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: FILE, parents: ["appDataFolder"] })}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${json}\r\n--${b}--`;
    const r = await api("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime", { method: "POST", headers: { "Content-Type": "multipart/related; boundary=" + b }, body: multipart });
    const j = await r.json();
    setMeta({ remoteMod: j.modifiedTime || "" });
    return j.id;
  }

  /* ── Snapshot / merge ── */
  function snapshot() {
    const data = {};
    for (const k of SYNC_KEYS) { const v = localStorage.getItem(k); if (v != null) data[k] = v; }
    return { app: "plnr", v: 1, updatedAt: meta().changedAt || Date.now(), data };
  }
  const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
  const byId = (a, b) => { const m = new Map(); for (const x of [...(a || []), ...(b || [])]) if (x && x.id != null) m.set(x.id, { ...m.get(x.id), ...x }); return [...m.values()]; };
  const uniq = (a, b) => [...new Set([...(a || []), ...(b || [])])];

  /* What both devices agreed on at the last sync (this device only). With it, each entry can be merged on its
     own: the side that changed it since then wins, so an older copy on the other device never overwrites a newer
     edit here just because that device changed something else later. */
  const BASE = "plnr-sync-base-v1";
  const loadBase = () => parse(localStorage.getItem(BASE), null);
  const saveBase = (data) => { try { origSet.call(localStorage, BASE, JSON.stringify(data || {})); } catch {} };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** Pick one version of a thing: the side that changed it since the last sync; both changed → the newer side. */
  function pick(l, r, b, localNewer, haveBase) {
    if (same(l, r)) return l;
    if (haveBase) { if (same(l, b)) return r; if (same(r, b)) return l; }
    return localNewer ? l : r;
  }
  /** Entries with ids, merged one by one. */
  function mergeList(l, r, b, localNewer, haveBase) {
    const L = new Map((l || []).filter((x) => x && x.id != null).map((x) => [x.id, x]));
    const R = new Map((r || []).filter((x) => x && x.id != null).map((x) => [x.id, x]));
    const B = new Map((b || []).filter((x) => x && x.id != null).map((x) => [x.id, x]));
    const out = [];
    for (const id of new Set([...L.keys(), ...R.keys()])) {
      const x = L.get(id), y = R.get(id);
      if (x && y) { out.push(pick(x, y, B.get(id), localNewer, haveBase)); continue; }
      const one = x || y;
      // on one side only: new there (keep it), or removed on the other side since the last sync (drop it)
      if (haveBase && B.has(id) && same(one, B.get(id))) continue;
      out.push(one);
    }
    // keep the order of the side that has more (lists are shown in stored order)
    const order = new Map([...(localNewer ? l : r) || [], ...(localNewer ? r : l) || []].filter((x) => x && x.id != null).map((x, i) => [x.id, i]));
    return out.sort((p, q) => (order.get(p.id) ?? 0) - (order.get(q.id) ?? 0));
  }

  /** Both sides changed: keep everything from both; each entry from the side that changed it. */
  function merge(localData, remoteData, localNewer) {
    const baseData = loadBase(), haveBase = !!baseData;
    const bd = baseData || {};
    const [older, newer] = localNewer ? [remoteData, localData] : [localData, remoteData];
    const out = { ...older, ...newer };
    // whole values (calculator check, profile…): the side that changed it
    for (const k of SYNC_KEYS) {
      if (k === DEL || !(k in localData) || !(k in remoteData)) continue;
      out[k] = pick(localData[k], remoteData[k], bd[k], localNewer, haveBase);
    }
    const l5 = parse(localData["plnr-v5"], null), r5 = parse(remoteData["plnr-v5"], null), b5 = parse(bd["plnr-v5"], null) || {};
    if (l5 && r5) {
      const [o5, n5] = localNewer ? [r5, l5] : [l5, r5];
      const m = { ...o5, ...n5, months: {} };
      for (const ym of new Set([...Object.keys(l5.months || {}), ...Object.keys(r5.months || {})])) {
        const lm = l5.months?.[ym] || {}, rm = r5.months?.[ym] || {}, bm = b5.months?.[ym] || {};
        const [om, nm] = localNewer ? [rm, lm] : [lm, rm];
        m.months[ym] = { ...om, ...nm,
          incomes: mergeList(lm.incomes, rm.incomes, bm.incomes, localNewer, haveBase),
          expenses: mergeList(lm.expenses, rm.expenses, bm.expenses, localNewer, haveBase) };
      }
      for (const k of ["fixedIncomes", "fixedExpenses"]) if (Array.isArray(l5[k]) || Array.isArray(r5[k])) m[k] = mergeList(l5[k], r5[k], b5[k], localNewer, haveBase);
      for (const k of ["incomeCats", "expenseCats"]) if (Array.isArray(o5[k]) || Array.isArray(n5[k])) m[k] = uniq(n5[k], o5[k]);
      out["plnr-v5"] = JSON.stringify(m);
    }
    for (const k of ["plnr-tasks-v1", "plnr-alerts-v1", "plnr-accounts-v1", "plnr-debts-v1"]) {
      const a = parse(localData[k], null), b = parse(remoteData[k], null);
      if (Array.isArray(a) && Array.isArray(b)) out[k] = JSON.stringify(mergeList(a, b, parse(bd[k], null), localNewer, haveBase));
    }
    // Deletions from either device win over the copy that still has the entry.
    const gone = { ...parse(older[DEL], {}), ...parse(newer[DEL], {}) };
    const now = Date.now();
    for (const [id, t] of Object.entries(gone)) if (now - t > KEEP_DELETED) delete gone[id];
    const live = (x) => !(x && x.id != null && gone[String(x.id)]);
    const v5 = parse(out["plnr-v5"], null);
    if (v5) {
      for (const m of Object.values(v5.months || {})) { if (m.incomes) m.incomes = m.incomes.filter(live); if (m.expenses) m.expenses = m.expenses.filter(live); }
      for (const k of ["fixedIncomes", "fixedExpenses"]) if (Array.isArray(v5[k])) v5[k] = v5[k].filter(live);
      out["plnr-v5"] = JSON.stringify(v5);
    }
    for (const k of ["plnr-tasks-v1", "plnr-alerts-v1", "plnr-accounts-v1", "plnr-debts-v1"]) { const a = parse(out[k], null); if (Array.isArray(a)) out[k] = JSON.stringify(a.filter(live)); }
    out[DEL] = JSON.stringify(gone);
    return out;
  }

  function applyData(data) {
    let changed = false;
    applying = true;
    try {
      for (const k of SYNC_KEYS) {
        if (data[k] != null && localStorage.getItem(k) !== data[k]) { origSet.call(localStorage, k, data[k]); changed = true; }
      }
    } finally { applying = false; }
    return changed;
  }

  function reloadSoon() {
    // Reload quietly so every screen shows the synced data (skips the opening animation).
    const u = new URL(location.href); u.searchParams.set("updated", "1"); u.hash = "";
    setTimeout(() => location.replace(u.toString()), 300);
  }

  /* ── Sync: pull newer data, push local changes ── */
  /** The person is typing or has a sheet/dialog open: applying new data now would reload under them
      (and the app's in-memory copy could then save over it), so wait a moment. */
  function userBusy() {
    const a = document.activeElement;
    if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return true;
    return !!document.querySelector(".sheet-overlay.open, .confirm-overlay.open, .p-filter-panel.open, .nm-overlay.open");
  }

  let busy = false, again = "";
  async function sync(mode = "both", { interactive = false, first = false, poll = false } = {}) {
    const m = meta();
    if (!m.email) return;
    if (busy) { if (mode === "push" || !again) again = mode; return; }   // run once more when the current sync ends
    busy = true; if (!poll) render("Syncing…");
    try {
      let id = m.fileId || await findFile();
      const localChanged = (m.changedAt || 0) > (m.syncedAt || 0);
      let remote = null;
      if (id && !first) {
        // Cheap check first: download only when the Drive copy changed since our last sync.
        let stamp = "";
        try { stamp = await remoteStamp(id); } catch (e) { if (/drive-404/.test(e.message)) id = ""; else throw e; }
        if (id && (!stamp || stamp !== m.remoteMod)) {
          if (!interactive && userBusy()) { busy = false; render(); return true; }   // pick it up on the next check
          try { remote = await readRemote(id); } catch (e) { if (/drive-404/.test(e.message)) id = ""; else throw e; }
          if (remote) setMeta({ remoteMod: stamp });
        }
      } else if (id) { try { remote = await readRemote(id); } catch (e) { if (/drive-404/.test(e.message)) id = ""; else throw e; } }
      const remoteNewer = remote && (remote.updatedAt || 0) > (m.syncedAt || 0);
      let reload = false;
      if (remote && (first || remoteNewer)) {
        if (localChanged || first) {
          const merged = merge(snapshot().data, remote.data || {}, (m.changedAt || 0) >= (remote.updatedAt || 0));
          reload = applyData(merged);
          const now = Date.now();
          id = await writeRemote(id, { app: "plnr", v: 1, updatedAt: now, data: merged });
          setMeta({ fileId: id, syncedAt: now, changedAt: now });
          saveBase(merged);
        } else {
          reload = applyData(remote.data || {});
          setMeta({ fileId: id, syncedAt: remote.updatedAt, changedAt: remote.updatedAt });
          saveBase(remote.data || {});
        }
      } else if (localChanged || !id) {
        const snap = snapshot(); snap.updatedAt = Date.now();
        id = await writeRemote(id, snap);
        setMeta({ fileId: id, syncedAt: snap.updatedAt, changedAt: snap.updatedAt });
        saveBase(snap.data);
      } else {
        setMeta({ fileId: id });
      }
      busy = false; render();
      if (reload) reloadSoon();
      else if (again) { const g = again; again = ""; setTimeout(() => sync(g), 0); }
      return true;
    } catch (e) {
      busy = false; again = "";
      const why = String(e.message || e);
      if (poll && !/signin-needed|expired/.test(why)) { render(); return false; }   // quiet background check
      render(/signin-needed|expired/.test(why) ? "Tap to sync" : /network/.test(why) ? "Offline · will retry" : "Couldn't sync · tap to retry");
      if (interactive) card({ title: "Sync didn't finish", body: errorText(why), tone: "warn" });
      return false;
    }
  }

  function errorText(why) {
    if (/developer-error-10/.test(why)) return "Google sign-in isn't ready for this app yet. Try again in a few minutes.";
    if (/cancelled/.test(why)) return "Sign-in was cancelled.";
    if (/network/.test(why)) return "No internet connection. Your data is safe on this phone.";
    return "Please try again in a moment.";
  }

  /* ── Sign in / out ── */
  async function signIn() {
    if (window.PlnrAndroid && !app) {   // older APK: Google blocks its web sign-in inside apps
      card({ title: "Update plnr. to sign in", body: "Install the latest plnr. APK, then sign in with Google here.", tone: "warn" });
      return;
    }
    render("Signing in…");
    try {
      const t = await getToken(true);
      const u = await (await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: "Bearer " + t } })).json();
      if (!u.email) throw new Error("no-email");
      setMeta({ email: u.email, name: u.name || "", picture: u.picture || "", fileId: "", syncedAt: 0 });
      const ok = await sync("both", { interactive: true, first: true });
      if (ok) card({ title: "Signed in · sync is on", body: `Your plnr. data is saved to ${u.email}. Sign in with it on another device to see the same data.`, tone: "good" });
    } catch (e) {
      render();
      const why = String(e.message || e);
      if (!/cancelled/.test(why)) card({ title: "Couldn't sign in", body: errorText(why), tone: "warn" });
    }
  }

  function signOut() {
    if (!confirm("Sign out of Google? Your data stays on this device; it just stops syncing.")) return;
    const t = token;
    origSet.call(localStorage, META, JSON.stringify({}));
    token = ""; tokenAt = 0; keepToken();
    if (t) fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(t), { method: "POST" }).catch(() => {});
    render();
    card({ title: "Signed out", body: "Sync is off. Your data is still on this device.", tone: "info" });
  }

  /* ── Settings row ── */
  function ago(t) {
    if (!t) return "";
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400) return Math.round(s / 3600) + " h ago";
    return new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  }
  function render(status) {
    const v = document.getElementById("settingsGoogleVal");
    if (!v) return;
    const m = meta();
    v.textContent = status || (m.email ? `${m.email} · ${m.syncedAt ? "synced " + ago(m.syncedAt) : "not synced yet"}` : "Sign in to sync");
  }
  function onTap() {
    const m = meta();
    if (!m.email) return signIn();
    document.getElementById("gsOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "gsOverlay"; o.className = "nm-overlay";
    o.innerHTML = `<div class="nm-card" role="dialog" aria-modal="true" aria-label="Google account">
      <div class="nm-badge" aria-hidden="true" style="animation:none">G</div>
      <h2 class="nm-title">${(m.name || "Google account").replace(/[<>&]/g, "")}</h2>
      <p class="nm-sub">${m.email.replace(/[<>&]/g, "")}<br>${m.syncedAt ? "Last synced " + ago(m.syncedAt) : "Not synced yet"}</p>
      <button class="nm-save" type="button" id="gsSync">Sync now</button>
      <button class="nm-skip" type="button" id="gsOut">Sign out</button>
      <button class="nm-skip" type="button" id="gsClose">Close</button></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 300); };
    o.querySelector("#gsSync").onclick = async () => { close(); if (await sync("both", { interactive: true })) card({ title: "Synced ✓", body: "This device and your Google Drive copy match.", tone: "good" }); };
    o.querySelector("#gsOut").onclick = () => { close(); signOut(); };
    o.querySelector("#gsClose").onclick = close;
    o.addEventListener("click", (e) => { if (e.target === o) close(); });
  }
  function addRow() {
    if (document.getElementById("settingsGoogle")) return;
    const anchor = document.getElementById("settingsClear");
    if (!anchor) return;
    const row = document.createElement("div");
    row.className = "settings-item"; row.id = "settingsGoogle"; row.tabIndex = 0; row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">Google account</span><span class="si-arrow"><span id="settingsGoogleVal" class="si-sub"></span> ›</span>`;
    const first = anchor.parentNode.querySelector(".settings-item");
    anchor.parentNode.insertBefore(row, first || anchor);
    row.addEventListener("click", onTap);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onTap(); } });
    render();
  }

  window.plnrSync = { signIn, signOut, sync, meta };
  /* Not signed in and there is real data: the data lives only on this device. Nudge (at most weekly). */
  function backupNudge() {
    if (meta().email) return;
    let n = 0;
    try { const v = JSON.parse(localStorage.getItem("plnr-v5") || "{}"); for (const m of Object.values(v.months || {})) n += (m.incomes?.length || 0) + (m.expenses?.length || 0); } catch {}
    if (n < 3) return;
    const key = "plnr-backup-nudge", last = +localStorage.getItem(key) || 0;
    if (Date.now() - last < 7 * 86400000) return;
    origSet.call(localStorage, key, String(Date.now()));
    card({ title: "Your data is only on this device", body: `${n} entries would be lost if this app's data is cleared. Tap to back up to Google (free, private).`, tone: "warn", onTap: signIn });
  }

  /* Web, signed in, token expired: Google only renews it from a tap, so the first tap anywhere renews it
     (an already-approved account needs no choice; the Google window closes by itself) and syncs. */
  let renewing = false;
  function renewOnTap(e) {
    if (app || !meta().email || fresh() || renewing || busy) return;
    if (e.target.closest?.("#settingsGoogle, #gsOverlay")) return;   // the Google row handles its own tap
    renewing = true;
    getToken(true).then(() => sync("both")).catch(() => {}).finally(() => { renewing = false; });
  }

  function init() {
    addRow();
    if (!app && meta().email) { loadGis().catch(() => {}); document.addEventListener("pointerup", renewOnTap, true); }
    if (meta().email) setTimeout(() => sync("both"), 300);
    else setTimeout(backupNudge, 6000);
    setInterval(() => { if (document.visibilityState === "visible" && meta().email && (app || fresh())) sync("both", { poll: true }); }, POLL_MS);
  }
  const POLL_MS = 15000;   // while plnr. is open, look for changes from your other devices every 15 s (a tiny request)
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  document.addEventListener("visibilitychange", () => {
    if (!meta().email) return;
    if (document.visibilityState === "visible") sync("both");
    else if ((meta().changedAt || 0) > (meta().syncedAt || 0)) { clearTimeout(pushTimer); sync("push"); }   // leaving: send changes now
  });
  window.addEventListener("online", () => { if (meta().email) sync("both"); });
  document.addEventListener("click", (e) => { if (e.target.closest?.("#settingsBtn")) setTimeout(() => { if (!busy) render(); }, 50); });
})();
