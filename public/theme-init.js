(function () {
  var key = 'road-tile-editor-theme-v1';
  var pref = 'light';
  try {
    var stored = window.localStorage.getItem(key);
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      pref = stored;
    }
  } catch (e) {
    // Ignore unavailable storage
  }
  var resolved = pref;
  if (pref === 'system') {
    try {
      resolved = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch (e) {
      resolved = 'light';
    }
  }
  var root = document.documentElement;
  root.setAttribute('data-theme', resolved);
  root.style.colorScheme = resolved;
})();
