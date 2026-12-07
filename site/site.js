/* Only the home page was included in the browser save. Keep home local and
   send links to the missing pages to the original site. */
(() => {
  const original = 'https://www.rabeckstudio.com';
  const home = new URL('.', document.baseURI);
  const originalPages = /^\/(?:fa(?:\/|$)|portfolio(?:s)?(?:\/|$)|services(?:\/|$)|tools(?:\/|$)|about(?:-us|us)(?:\/|$)|our-services(?:\/|$))/;

  function destination(link) {
    const url = new URL(link.href, document.baseURI);
    if (url.origin === original) {
      return /^\/(?:fa\/?)?$/.test(url.pathname) && !url.hash ? home.href : url.href;
    }
    if (url.origin === location.origin && originalPages.test(url.pathname)) {
      return /^\/fa\/?$/.test(url.pathname) && !url.hash
        ? home.href
        : original + url.pathname + url.search + url.hash;
    }
    return null;
  }

  // Correct the actual href as well, so copying or opening a link in a new tab
  // also works. React may insert new links after it hydrates the saved page.
  function retarget(link) {
    const target = destination(link);
    if (target && link.href !== target) link.href = target;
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
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['href'] });

  // The original Next.js Link component would otherwise intercept clicks and
  // attempt client-side navigation to routes that aren't present on Pages.
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || !(event.target instanceof Element)) return;
    const link = event.target.closest('a[href]');
    if (!link || link.hasAttribute('download')) return;
    const target = destination(link);
    if (!target) return;

    event.preventDefault();
    event.stopPropagation();
    if (link.target === '_blank' || event.metaKey || event.ctrlKey || event.shiftKey) {
      window.open(target, '_blank', 'noopener');
    } else {
      location.assign(target);
    }
  }, true);
})();
