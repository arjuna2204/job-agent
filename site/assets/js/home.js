/* Shared homepage interactions for all three draft directions.
   Every feature is optional: it only runs if its data-* hooks are on the page.
   Pages ship with real static content, so nothing breaks without JS. */
(function () {
  'use strict';
  var doc = document;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var $ = function (sel, root) { return (root || doc).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); };
  var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 200); };

  function fmtDate(iso) {
    var d = new Date(iso + 'T12:00:00Z');
    if (isNaN(d)) return null;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  }
  function setText(root, sel, value) {
    $$(sel, root).forEach(function (el) { el.textContent = value; });
  }

  /* 1. Live Pipeline Scout picks. Reads the public output the /gtm app serves.
        The HTML already holds a dated snapshot; this only replaces it with newer data. */
  function livePicks() {
    if (!$('[data-lp-rank], [data-lp-date], [data-lp-count]')) return;
    idle(function () {
      // One shared request for the whole page (the 3D section reads the same file).
      window.__psData = window.__psData || fetch('/gtm/data/app.json', { headers: { Accept: 'application/json' } })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
      window.__psData.then(function (data) {
          if (!data || !Array.isArray(data.companies)) return;
          var ranked = data.companies
            .filter(function (c) { return c && c.demo && typeof c.demo.rank === 'number' && typeof c.demo.score === 'number' && typeof c.name === 'string'; })
            .sort(function (a, b) { return a.demo.rank - b.demo.rank; });
          if (!ranked.length) return;
          var when = data.scored_on && fmtDate(data.scored_on);
          if (when) setText(doc, '[data-lp-date]', when);
          setText(doc, '[data-lp-count]', data.companies.length.toLocaleString('en-US'));
          setText(doc, '[data-lp-ranked]', ranked.length.toLocaleString('en-US'));
          $$('[data-lp-rank]').forEach(function (el) {
            var c = ranked[Number(el.getAttribute('data-lp-rank')) - 1];
            if (!c) return;
            setText(el, '[data-lp-name]', c.name);
            setText(el, '[data-lp-score]', String(c.demo.score));
            $$('[data-lp-bar]', el).forEach(function (b) { b.style.setProperty('--w', Math.max(0, Math.min(100, c.demo.score)) + '%'); });
            if (el.hasAttribute('aria-label')) el.setAttribute('aria-label', '#' + c.demo.rank + ' ' + c.name + ', score ' + c.demo.score + ' of 100');
          });
          $$('[data-lp-state]').forEach(function (el) { el.textContent = el.getAttribute('data-lp-state') || 'Live'; });
        })
        .catch(function () { /* keep the dated snapshot */ });
    });
  }

  /* 2. Earnings Intel "what changed" toggle, from real comparison output. */
  // Labels read from the quarter being viewed: the later one looks back, the earlier one looks ahead.
  var STAMP = {
    b: { 'new': 'New', expanded: 'More airtime', reduced: 'Less airtime', steady: 'Steady' },
    a: { dropped: 'Gone a year later', expanded: 'Grows a year later', reduced: 'Shrinks a year later', steady: 'Steady' }
  };
  function eiToggle() {
    var box = $('[data-ei]');
    if (!box) return;
    var list = $('[data-ei-list]', box), quote = $('[data-ei-quote]', box), who = $('[data-ei-who]', box), feat = $('[data-ei-feature]', box);
    var buttons = $$('[data-ei-q]', box);
    var data = null;
    function render(q) {
      buttons.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-ei-q') === q)); });
      if (!data) return;
      var later = q === 'b';
      var rows = data.topics.filter(function (t) { return later ? t.later : t.earlier; });
      // Changes first: what's new (or dropped) is the point.
      var order = later ? ['new', 'expanded', 'reduced', 'steady'] : ['dropped', 'reduced', 'expanded', 'steady'];
      rows.sort(function (a, b) { return order.indexOf(a.change) - order.indexOf(b.change); });
      list.textContent = '';
      rows.slice(0, 6).forEach(function (t) {
        var li = doc.createElement('li');
        li.className = 'ei-row';
        li.setAttribute('data-change', t.change);
        var label = doc.createElement('span'); label.className = 'ei-label'; label.textContent = t.label;
        var stamp = doc.createElement('span'); stamp.className = 'ei-stamp'; stamp.textContent = STAMP[q][t.change] || t.change;
        li.appendChild(label); li.appendChild(stamp); list.appendChild(li);
      });
      var hero = rows.filter(function (t) { return t.change === (later ? 'new' : 'dropped'); })[0] || rows[0];
      var side = later ? hero.later : hero.earlier;
      if (feat) feat.textContent = hero.label;
      if (quote) quote.textContent = '\u201C' + side.quote + '\u201D';
      if (who) who.textContent = side.speaker + ' \u00B7 ' + (side.section === 'qa' ? 'analyst Q&A' : 'prepared remarks') + ' \u00B7 ' + (later ? data.b : data.a) + ' call';
      box.setAttribute('data-ei-state', q);
    }
    buttons.forEach(function (b) { b.addEventListener('click', function () { render(b.getAttribute('data-ei-q')); }); });
    fetch('/assets/data/ei-apple.json').then(function (r) { return r.json(); }).then(function (d) {
      if (d && Array.isArray(d.topics)) { data = d; render(box.getAttribute('data-ei-state') || 'b'); }
    }).catch(function () {});
  }

  /* 3. Reveal on scroll: pipeline steps, score bars. Content is visible by default;
        the html.js class only arms the effect when IntersectionObserver exists. */
  function reveals() {
    var els = $$('[data-reveal]');
    if (!els.length) return;
    if (reduce.matches || !('IntersectionObserver' in window)) { els.forEach(function (e) { e.classList.add('is-on'); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-on'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -15% 0px', threshold: 0.2 });
    els.forEach(function (e) { io.observe(e); });
  }

  /* 4. Section tracker for nav rails (hot cues): marks the link for the section in view. */
  function tracker() {
    var links = $$('[data-cue-link]');
    if (!links.length) return;
    var pairs = links.map(function (l) { return [l, doc.getElementById(l.getAttribute('href').slice(1))]; })
      .filter(function (p) { return p[1]; });
    var queued = false;
    function update() {
      queued = false;
      var line = window.innerHeight * 0.4, current = null;
      // At the very bottom, the last section wins even if it never reaches the line.
      var atEnd = window.innerHeight + window.scrollY >= doc.documentElement.scrollHeight - 4;
      pairs.forEach(function (p) { if (p[1].getBoundingClientRect().top <= line) current = p[0]; });
      if (atEnd) current = pairs[pairs.length - 1][0];
      links.forEach(function (l) { if (l === current) l.setAttribute('aria-current', 'true'); else l.removeAttribute('aria-current'); });
    }
    function queue() { if (!queued) { queued = true; requestAnimationFrame(update); } }
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    update();
  }

  /* 5. Project previews: hover shows the screenshot (CSS); on touch, a button toggles it. */
  function previews() {
    $$('[data-preview-toggle]').forEach(function (btn) {
      var card = btn.closest('[data-preview]');
      btn.addEventListener('click', function () {
        var open = card.classList.toggle('is-open');
        btn.setAttribute('aria-expanded', String(open));
        btn.textContent = open ? btn.getAttribute('data-close-label') || 'Hide preview' : btn.getAttribute('data-open-label') || 'Show preview';
      });
    });
  }

  /* 6. Ticker: duplicates its track once so the loop is seamless; stopped under reduced motion. */
  function ticker() {
    $$('[data-ticker]').forEach(function (t) {
      var track = $('[data-ticker-track]', t);
      if (!track || track.getAttribute('data-cloned')) return;
      var clone = track.cloneNode(true);
      clone.setAttribute('aria-hidden', 'true');
      clone.removeAttribute('data-ticker-track');
      $$('[data-lp-rank]', clone).forEach(function (n) { n.removeAttribute('data-lp-rank'); });
      track.setAttribute('data-cloned', '1');
      t.appendChild(clone);
      // Keep the copy in step with live data once it arrives.
      new MutationObserver(function () {
        var fresh = track.cloneNode(true);
        clone.textContent = '';
        Array.prototype.slice.call(fresh.childNodes).forEach(function (n) { clone.appendChild(n); });
      }).observe(track, { subtree: true, characterData: true, childList: true });
    });
  }

  /* 7. Cmd/Ctrl+K quick nav. */
  function cmdk() {
    var dlg = $('#cmdk');
    if (!dlg || typeof dlg.showModal !== 'function') { $$('[data-cmdk-open]').forEach(function (b) { b.hidden = true; }); return; }
    var input = $('input', dlg), items = $$('[data-cmdk-item]', dlg), empty = $('[data-cmdk-empty]', dlg);
    function visible() { return items.filter(function (i) { return !i.hidden; }); }
    function filter() {
      var q = input.value.trim().toLowerCase();
      items.forEach(function (i) { i.hidden = q && i.textContent.toLowerCase().indexOf(q) === -1; });
      if (empty) empty.hidden = visible().length > 0;
    }
    function open() { input.value = ''; filter(); dlg.showModal(); input.focus(); }
    $$('[data-cmdk-open]').forEach(function (b) { b.addEventListener('click', open); });
    doc.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); dlg.open ? dlg.close() : open(); }
    });
    input.addEventListener('input', filter);
    dlg.addEventListener('keydown', function (e) {
      var v = visible(); if (!v.length) return;
      var i = v.indexOf(doc.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); v[(i + 1) % v.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); (i <= 0 ? input : v[i - 1]).focus(); }
      else if (e.key === 'Enter' && doc.activeElement === input) { e.preventDefault(); v[0].click(); }
    });
    items.forEach(function (i) { i.addEventListener('click', function () { dlg.close(); }); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
  }

  livePicks(); eiToggle(); reveals(); tracker(); previews(); ticker(); cmdk();
})();
