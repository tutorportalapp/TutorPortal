// Home page behaviour: the "Show TutorPortal for" tiles, the three how-it-works steps, and the signed-in tweaks.
// Needs js/site.js (which reports the sign-in) and js/ui.js. It does nothing else, so the page still reads fine without it.
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  let aud = 0;
  let signedIn = false;

  // Hero copy for each audience. The first is what the page ships with (and what search engines read).
  const AUD = [
    {
      title: 'Mathematics Advanced practice papers, built in seconds',
      sub: 'Choose the topics and difficulty, and TutorPortal builds a paper from real past trial questions. Print a student copy, or add answers for a tutor copy.',
      primary: { label: 'Sign up free', href: 'login.html?signup=1' },
      secondary: { label: 'See how it works', href: '#how' },
    },
    {
      title: 'Practise Mathematics Advanced with real trial questions.',
      sub: 'Pick a topic, build a paper from past school trial questions, and print it for practice. Every question keeps its original wording.',
      primary: { label: 'Sign up free', href: 'login.html?signup=1' },
      secondary: { label: 'See how it works', href: '#how' },
    },
    {
      title: 'One place for your whole team to build practice papers.',
      sub: 'Team accounts, shared papers and one bill are being planned for tutoring businesses. Tell us what your team needs.',
      primary: { label: 'Talk to us', href: '#contact' },
      secondary: { label: 'See pricing', href: '#pricing' },
    },
  ];

  const h1 = $('#hero-title');
  const sub = $('#heroSub');
  const heroPrimary = $('#heroPrimary');
  const heroSecondary = $('#heroSecondary');

  function paintHero() {
    const c = AUD[aud];
    h1.textContent = c.title;
    sub.textContent = c.sub;
    let p = c.primary;
    // Signed-in people go straight to the Builder instead of being asked to sign up.
    if (signedIn && aud !== 2) p = { label: 'Build a paper', href: 'builder.html' };
    $('.lbl', heroPrimary).textContent = p.label;
    heroPrimary.href = p.href;
    heroSecondary.textContent = c.secondary.label;
    heroSecondary.href = c.secondary.href;
    $$('[data-aud]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.aud) === aud)));
  }
  $$('[data-aud]').forEach((b) => b.addEventListener('click', () => { aud = Number(b.dataset.aud); paintHero(); }));

  // How it works: one step open at a time, the picture beside it changes.
  function showStep(n) {
    $$('[data-step]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.step) === n)));
    $$('[data-scene]').forEach((s) => { s.hidden = Number(s.dataset.scene) !== n; });
  }
  $$('[data-step]').forEach((b) => b.addEventListener('click', () => showStep(Number(b.dataset.step))));

  // Signed in: js/site.js has already changed the header button and announces the sign-in.
  // Here we only change the hero and the closing panel.
  function onSignedIn() {
    signedIn = true;
    const close = $('#closePrimary');
    if (close) { close.textContent = 'Build a paper'; close.href = 'builder.html'; }
    paintHero();
  }
  document.addEventListener('tp:signedin', onSignedIn);
  if (document.documentElement.classList.contains('tp-in')) onSignedIn();
})();
