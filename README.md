# ig-no-reels-ios

Strip Reels and distractions from Instagram mobile web on iOS Safari.

## What It Does

- **Hides the Reels Tab** from the navigation bar.
- **Blocks `/reels/` and `/reel/*` Routes** by redirecting back to the Instagram home feed (`https://www.instagram.com/`), including SPA navigation.
- **Hides Suggested Reels in Feed** (feed `<article>` items and "Suggested Reels" carousels).
- **Hides "Open in App" Banners** on mobile web.
- **Preserves Stories & DMs** so Reels shared inside Stories or Direct Messages continue to work normally.

## 1-Click Install on iOS Safari (Recommended)

1. Install the free, open-source **Userscripts** app from the iOS App Store and enable it in **Settings → Safari → Extensions**.
2. Open the raw userscript link in iOS Safari:

   `https://raw.githubusercontent.com/<YOUR_USERNAME>/ig-no-reels-ios/main/ig-no-reels.user.js`

3. Tap the **`aA`** (or puzzle) icon in Safari's address bar → **Userscripts** → **Install**.
4. Visit `instagram.com` in Safari.

## Optional: Native Safari Web Extension (Xcode)

The `ig-no-reels/` folder contains the full Manifest V3 extension (with a popup settings UI) if you prefer to package it as a native iOS/macOS Safari Web Extension using Xcode:

```bash
xcrun safari-web-extension-packager ig-no-reels/
```
