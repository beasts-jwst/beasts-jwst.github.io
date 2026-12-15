/* Marks the menu item of the section being read. The menu works as plain links without this. */
(function () {
  const links = Array.from(document.querySelectorAll('.site-nav a'));
  const header = document.querySelector('.site-header');
  const items = links.map((a) => [a, document.getElementById(a.hash.slice(1))]).filter(([, el]) => el);
  let queued = false;

  function update() {
    queued = false;
    const line = header.offsetHeight + 80;   // px below the top of the window
    const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.body.scrollHeight - 2;
    let current = items[0][0];
    for (const [a, el] of items) if (atEnd || el.getBoundingClientRect().top <= line) current = a;
    for (const a of links) {
      if (a === current) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    }
  }
  function queue() {
    if (!queued) { queued = true; requestAnimationFrame(update); }
  }
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  update();
})();
