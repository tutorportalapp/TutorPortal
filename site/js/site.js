// Shared header behaviour for every page with the new look.
// If the visitor is signed in, the header button changes from "Sign up free" to "Build a paper" and the phone menu drops its "Log in" row.
// Then it announces the sign-in (event "tp:signedin") so a page can change its own buttons too.
// Needs js/auth.js (window.TP). If that is missing, nothing happens and the page still works.
(() => {
  document.addEventListener('DOMContentLoaded', () => {
    if (!(window.TP && TP.session)) return;
    TP.session().then((s) => {
      if (!s) return;
      document.documentElement.classList.add('tp-in');
      const cta = document.getElementById('navCta');
      if (cta) { cta.textContent = 'Build a paper'; cta.href = 'builder.html'; }
      const ml = document.getElementById('menuLogin');
      if (ml) ml.hidden = true;
      document.dispatchEvent(new CustomEvent('tp:signedin'));
    }).catch(() => {});
  });
})();
