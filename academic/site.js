(() => {
  'use strict';
  const $ = q => document.querySelector(q);
  const $$ = q => Array.from(document.querySelectorAll(q));
  const root = document.documentElement;
  const chinese = () => root.lang === 'zh-CN';
  const lang = $('#language-switch');
  const menu = $('#menu');
  const nav = $('#navigation');
  const items = $$('#navigation a');
  const sections = items.map(a => $(a.hash));
  const listing = $('.papers');
  const more = $('#more-papers');
  const filters = $$('[data-filter]');
  const dialog = $('dialog');
  const figure = $('#figure');
  const copy = $('#copy-cite');
  const cite = $('pre code');
  const label = $('#copy-cite span');

  function translate(toChinese) {
    root.lang = toChinese ? 'zh-CN' : 'en';
    menu.setAttribute('aria-label', toChinese ? '菜单' : 'Menu');
    nav.setAttribute('aria-label', toChinese ? '站内导航' : 'Sections');
    $('#dismiss').setAttribute('aria-label', toChinese ? '关闭' : 'Close');
    $('.filter').setAttribute('aria-label', toChinese ? '论文筛选' : 'Publications');
    $$('.thumb').forEach(a => {
      a.setAttribute('aria-label', (toChinese ? '放大论文插图 · ' : 'Enlarge figure · ') + a.closest('article').querySelector('h3').textContent);
    });
    updateNav();
  }
  function closeMenu() {
    nav.classList.remove('open');
    menu.setAttribute('aria-expanded', 'false');
  }
  function updateNav() {
    const threshold = $('.topbar').offsetHeight + 35;
    let i = 0;
    sections.forEach((s, n) => { if (s.getBoundingClientRect().top <= threshold) i = n; });
    if (Math.ceil(window.scrollY + window.innerHeight) >= root.scrollHeight - 2) {
      i = location.hash === '#honors' ? 2 : 3;
    }
    items.forEach((a,n) => {
      if(n === i) a.setAttribute('aria-current','location');
      else a.removeAttribute('aria-current');
    });
  }
  let initial = false;
  try { initial = localStorage.getItem('sh-lang') === 'zh-CN'; } catch {}
  translate(initial);
  lang.addEventListener('click', () => {
    translate(!chinese());
    try { localStorage.setItem('sh-lang', root.lang); } catch {}
    closeMenu();
  });
  menu.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menu.setAttribute('aria-expanded', String(open));
    if(open) items[0].focus({preventScroll:true});
  });
  document.addEventListener('click', e => { if(!menu.contains(e.target)) closeMenu(); });
  document.addEventListener('keydown', e => {
    if(e.key === 'Escape' && nav.classList.contains('open')) {
      closeMenu();
      menu.focus();
    }
  });
  document.addEventListener('focusin', e => {
    if(!nav.contains(e.target) && !menu.contains(e.target)) closeMenu();
  });
  window.addEventListener('resize', () => {closeMenu();updateNav();});
  window.addEventListener('scroll', updateNav, {passive:true});
  window.addEventListener('hashchange', updateNav);
  window.addEventListener('load', updateNav);

  // Preserve the curated sequence in Selected and use publication order in All.
  const curated = Array.from(listing.children);
  const chronological = [...curated].sort((a,b) => Number(a.dataset.order) - Number(b.dataset.order));
  function showPapers(view) {
    if (view !== listing.dataset.view) {
      listing.replaceChildren(...(view === 'all' ? chronological : curated));
    }
    listing.dataset.view = view;
    filters.forEach(b => b.setAttribute('aria-pressed',String(b.dataset.filter === view)));
    more.hidden = view === 'all';
    updateNav();
  }
  filters.forEach(b => b.addEventListener('click', () => showPapers(b.dataset.filter)));
  more.addEventListener('click', () => {
    showPapers('all');
    filters[1].focus({preventScroll:true});
    $('#publications').scrollIntoView();
  });

  listing.addEventListener('click', e => {
    const target = e.target.closest('.thumb, .bib');
    if (!target || !dialog.showModal || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const card = target.closest('article');
    const imageMode = target.matches('.thumb');
    dialog.classList.toggle('show-figure', imageMode);
    figure.hidden = !imageMode;
    $('pre').hidden = copy.hidden = imageMode;
    $('#dialog-title').textContent = imageMode ? card.querySelector('h3').textContent : 'BibTeX';
    if(imageMode) {
      figure.src = target.href;
      figure.alt = target.querySelector('img').alt;
    } else {
      cite.textContent = card.querySelector('template').content.textContent;
      label.textContent = chinese() ? '复制 BibTeX' : 'Copy BibTeX';
    }
    dialog.showModal();
    dialog.scrollTop = 0;
  });
  $('#dismiss').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => { if(e.target === dialog) dialog.close(); });
  copy.addEventListener('click', async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(cite.textContent);
      ok = true;
    } catch {
      const range = document.createRange();
      range.selectNodeContents(cite);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      try { ok = document.execCommand('copy'); } catch {}
      if(ok) selection.removeAllRanges();
    }
    label.textContent = ok ? (chinese() ? '已复制' : 'Copied') :
      (chinese() ? '已选中，请手动复制' : 'Selected. Copy manually.');
  });
})();
