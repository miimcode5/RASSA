/* Navigation and legacy-content safeguards for the static RASSA homepage. */
(() => {
  const home = new URL('.', document.baseURI);
  const paths = new Map([
    ['/fa', ''], ['/fa/', ''],
    ['/portfolio', 'portfolio'], ['/portfolios', 'portfolio'],
    ['/fa/portfolio', 'portfolio'], ['/fa/portfolios', 'portfolio'],
    ['/services', 'services'], ['/our-services', 'services'],
    ['/fa/services', 'services'], ['/fa/our-services', 'services'],
    ['/tools', 'tools'], ['/fa/tools', 'tools'],
    ['/aboutus', 'about'], ['/about-us', 'about'],
    ['/fa/aboutus', 'about'], ['/fa/about-us', 'about'],
  ]);
  const portfolioCategories = new Map([
    ['طراحی رابط کاربری', 'uiux'],
    ['ادیت ویدیو', 'video-edit'],
    ['توسعه و پیاده سازی', 'developing'],
    ['طراحی سه بعدی', '3d-design'],
  ]);

  function destination(link) {
    const url = new URL(link.href, document.baseURI);
    if (url.origin !== home.origin) return null;

    let path = url.pathname.replace(/\/+$/, '') || '/';
    if (path === home.pathname.replace(/\/+$/, '') || path === `${home.pathname}index.html`) {
      const target = new URL(home.href);
      target.search = url.search;
      target.hash = url.hash;
      return target.href;
    }
    if (path.startsWith(home.pathname)) path = `/${path.slice(home.pathname.length)}`;
    const section = paths.get(path);
    if (section === undefined) return null;
    if (!section) return home.href;

    const target = new URL(home.href);
    const category = section === 'portfolio' && link.closest('.navbar')
      ? portfolioCategories.get(link.textContent.trim())
      : null;
    target.hash = category ? `portfolio-${category}` : section;
    return target.href;
  }

  function retarget(link) {
    const target = destination(link);
    if (target && link.href !== target) link.href = target;
  }

  function normalizeBrandImages(root = document) {
    const images = [];
    const isBrandImage = image => image.matches('[alt="RASSA logo"], [alt="logo"]');
    if (root instanceof HTMLImageElement && isBrandImage(root)) images.push(root);
    if (root.querySelectorAll) {
      images.push(...Array.from(root.querySelectorAll('img[alt="RASSA logo"], img[alt="logo"]')).filter(isBrandImage));
    }
    for (const image of images) {
      if (image.alt !== 'RASSA logo') image.alt = 'RASSA logo';
      const logoSource = new URL('./assets/rassa-logo.png', document.baseURI).href;
      if (image.src !== logoSource) image.src = logoSource;
      const logoClass = image.closest('.navbar') ? 'rassa-header-logo' : 'rassa-footer-logo';
      if (image.className !== logoClass) image.className = logoClass;
    }
  }

  normalizeBrandImages();

  const teamPhotos = {
    woman: './assets/reference/media/Unknow-Woman.06_hduzqupb8g.webp',
    man: './assets/reference/media/Unknown-man2.1c2rc1bcu5v-j.webp',
  };
  const teamPhotoSlots = {
    desktop: [[0, teamPhotos.woman], [6, teamPhotos.man], [11, teamPhotos.woman], [17, teamPhotos.man]],
    mobile: [[4, teamPhotos.woman], [7, teamPhotos.man], [12, teamPhotos.woman], [14, teamPhotos.man]],
  };

  function normalizeTeamPhotos() {
    const about = document.getElementById('about');
    if (!about) return;
    const photos = Array.from(about.querySelectorAll('img')).filter(image => image.closest('.relative.p-1'));
    const desktop = window.matchMedia('(min-width: 1024px)').matches;
    const slotName = desktop ? 'desktop' : 'mobile';
    const slots = desktop ? teamPhotoSlots.desktop : teamPhotoSlots.mobile;
    const active = new Map(slots);

    photos.forEach((image, index) => {
      const card = image.closest('.relative.p-1');
      const source = active.get(index);
      const display = source ? '' : 'none';
      if (card.style.display !== display) card.style.display = display;
      if (source) {
        if (image.getAttribute('src') !== source) image.src = source;
        if (image.alt !== 'تصویر نمونه برای عضو تیم رسا') image.alt = 'تصویر نمونه برای عضو تیم رسا';
        if (image.dataset.rassaTeamSlot !== slotName) image.dataset.rassaTeamSlot = slotName;
      } else {
        image.removeAttribute('data-rassa-team-slot');
      }
    });
  }

  normalizeTeamPhotos();
  const teamPhotoBreakpoint = window.matchMedia('(min-width: 1024px)');
  if (teamPhotoBreakpoint.addEventListener) {
    teamPhotoBreakpoint.addEventListener('change', normalizeTeamPhotos);
  } else {
    teamPhotoBreakpoint.addListener(normalizeTeamPhotos);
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
      if (change.type === 'attributes') {
        if (change.target instanceof HTMLAnchorElement) retarget(change.target);
        if (change.target instanceof HTMLImageElement) normalizeBrandImages(change.target);
      }
      for (const node of change.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.matches('a[href]')) retarget(node);
        node.querySelectorAll('a[href]').forEach(retarget);
        normalizeBrandImages(node);
      }
    }
    normalizeTeamPhotos();
    restoreHash();
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['href', 'src', 'alt', 'class'] });
  restoreHash();

  function closeMenu(link) {
    const toggle = document.querySelector('.navbar button[aria-expanded="true"]:not([role="combobox"])');
    if (toggle) toggle.click();
    if (link.closest('.navbar')) {
      link.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    }
    return Boolean(toggle);
  }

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
