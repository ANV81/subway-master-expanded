// js/complex-trip-trace-guard.js
// Makes global route-builder functions tolerate @track waypoints in draw_map.
(function () {
  if (typeof window === 'undefined') return;

  function wrap(name) {
    var fn = window[name];
    if (typeof fn !== 'function') return;
    if (fn.__complex_guarded) return;
    var guarded = function () {
      var lineArg = null;
      for (var i = 0; i < arguments.length; i++) {
        var a = arguments[i];
        if (a && typeof a === 'object' && Array.isArray(a.draw_map)) { lineArg = a; break; }
      }
      if (!lineArg) return fn.apply(this, arguments);
      var raw = lineArg.draw_map;
      var clean = raw.filter(function (e) { return typeof e !== 'string' || !/^@track:/.test(e); });
      if (clean.length === raw.length) return fn.apply(this, arguments);
      lineArg.draw_map = clean;
      try { return fn.apply(this, arguments); }
      finally { lineArg.draw_map = raw; }
    };
    guarded.__complex_guarded = true;
    guarded.__complex_original = fn;
    window[name] = guarded;
  }

  function patchAll() {
    Object.keys(window).forEach(function (k) {
      if (/route|trace/i.test(k)) wrap(k);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', patchAll);
  else patchAll();
  setTimeout(patchAll, 300);
  setTimeout(patchAll, 1500);
  setTimeout(patchAll, 4000);
})();