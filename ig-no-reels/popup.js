(() => {
  const DEFAULTS = {
    hideReelsTab: true,
    blockReelsRoutes: true,
    hideSuggestedReels: true,
    hideOpenInApp: true
  };

  const storageNamespace =
    typeof browser !== "undefined" && browser.storage
      ? browser.storage
      : typeof chrome !== "undefined" && chrome.storage
        ? chrome.storage
        : null;

  const storageLocal = storageNamespace && storageNamespace.local ? storageNamespace.local : null;

  const statusEl = document.getElementById("status");
  let statusTimer = null;

  function showStatus(text) {
    if (!statusEl) return;
    statusEl.textContent = text;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      statusEl.textContent = "";
    }, 1500);
  }

  async function storageGet(keys) {
    if (!storageLocal) return { ...DEFAULTS };
    if (storageLocal.get.length <= 1) {
      try {
        const result = storageLocal.get(keys);
        if (result && typeof result.then === "function") {
          return (await result) || {};
        }
      } catch (_) {
        // Fallback to callback wrapper below
      }
    }
    return new Promise((resolve) => {
      storageLocal.get(keys, (items) => {
        resolve(items || {});
      });
    });
  }

  async function storageSet(items) {
    if (!storageLocal) return;
    if (storageLocal.set.length <= 1) {
      try {
        const result = storageLocal.set(items);
        if (result && typeof result.then === "function") {
          await result;
          return;
        }
      } catch (_) {
        // Fallback to callback wrapper below
      }
    }
    return new Promise((resolve) => {
      storageLocal.set(items, () => resolve());
    });
  }

  function syncCheckboxes(checkboxes, values) {
    checkboxes.forEach((checkbox) => {
      const key = checkbox.dataset.key;
      if (!key) return;
      checkbox.checked = key in values ? Boolean(values[key]) : DEFAULTS[key];
    });
  }

  async function init() {
    const checkboxes = Array.from(
      document.querySelectorAll('input[type="checkbox"][data-key]')
    );
    const saved = await storageGet(DEFAULTS);
    syncCheckboxes(checkboxes, saved);

    checkboxes.forEach((checkbox) => {
      const key = checkbox.dataset.key;
      checkbox.addEventListener("change", async () => {
        await storageSet({ [key]: checkbox.checked });
        showStatus("Saved");
      });
    });

    if (storageNamespace && storageNamespace.onChanged) {
      storageNamespace.onChanged.addListener((changes, areaName) => {
        if (areaName && areaName !== "local") return;
        checkboxes.forEach((checkbox) => {
          const key = checkbox.dataset.key;
          if (key && key in changes && "newValue" in changes[key]) {
            checkbox.checked = Boolean(changes[key].newValue);
          }
        });
      });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
