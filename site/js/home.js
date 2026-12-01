// Home page behaviour: the three how-it-works steps, and the signed-in tweaks.
// Needs js/site.js (which reports the sign-in) and js/ui.js. It does nothing else, so the page still reads fine without it.
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // How it works: one step open at a time, the picture beside it changes.
  function showStep(n) {
    $$('[data-step]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.step) === n)));
    $$('[data-scene]').forEach((s) => { s.hidden = Number(s.dataset.scene) !== n; });
  }
  $$('[data-step]').forEach((b) => b.addEventListener('click', () => showStep(Number(b.dataset.step))));

  // Signed in: js/site.js has already changed the header button and announces the sign-in.
  // Here we change the two big buttons (hero and closing panel) from "Sign up free" to "Build a paper".
  function onSignedIn() {
    const hero = $('#heroPrimary');
    if (hero) { $('.lbl', hero).textContent = 'Build a paper'; hero.href = 'builder.html'; }
    const close = $('#closePrimary');
    if (close) { close.textContent = 'Build a paper'; close.href = 'builder.html'; }
  }
  document.addEventListener('tp:signedin', onSignedIn);
  if (document.documentElement.classList.contains('tp-in')) onSignedIn();
})();
