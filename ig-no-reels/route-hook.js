(() => {
  if (window.__igNoReelsHistoryPatched) return;
  window.__igNoReelsHistoryPatched = true;

  const LOCATION_EVENT = "ig-no-reels-locationchange";

  function wrapHistoryMethod(methodName) {
    const original = history[methodName];
    if (typeof original !== "function") return;

    history[methodName] = function wrappedHistoryMethod() {
      const result = original.apply(this, arguments);
      window.dispatchEvent(new Event(LOCATION_EVENT));
      return result;
    };
  }

  wrapHistoryMethod("pushState");
  wrapHistoryMethod("replaceState");
})();
