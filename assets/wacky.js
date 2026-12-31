/* plnr. Planner → Wacky alarms (Android app, when Wacky 1.17+ is installed).
   Every Planner task with a time becomes a one-time Wacky alarm on that day and time, labelled with the task.
   - Change the task's day, time or name: its alarm moves with it (Wacky updates the same alarm).
   - Delete the task, mark it done, or take its time off: the alarm is removed.
   - Tasks without a time, and times that are already past, get no alarm.
   What was sent is remembered on this phone only (plnr-wacky-v1, not synced), so nothing is sent twice. */
(() => {
  const A = window.PlnrAndroid;
  if (!A || typeof A.wackySet !== "function") return;           // the web version and older apps: nothing to do
  const TASKS = "plnr-tasks-v1", SENT = "plnr-wacky-v1";
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "") ?? d; } catch { return d; } };
  const at = (t) => { const [y, m, d] = String(t.date).split("-").map(Number), [h, mi] = String(t.time).split(":").map(Number); return new Date(y, m - 1, d, h, mi).getTime(); };
  const wants = (t) => t && t.id && t.text && /^\d{4}-\d{2}-\d{2}$/.test(t.date || "") && /^\d{1,2}:\d{2}$/.test(t.time || "") && !t.done && at(t) > Date.now();
  const sig = (t) => `${t.date} ${t.time} ${t.text}`;
  let busy = false, timer = 0, told = false;

  function sync() {
    if (busy || document.visibilityState !== "visible") return;   // Android only lets plnr hand over while it's open
    let ok = false; try { ok = A.hasWacky(); } catch {}
    if (!ok) return;
    busy = true;
    try {
      const tasks = read(TASKS, []), sent = read(SENT, {}), now = {};
      let added = 0;
      for (const t of Array.isArray(tasks) ? tasks : []) {
        if (!wants(t)) continue;
        now[t.id] = sig(t);
        if (sent[t.id] !== now[t.id]) {
          const [h, m] = t.time.split(":").map(Number);
          if (A.wackySet(String(t.id), h, m, t.date, String(t.text).slice(0, 60))) added++;
          else delete now[t.id];
        }
      }
      for (const id of Object.keys(sent)) if (!(id in now)) { try { A.wackyRemove(String(id)); } catch {} }
      localStorage.setItem(SENT, JSON.stringify(now));
      if (added && !told) { told = true; window.plnrNotify?.show?.({ title: added === 1 ? "Alarm set in Wacky" : `${added} alarms set in Wacky`, body: "Tasks with a time ring in Wacky on their day. Change or delete the task and the alarm follows.", tone: "good" }); }
    } finally { busy = false; }
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(sync, 700); };
  const orig = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) { orig.call(this, k, v); if (this === localStorage && k === TASKS) soon(); };
  addEventListener("storage", (e) => { if (e.key === TASKS) soon(); });
  document.addEventListener("visibilitychange", soon);
  setTimeout(sync, 2500);
  window.plnrWacky = { sync };
})();
