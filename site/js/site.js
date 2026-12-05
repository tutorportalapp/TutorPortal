// Shared header behaviour for every page with the new look.
// If the visitor is signed in, the header button changes from "Sign up free" to "Build a paper", the phone menu drops its "Log in" row,
// and a "Students" link is added to the menu.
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
      // Signed-in visitors also get the Students page in the menu.
      const nav = document.getElementById('siteNav');
      const builder = nav && nav.querySelector('a[href="builder.html"]');
      if (builder && !nav.querySelector('a[href="students.html"]')) {
        const a = document.createElement('a');
        a.href = 'students.html';
        a.textContent = 'Students';
        if (/students(\.html)?$/.test(location.pathname)) a.setAttribute('aria-current', 'page');
        builder.after(a);
      }
      document.dispatchEvent(new CustomEvent('tp:signedin'));
    }).catch(() => {});
  });
})();
