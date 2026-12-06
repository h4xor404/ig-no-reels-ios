const fs = require("fs");
const os = require("os");
const path = require("path");
const { test, expect, chromium, devices } = require("@playwright/test");

const EXTENSION_PATH = path.resolve(__dirname, "..", "ig-no-reels");
const FIXTURE_PATH = path.resolve(__dirname, "fixtures", "mock-instagram.html");

const iphone15 = devices["iPhone 15"];
const iphone15ContextOptions = {
  viewport: iphone15.viewport,
  userAgent: iphone15.userAgent,
  deviceScaleFactor: iphone15.deviceScaleFactor,
  isMobile: iphone15.isMobile,
  hasTouch: iphone15.hasTouch
};

async function getExtensionId(context, userDataDir) {
  const extPage = await context.newPage();
  await extPage.goto("chrome://extensions/", { waitUntil: "domcontentloaded" });

  let extensionId = await extPage.evaluate(() => {
    const manager = document.querySelector("extensions-manager");
    const list = manager && manager.shadowRoot && manager.shadowRoot.querySelector("extensions-item-list");
    const items = list && list.shadowRoot ? Array.from(list.shadowRoot.querySelectorAll("extensions-item")) : [];
    for (const item of items) {
      const nameEl = item.shadowRoot && item.shadowRoot.querySelector("#name");
      if (nameEl && nameEl.textContent && nameEl.textContent.includes("IG No Reels")) {
        return item.getAttribute("id");
      }
    }
    return items[0] ? items[0].getAttribute("id") : null;
  });

  await extPage.close();

  if (!extensionId) {
    const prefsPath = path.join(userDataDir, "Default", "Preferences");
    if (fs.existsSync(prefsPath)) {
      const prefs = JSON.parse(fs.readFileSync(prefsPath, "utf8"));
      const settings = (prefs.extensions && prefs.extensions.settings) || {};
      for (const [id, info] of Object.entries(settings)) {
        if (info.path && path.resolve(info.path) === EXTENSION_PATH) {
          extensionId = id;
          break;
        }
      }
    }
  }

  if (!extensionId) {
    throw new Error("Could not determine unpacked extension ID from chrome://extensions/ or Preferences.");
  }
  return extensionId;
}

test.describe("IG No Reels Extension", () => {
  let context;
  let userDataDir;
  let extensionId;
  let fixtureHtml;
  const pageErrors = [];

  test.beforeAll(async () => {
    fixtureHtml = fs.readFileSync(FIXTURE_PATH, "utf8");
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ig-no-reels-test-"));

    context = await chromium.launchPersistentContext(userDataDir, {
      channel: "chromium",
      headless: true,
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`
      ],
      ...iphone15ContextOptions
    });

    await context.route("https://www.instagram.com/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: fixtureHtml
      });
    });

    extensionId = await getExtensionId(context, userDataDir);
  });

  test.afterAll(async () => {
    if (context) {
      await context.close();
    }
    if (userDataDir && fs.existsSync(userDataDir)) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test("hides Reels/banners by default, preserves Stories, toggles live, and guards SPA routes", async () => {
    const igPage = await context.newPage();
    igPage.on("pageerror", (err) => pageErrors.push(err.message));

    await igPage.goto("https://www.instagram.com/", { waitUntil: "domcontentloaded" });

    // 1. Default ON state checks
    await expect(igPage.getByTestId("reels-tab")).toBeHidden();
    await expect(igPage.getByTestId("reel-feed-article")).toBeHidden();
    await expect(igPage.getByTestId("suggested-reels-article")).toBeHidden();
    await expect(igPage.getByTestId("open-in-app-banner")).toBeHidden();

    // Normal post and Story container with /reel/ link must remain visible
    await expect(igPage.getByTestId("normal-post")).toBeVisible();
    await expect(igPage.getByTestId("story-reel-card")).toBeVisible();

    // Dynamic feed MutationObserver check
    await igPage.evaluate(() => {
      const main = document.querySelector("main");
      const article = document.createElement("article");
      article.setAttribute("data-testid", "dynamic-reel-article");
      article.innerHTML = '<a href="/reel/DYN999/">Dynamic Reel</a>';
      main.appendChild(article);
    });
    await expect(igPage.getByTestId("dynamic-reel-article")).toBeHidden();

    // 2. Open extension popup and verify defaults + live toggling without reload
    const popupPage = await context.newPage();
    popupPage.on("pageerror", (err) => pageErrors.push(err.message));
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`, {
      waitUntil: "domcontentloaded"
    });

    const hideReelsTab = popupPage.locator("#hideReelsTab");
    const blockReelsRoutes = popupPage.locator("#blockReelsRoutes");
    const hideSuggestedReels = popupPage.locator("#hideSuggestedReels");
    const hideOpenInApp = popupPage.locator("#hideOpenInApp");

    await expect(hideReelsTab).toBeChecked();
    await expect(blockReelsRoutes).toBeChecked();
    await expect(hideSuggestedReels).toBeChecked();
    await expect(hideOpenInApp).toBeChecked();

    // Uncheck visual hiding toggles
    await hideReelsTab.uncheck();
    await hideSuggestedReels.uncheck();
    await hideOpenInApp.uncheck();

    // Elements on IG tab unhide live without page reload
    await expect(igPage.getByTestId("reels-tab")).toBeVisible();
    await expect(igPage.getByTestId("reel-feed-article")).toBeVisible();
    await expect(igPage.getByTestId("suggested-reels-article")).toBeVisible();
    await expect(igPage.getByTestId("dynamic-reel-article")).toBeVisible();
    await expect(igPage.getByTestId("open-in-app-banner")).toBeVisible();

    // Re-check visual hiding toggles -> hidden again without reload
    await hideReelsTab.check();
    await hideSuggestedReels.check();
    await hideOpenInApp.check();

    await expect(igPage.getByTestId("reels-tab")).toBeHidden();
    await expect(igPage.getByTestId("reel-feed-article")).toBeHidden();
    await expect(igPage.getByTestId("suggested-reels-article")).toBeHidden();
    await expect(igPage.getByTestId("dynamic-reel-article")).toBeHidden();
    await expect(igPage.getByTestId("open-in-app-banner")).toBeHidden();

    // 3. SPA Route Guard via history.pushState
    await igPage.evaluate(() => {
      window.history.pushState({}, "", "/reels/");
    });
    await expect(igPage).toHaveURL("https://www.instagram.com/");

    await igPage.evaluate(() => {
      window.history.pushState({}, "", "/reel/ABC999/");
    });
    await expect(igPage).toHaveURL("https://www.instagram.com/");

    // Disable route blocking -> pushState to /reels/ should NOT redirect
    await blockReelsRoutes.uncheck();
    // Wait briefly for storage.onChanged propagation to content script
    await igPage.waitForTimeout(150);

    await igPage.evaluate(() => {
      window.history.pushState({}, "", "/reels/");
    });
    await expect(igPage).toHaveURL("https://www.instagram.com/reels/");
    // Wait past interval fallback (400ms) to ensure no delayed redirect occurs
    await igPage.waitForTimeout(550);
    await expect(igPage).toHaveURL("https://www.instagram.com/reels/");

    expect(pageErrors).toEqual([]);
  });
});
