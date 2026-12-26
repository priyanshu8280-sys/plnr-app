(() => {
  const themeKey = "plnr-theme-v1";
  const prefsKey = "plnr-look-v1"; // { mode: "auto" | "manual", accent: "azure" | ... }
  const desktop = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  let theme = desktop ? "dark" : "light";
  let look = {};
  try {
    localStorage.removeItem("ai-settings-v1"); // the AI assistant was removed: erase any saved API keys

    look = JSON.parse(localStorage.getItem(prefsKey)) || {};
    const savedTheme = localStorage.getItem(themeKey);
    if (savedTheme === "dark" || savedTheme === "light") theme = savedTheme;
    if (look.mode === "auto") {
      theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
      localStorage.setItem(themeKey, theme); // keep the app's own setting in step
    }
  } catch {
    // Use the device default when preference storage is unavailable.
  }
  const root = document.documentElement;
  if (window.PlnrAndroid) root.classList.add("in-app");
  if (/[?&]updated/.test(location.search)) root.classList.add("no-splash"); // silent update reload
  // Simple view on phones, unless turned off in Settings (see assets/simple.js)
  try { if (window.matchMedia("(max-width: 65.99rem)").matches && localStorage.getItem("plnr-view-v1") !== "full") root.classList.add("simple"); } catch {}
  root.dataset.theme = theme;
  root.dataset.accent = look.accent || "azure";
  root.style.colorScheme = theme;
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.content = theme === "dark" ? "#0a0a0c" : "#f4f4f6";
})();
