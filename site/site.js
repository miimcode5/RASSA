/* The supplied site is a saved home page, not a complete Next.js project.
   Keep the main navigation on this copy by linking to its matching sections. */
(() => {
  const original = 'https://www.rabeckstudio.com';
  const home = new URL('.', document.baseURI);
  const legacyPages = /^\/(?:fa(?:\/|$)|portfolio(?:s)?(?:\/|$)|services(?:\/|$)|tools(?:\/|$)|about(?:-us|us)(?:\/|$)|our-services(?:\/|$))/;
  const sections = new Map([
    ['/portfolio', 'portfolio'],
    ['/portfolios', 'portfolio'],
    ['/services', 'services'],
    ['/our-services', 'services'],
    ['/tools', 'tools'],
    ['/aboutus', 'about'],
    ['/about-us', 'about'],
  ]);
  const portfolioCategories = new Map([
    ['طراحی رابط کاربری', 'uiux'],
    ['ادیت ویدیو', 'video-edit'],
    ['توسعه و پیاده سازی', 'developing'],
    ['طراحی سه بعدی', '3d-design'],
  ]);

  function destination(link) {
    const url = new URL(link.href, document.baseURI);
    const referenceLink = url.origin === original;
    const oldLocalLink = url.origin === location.origin &&
      (url.pathname === '/' || legacyPages.test(url.pathname));
    if (!referenceLink && !oldLocalLink) return null;

    const path = (url.pathname.replace(/\/+$/, '').replace(/^\/fa(?=\/|$)/, '') || '/');
    if (path === '/') {
      // Some old footer links reference anchors that were not in the saved
      // page. Preserve their original destination rather than a broken hash.
      if (url.hash && !parseSection(url.hash)) {
        return referenceLink ? url.href : original + url.pathname + url.search + url.hash;
      }
      const target = new URL(home.href);
      target.search = url.search;
      target.hash = url.hash;
      return target.href;
    }

    const section = sections.get(path);
    if (section) {
      const target = new URL(home.href);
      // The desktop portfolio submenu points to four different gallery tabs.
      const category = section === 'portfolio' && link.closest('.navbar')
        ? portfolioCategories.get(link.textContent.trim())
        : null;
      target.hash = category ? `portfolio-${category}` : section;
      return target.href;
    }

    // A few detailed pages were not included in the supplied browser save.
    return referenceLink ? url.href : original + url.pathname + url.search + url.hash;
  }

  function retarget(link) {
    const target = destination(link);
    if (target && link.href !== target) link.href = target;
  }

  function parseSection(hash) {
    const name = hash.slice(1);
    if (['services', 'portfolio', 'tools', 'about', 'register-form', 'we-are-here'].includes(name)) {
      return { id: name };
    }
    const category = /^portfolio-(uiux|developing|3d-design|video-edit)$/.exec(name);
    return category ? { id: 'portfolio', category: category[1] } : null;
  }

  function isHome(url) {
    return url.origin === home.origin &&
      (url.pathname === home.pathname || url.pathname === `${home.pathname}index.html`);
  }

  function scrollToSection(hash, smooth = true) {
    // The saved stylesheet sets html { scroll-behavior: smooth }, so 'auto'
    // would still animate; use 'instant' for reduced motion and restoration.
    const behavior = smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'smooth' : 'instant';
    if (!hash) {
      window.scrollTo({ top: 0, behavior });
      return null;
    }
    const section = parseSection(hash);
    const target = section && document.getElementById(section.id);
    if (!target) return null;

    if (section.category) {
      const tab = target.querySelector(`button[role="tab"][id$="-trigger-${section.category}"]`);
      // Radix Tabs selects on mousedown (and keyboard), not on click.
      if (tab && tab.getAttribute('data-state') !== 'active') {
        tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      }
    }
    const navbar = document.querySelector('.navbar');
    const offset = navbar ? Math.max(0, navbar.getBoundingClientRect().bottom) + 24 : 124;
    const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - offset);
    window.scrollTo({ top, behavior });
    return target;
  }

  // The saved DOM is replaced by React when it starts. Restore a deep link
  // again if its target is replaced, including a portfolio category selection.
  let pendingHash = parseSection(location.hash) ? location.hash : null;
  let lastTarget = null;
  function restoreHash() {
    if (!pendingHash || location.hash !== pendingHash) return;
    const section = parseSection(pendingHash);
    const target = section && document.getElementById(section.id);
    if (!target || target === lastTarget) return;
    lastTarget = target;
    const hash = pendingHash;
    requestAnimationFrame(() => {
      if (target.isConnected && location.hash === hash) scrollToSection(hash, false);
    });
  }

  document.querySelectorAll('a[href]').forEach(retarget);
  new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'attributes' && change.target instanceof HTMLAnchorElement) retarget(change.target);
      for (const node of change.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.matches('a[href]')) retarget(node);
        node.querySelectorAll('a[href]').forEach(retarget);
      }
    }
    restoreHash();
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['href'] });
  restoreHash();

  function closeMenu(link) {
    const toggle = document.querySelector('.navbar button[aria-expanded="true"]:not([role="combobox"])');
    if (toggle) toggle.click();
    if (link.closest('.navbar')) {
      link.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    }
    return Boolean(toggle);
  }

  // Next.js Link otherwise tries to fetch missing routes on static Pages.
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || !(event.target instanceof Element)) return;
    const link = event.target.closest('a[href]');
    if (!link || link.hasAttribute('download')) return;
    const target = destination(link);
    if (target && link.href !== target) link.href = target;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target === '_blank') return;

    const url = new URL(target || link.href, document.baseURI);
    if (isHome(url) && (!url.hash || parseSection(url.hash))) {
      event.preventDefault();
      event.stopPropagation();
      const menuWasOpen = closeMenu(link);
      if (url.href !== location.href) history.pushState(null, '', url.href);
      pendingHash = parseSection(url.hash) ? url.hash : null;
      lastTarget = pendingHash ? document.getElementById(parseSection(pendingHash).id) : null;
      window.dispatchEvent(new Event('rassa:navigate'));
      const scroll = () => scrollToSection(url.hash);
      if (menuWasOpen) requestAnimationFrame(scroll);
      else scroll();
      return;
    }

    if (target) {
      event.preventDefault();
      event.stopPropagation();
      location.assign(target);
    }
  }, true);

  function locationChanged() {
    pendingHash = parseSection(location.hash) ? location.hash : null;
    lastTarget = null;
    window.dispatchEvent(new Event('rassa:navigate'));
    if (pendingHash) restoreHash();
    else if (!location.hash) scrollToSection('', false);
  }
  window.addEventListener('popstate', locationChanged);
  window.addEventListener('hashchange', locationChanged);
})();
