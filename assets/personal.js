// Personal touches: greeting + balance hero on the Budget screen, and a "Your name" setting.
(() => {
  const PROFILE_KEY = "plnr-profile-v1";

  const loadProfile = () => {
    try { return JSON.parse(localStorage.getItem(PROFILE_KEY)) || {}; } catch { return {}; }
  };
  const saveProfile = (p) => {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch {}
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (txt) => Number(String(txt || "").replace(/[^\d.]/g, "")) || 0;

  function greeting() {
    const h = new Date().getHours();
    if (h < 5) return "Burning the midnight oil";
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    if (h < 21) return "Good evening";
    return "Good night";
  }

  function initials(name) {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "✦";
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  }

  // A plnr-styled name card (replaces the browser's plain "prompt" box).
  // welcome = true is the first-open version with a friendlier title and a Skip option.
  function askName(onDone, welcome = false) {
    document.getElementById("nmOverlay")?.remove();
    const p = loadProfile();
    const o = document.createElement("div");
    o.id = "nmOverlay";
    o.className = "nm-overlay";
    o.innerHTML = `
      <form class="nm-card" role="dialog" aria-modal="true" aria-labelledby="nmTitle" autocomplete="off">
        <div class="nm-badge" aria-hidden="true">${welcome ? "👋" : "✦"}</div>
        <h2 id="nmTitle" class="nm-title">${welcome ? "Welcome to plnr<span>.</span>" : "Your name"}</h2>
        <p class="nm-sub">${welcome ? "What should we call you? It stays on this phone." : "Shown in your greeting. Stays on this phone."}</p>
        <input class="nm-input" id="nmInput" type="text" maxlength="40" placeholder="Your name" value="${esc(p.name || "")}" enterkeyhint="done" autocapitalize="words">
        <button class="nm-save" type="submit">${welcome ? "Continue" : "Save"}</button>
        <button class="nm-skip" type="button">${welcome ? "Skip for now" : "Cancel"}</button>
      </form>`;
    document.body.appendChild(o);
    const input = o.querySelector("#nmInput");
    requestAnimationFrame(() => o.classList.add("open"));
    setTimeout(() => input.focus(), welcome ? 450 : 200);

    const close = () => {
      o.classList.remove("open");
      o.classList.add("closing");
      setTimeout(() => o.remove(), 320);
    };
    const finish = (save) => {
      const prof = loadProfile();
      if (save) prof.name = input.value.trim().slice(0, 40);
      prof.askedName = true;
      saveProfile(prof);
      renderHero();
      close();
      onDone?.();
      if (save && prof.name) window.plnrNotify?.show({ title: `Hi, ${prof.name.split(/\s+/)[0]}!`, body: "", tone: "good" });
    };
    o.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); finish(true); });
    o.querySelector(".nm-skip").addEventListener("click", () => finish(false));
    o.addEventListener("click", (e) => { if (e.target === o) finish(false); });
  }

  // First open: greet and ask for a name once (after the opening animation).
  function maybeWelcome() {
    const p = loadProfile();
    if (p.name || p.askedName) return;
    const wait = () => (document.getElementById("plnrSplash") ? setTimeout(wait, 200) : setTimeout(() => (window.plnrOnboard ? window.plnrOnboard.start() : askName(null, true)), 350));   // new user: the guided start
    wait();
  }

  // Smoothly roll the big number from its old value to the new one.
  function countUp(node, targetTxt) {
    const target = num(targetTxt);
    const sign = targetTxt.includes("−") ? -1 : 1;
    const from = node._val ?? 0;
    const to = sign * target;
    node._val = to;
    cancelAnimationFrame(node._raf);
    if (from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) { node.textContent = targetTxt; return; }
    const start = performance.now();
    const dur = 900;
    const fmt = (v) => (v < 0 ? "−" : "") + "₹" + Math.round(Math.abs(v)).toLocaleString("en-IN");
    const step = (t) => {
      const p = Math.min(1, (t - start) / dur);
      const e = 1 - Math.pow(1 - p, 4);
      node.textContent = fmt(from + (to - from) * e);
      if (p < 1) node._raf = requestAnimationFrame(step);
      else node.textContent = targetTxt;
    };
    node._raf = requestAnimationFrame(step);
  }

  function buildHero() {
    const main = document.querySelector("#viewBudget .main");
    if (!main || document.getElementById("hero")) return;
    const hero = document.createElement("section");
    hero.id = "hero";
    hero.className = "hero";
    hero.innerHTML = `
      <div class="hero-top">
        <button type="button" class="hero-who" id="heroWho" aria-label="Set your name">
          <span class="hero-hello" id="heroHello"></span>
          <span class="hero-name" id="heroName"></span>
        </button>
        <button type="button" class="hero-avatar" id="heroAvatar" aria-label="Set your name"></button>
      </div>
      <div class="hero-label" id="heroLabel">Left to spend</div>
      <div class="hero-amount" id="heroAmount">₹0</div>
      <div class="hero-meter" aria-hidden="true"><span id="heroMeter"></span></div>
      <div class="hero-meter-cap"><span id="heroSpentPct">0% spent</span><span id="heroSavePct">0% saved</span></div>
      <div class="hero-chips">
        <div class="hero-chip in"><span class="hc-ico">↗</span><span><span class="hc-lbl">Income</span><span class="hc-val" id="heroIn">₹0</span></span></div>
        <div class="hero-chip out"><span class="hc-ico">↘</span><span><span class="hc-lbl">Spent</span><span class="hc-val" id="heroOut">₹0</span></span></div>
      </div>`;
    main.prepend(hero);
    document.getElementById("heroWho").addEventListener("click", () => askName());
    document.getElementById("heroAvatar").addEventListener("click", () => askName());
  }

  function renderHero() {
    if (!document.getElementById("hero")) return;
    const { name = "" } = loadProfile();
    const $ = (id) => document.getElementById(id);
    $("heroHello").textContent = greeting() + (name ? "," : "");
    $("heroName").innerHTML = name ? esc(name) : `<span class="hero-name-add">Add your name ›</span>`;
    $("heroAvatar").textContent = initials(name);

    const income = num($("sumIncome")?.textContent);
    const spent = num($("sumExpenses")?.textContent);
    const remainingTxt = $("sumRemaining")?.textContent || "₹0";
    const over = remainingTxt.includes("−");
    const month = ($("incBdTitle")?.textContent.split("·")[1] || "").trim();

    $("heroLabel").textContent = (over ? "Overspent" : "Left to spend") + (month ? ` · ${month}` : "");
    countUp($("heroAmount"), remainingTxt);
    $("hero").classList.toggle("over", over);
    $("heroIn").textContent = $("sumIncome")?.textContent || "₹0";
    $("heroOut").textContent = $("sumExpenses")?.textContent || "₹0";

    const pct = income > 0 ? Math.min(100, Math.round((spent / income) * 100)) : spent > 0 ? 100 : 0;
    $("heroMeter").style.width = pct + "%";
    $("heroSpentPct").textContent = `${income > 0 ? Math.round((spent / income) * 100) : 0}% spent`;
    $("heroSavePct").textContent = `${$("sumSavings")?.textContent || "0%"} saved`;
  }

  function watchSummary() {
    const ids = ["sumIncome", "sumExpenses", "sumRemaining", "sumSavings", "incBdTitle"];
    const obs = new MutationObserver(() => queueMicrotask(renderHero));
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) obs.observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  function addNameSetting() {
    const item = document.getElementById("settingsName");
    if (!item) return;
    const sub = document.getElementById("settingsNameVal");
    const refresh = () => { sub.textContent = loadProfile().name || "Not set"; };
    refresh();
    const go = () => askName(refresh);
    item.addEventListener("click", go);
    item.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  }

  document.addEventListener("DOMContentLoaded", () => {
    buildHero();
    renderHero();
    watchSummary();
    addNameSetting();
    maybeWelcome();
    window.addEventListener("plnr-profile", () => renderHero());
    setInterval(renderHero, 5 * 60 * 1000); // keep the greeting current
  });
})();
