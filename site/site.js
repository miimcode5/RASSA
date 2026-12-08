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
    center: './assets/reference/media/Unknown-question-card.png',
  };
  const teamMembers = {
    alireza: { id: 'alireza', src: './assets/team/alireza-hajizade.webp', alt: 'علیرضا حاجی زاده' },
    mojtaba: { id: 'mojtaba', src: './assets/team/mojtaba-mydani.webp', alt: 'مجتبی میدانی' },
    seyed: { id: 'seyed', src: './assets/team/seyed-abolfazl-mirzazade.webp', alt: 'سید ابوالفضل میرزازاده' },
    mohhammad: { id: 'mohhammad', src: './assets/team/mohhammad-sahranavard.webp', alt: 'محمد صحرانورد' },
  };
  const teamMemberSlots = {
    desktop: [[6, teamMembers.alireza], [9, teamMembers.seyed], [11, teamMembers.mojtaba], [13, teamMembers.mohhammad]],
    mobile: [[4, teamMembers.alireza], [7, teamMembers.seyed], [11, teamMembers.mojtaba], [13, teamMembers.mohhammad]],
  };

  function ensureSeyedBio(card, image) {
    let panel = document.getElementById('rassa-seyed-bio');
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'rassa-team-bio';
      panel.dataset.rassaTeamBio = 'seyed';
      panel.id = 'rassa-seyed-bio';
      panel.setAttribute('role', 'tooltip');
      panel.setAttribute('dir', 'rtl');
      const avatar = document.createElement('img');
      avatar.className = 'rassa-team-bio-avatar';
      avatar.alt = '';
      const copy = document.createElement('div');
      copy.className = 'rassa-team-bio-copy';
      const name = document.createElement('strong');
      name.textContent = 'سید ابوالفضل میرزازاده';
      const role = document.createElement('span');
      role.textContent = 'توسعه دهنده بک اند';
      copy.append(name, role);
      panel.append(avatar, copy);
      document.body.append(panel);
    }
    const avatar = panel.querySelector('.rassa-team-bio-avatar');
    if (avatar && avatar.src !== image.src) avatar.src = image.src;
    card.tabIndex = 0;
    card.setAttribute('aria-label', 'سید ابوالفضل میرزازاده، توسعه دهنده بک اند');
    card.setAttribute('aria-describedby', 'rassa-seyed-bio');
    if (!card.dataset.rassaSeyedEvents) {
      const showAt = (x, y) => {
        if (card.getAttribute('aria-describedby') !== 'rassa-seyed-bio') return;
        const bounds = panel.getBoundingClientRect();
        const gap = 16;
        const left = x + bounds.width + gap > window.innerWidth ? x - bounds.width - gap : x + gap;
        const top = y + bounds.height + gap > window.innerHeight ? y - bounds.height - gap : y + gap;
        panel.style.left = `${Math.max(8, left)}px`;
        panel.style.top = `${Math.max(8, top)}px`;
        panel.classList.add('is-open');
      };
      card.addEventListener('pointerenter', event => {
        if (event.pointerType !== 'touch') showAt(event.clientX, event.clientY);
      });
      card.addEventListener('pointermove', event => {
        if (event.pointerType !== 'touch' && panel.classList.contains('is-open')) showAt(event.clientX, event.clientY);
      });
      card.addEventListener('pointerleave', () => {
        if (card.getAttribute('aria-describedby') === 'rassa-seyed-bio' && document.activeElement !== card) {
          panel.classList.remove('is-open');
        }
      });
      card.addEventListener('focus', () => {
        const bounds = card.getBoundingClientRect();
        showAt(bounds.right, bounds.top + bounds.height / 2);
      });
      card.addEventListener('blur', () => {
        if (card.getAttribute('aria-describedby') === 'rassa-seyed-bio' && !card.matches(':hover')) {
          panel.classList.remove('is-open');
        }
      });
      card.dataset.rassaSeyedEvents = 'true';
    }
  }

  function removeSeyedBio(card) {
    if (!card.dataset.rassaSeyedEvents) return;
    const panel = document.getElementById('rassa-seyed-bio');
    panel?.classList.remove('is-open');
    card.removeAttribute('tabindex');
    card.removeAttribute('aria-label');
    card.removeAttribute('aria-describedby');
  }

  function normalizeTeamPhotos() {
    const about = document.getElementById('about');
    if (!about) return;
    const photos = Array.from(about.querySelectorAll('img')).filter(image =>
      image.closest('.relative.p-1') && !image.classList.contains('rassa-team-bio-avatar'));
    const desktop = window.matchMedia('(min-width: 1024px)').matches;
    const members = new Map(desktop ? teamMemberSlots.desktop : teamMemberSlots.mobile);

    photos.forEach((image, index) => {
      const member = members.get(index);
      const source = member?.src || (desktop && index === 10
        ? teamPhotos.center
        : index % 2 === 0 ? teamPhotos.woman : teamPhotos.man);
      const alt = member?.alt || 'Sample portrait; not a RASSA team member';
      const role = member ? 'member' : 'placeholder';
      const card = image.closest('.relative.p-1');
      if (card.style.display) card.style.display = '';
      if (image.getAttribute('src') !== source) image.src = source;
      if (image.alt !== alt) image.alt = alt;
      if (image.dataset.rassaTeamRole !== role) image.dataset.rassaTeamRole = role;
      if (member?.id) {
        if (image.dataset.rassaMemberId !== member.id) image.dataset.rassaMemberId = member.id;
      } else {
        image.removeAttribute('data-rassa-member-id');
      }
      if (member?.id === 'seyed') ensureSeyedBio(card, image);
      else removeSeyedBio(card);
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
  function updateComingSoonPage() {
    const active = location.hash === '#portfolio' || location.hash.startsWith('#portfolio-');
    document.body.classList.toggle('rassa-coming-soon-page', active);
    if (active) requestAnimationFrame(() => scrollToSection('#portfolio', false));
  }
  updateComingSoonPage();
  window.addEventListener('rassa:navigate', updateComingSoonPage);
  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    history[method] = function (...args) {
      const result = original.apply(this, args);
      updateComingSoonPage();
      return result;
    };
  }
  window.addEventListener('popstate', updateComingSoonPage);
  window.addEventListener('hashchange', updateComingSoonPage);
  document.addEventListener('DOMContentLoaded', updateComingSoonPage);
  window.addEventListener('load', updateComingSoonPage);
  window.setTimeout(updateComingSoonPage, 0);
  window.addEventListener('popstate', locationChanged);
  window.addEventListener('hashchange', locationChanged);
})();
