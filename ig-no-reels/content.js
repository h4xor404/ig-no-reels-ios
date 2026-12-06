(() => {
  const DEFAULTS = {
    hideReelsTab: true,
    blockReelsRoutes: true,
    hideSuggestedReels: true,
    hideOpenInApp: true
  };

  const ROOT_ATTRS = {
    hideReelsTab: "data-ig-hide-reels-tab",
    blockReelsRoutes: "data-ig-block-reels-routes",
    hideSuggestedReels: "data-ig-hide-suggested-reels",
    hideOpenInApp: "data-ig-hide-open-in-app"
  };

  const LOCATION_EVENT = "ig-no-reels-locationchange";
  const HOME_URL = "https://www.instagram.com/";
  const PROTECTED_ANCESTOR_SELECTOR = [
    '[role="dialog"]',
    '[aria-label*="Story" i]',
    '[aria-label*="Stories" i]',
    '[aria-label*="Direct" i]',
    '[aria-label*="Message" i]',
    '[data-testid*="story" i]'
  ].join(", ");

  const OPEN_IN_APP_TEXT_RE =
    /^(open\s+(in\s+)?(the\s+)?(instagram\s+)?app|use\s+the\s+app|get\s+the\s+instagram\s+app|switch\s+to\s+the\s+app)$/i;

  const SUGGESTED_REELS_RE = /^Suggested\s+Reels$/i;

  const storageNamespace =
    typeof browser !== "undefined" && browser.storage
      ? browser.storage
      : typeof chrome !== "undefined" && chrome.storage
        ? chrome.storage
        : null;

  const storageLocal = storageNamespace && storageNamespace.local ? storageNamespace.local : null;

  let settings = { ...DEFAULTS };
  let settingsLoaded = false;
  let lastHref = window.location.href;
  let scanTimer = null;
  let bodyObserver = null;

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

  function getRouteContext() {
    const pathname = window.location.pathname || "/";
    if (/^\/direct(?:\/|$)/i.test(pathname)) return "dm";
    if (/^\/stories(?:\/|$)/i.test(pathname)) return "stories";
    return "feed";
  }

  function isReelPath(pathname) {
    return /^\/reels?(?:\/|$)/i.test(pathname || "");
  }

  function applyRootAttributes() {
    const root = document.documentElement;
    if (!root) return;

    for (const [key, attr] of Object.entries(ROOT_ATTRS)) {
      if (settings[key]) {
        root.setAttribute(attr, "true");
      } else {
        root.removeAttribute(attr);
      }
    }
    root.setAttribute("data-ig-route", getRouteContext());
  }

  function checkRoute() {
    lastHref = window.location.href;
    applyRootAttributes();

    if (!settingsLoaded) return;
    if (settings.blockReelsRoutes && isReelPath(window.location.pathname)) {
      window.location.replace(HOME_URL);
    }
  }

  function isProtectedContext(el) {
    const route = getRouteContext();
    if (route === "dm" || route === "stories") return true;
    return Boolean(el.closest(PROTECTED_ANCESTOR_SELECTOR));
  }

  function hasSuggestedReelsHeading(container) {
    const headings = container.querySelectorAll('h1, h2, h3, h4, [role="heading"], span');
    for (const heading of headings) {
      const text = (heading.textContent || "").trim();
      if (SUGGESTED_REELS_RE.test(text)) {
        return true;
      }
    }
    return false;
  }

  function scanFeedForReels() {
    if (!settings.hideSuggestedReels) return;
    const route = getRouteContext();
    if (route === "dm" || route === "stories") return;

    const articles = document.querySelectorAll("article");
    for (const article of articles) {
      if (article.dataset.igStripped === "suggested-reel") continue;
      if (isProtectedContext(article)) continue;

      const hasReelLink = Boolean(
        article.querySelector('a[href*="/reel/"], a[href*="/reels/"]')
      );
      if (hasReelLink || hasSuggestedReelsHeading(article)) {
        article.setAttribute("data-ig-stripped", "suggested-reel");
      }
    }

    const main = document.querySelector("main");
    if (!main) return;
    const sections = main.querySelectorAll("section");
    for (const section of sections) {
      if (section.dataset.igStripped === "suggested-reel") continue;
      if (isProtectedContext(section)) continue;
      if (section.querySelector('article a[href*="/p/"]')) continue;
      if (hasSuggestedReelsHeading(section)) {
        section.setAttribute("data-ig-stripped", "suggested-reel");
      }
    }
  }

  function findBannerWrapper(triggerEl) {
    const explicitBanner = triggerEl.closest('[role="banner"], [role="dialog"]');
    if (
      explicitBanner &&
      explicitBanner !== document.body &&
      explicitBanner !== document.documentElement &&
      !explicitBanner.querySelector("main, nav, article")
    ) {
      return explicitBanner;
    }

    let current = triggerEl;
    let candidate = triggerEl;
    while (
      current &&
      current !== document.body &&
      current !== document.documentElement
    ) {
      const tag = current.tagName;
      if (tag === "MAIN" || tag === "NAV" || tag === "ARTICLE") {
        break;
      }
      if (!current.querySelector("main, nav, article")) {
        candidate = current;
      } else {
        break;
      }
      current = current.parentElement;
    }
    return candidate;
  }

  function scanOpenInAppBanners() {
    if (!settings.hideOpenInApp) return;

    const triggers = document.querySelectorAll('a, button, [role="button"]');
    for (const el of triggers) {
      if (el.closest("main, article")) continue;

      const href = el.getAttribute("href") || "";
      const text = (el.textContent || "").trim();
      const aria = (el.getAttribute("aria-label") || "").trim();

      const isAppLink =
        href.startsWith("instagram://") ||
        href.includes("apps.apple.com") ||
        href.includes("play.google.com");

      const isAppPromptText =
        OPEN_IN_APP_TEXT_RE.test(text) || OPEN_IN_APP_TEXT_RE.test(aria);

      if (!isAppLink && !isAppPromptText) continue;

      const wrapper = findBannerWrapper(el);
      if (wrapper && wrapper.dataset.igStripped !== "open-in-app") {
        wrapper.setAttribute("data-ig-stripped", "open-in-app");
      }
    }
  }

  function runDomScan() {
    scanTimer = null;
    if (!document.body) return;

    if (window.location.href !== lastHref) {
      checkRoute();
    }

    scanFeedForReels();
    scanOpenInAppBanners();
  }

  function scheduleScan() {
    if (scanTimer !== null) return;
    scanTimer = window.setTimeout(runDomScan, 50);
  }

  function attachBodyObserver() {
    if (!document.body || bodyObserver) return;

    bodyObserver = new MutationObserver(() => {
      if (window.location.href !== lastHref) {
        checkRoute();
      }
      scheduleScan();
    });

    bodyObserver.observe(document.body, {
      childList: true,
      subtree: true
    });

    runDomScan();
  }

  function waitForDocumentAndBody() {
    if (document.documentElement) {
      applyRootAttributes();
    } else {
      const rootObserver = new MutationObserver(() => {
        if (document.documentElement) {
          rootObserver.disconnect();
          applyRootAttributes();
        }
      });
      rootObserver.observe(document, { childList: true });
    }

    if (document.body) {
      attachBodyObserver();
    } else {
      const docObserver = new MutationObserver(() => {
        if (document.body) {
          docObserver.disconnect();
          attachBodyObserver();
        }
      });
      docObserver.observe(document.documentElement || document, {
        childList: true,
        subtree: true
      });
      document.addEventListener("DOMContentLoaded", attachBodyObserver, { once: true });
    }
  }

  async function init() {
    waitForDocumentAndBody();

    window.addEventListener(LOCATION_EVENT, checkRoute);
    window.addEventListener("popstate", checkRoute);
    window.addEventListener("hashchange", checkRoute);

    // Lightweight interval fallback in case an SPA navigation bypasses history hooks
    window.setInterval(() => {
      if (window.location.href !== lastHref) {
        checkRoute();
      }
    }, 400);

    if (storageNamespace && storageNamespace.onChanged) {
      storageNamespace.onChanged.addListener((changes, areaName) => {
        if (areaName && areaName !== "local") return;
        let changed = false;
        for (const key of Object.keys(DEFAULTS)) {
          if (key in changes && "newValue" in changes[key]) {
            settings[key] = Boolean(changes[key].newValue);
            changed = true;
          }
        }
        if (changed) {
          applyRootAttributes();
          checkRoute();
          scheduleScan();
        }
      });
    }

    const saved = await storageGet(DEFAULTS);
    for (const key of Object.keys(DEFAULTS)) {
      settings[key] = key in saved ? Boolean(saved[key]) : DEFAULTS[key];
    }
    settingsLoaded = true;
    applyRootAttributes();
    checkRoute();
    scheduleScan();
  }

  init();
})();
