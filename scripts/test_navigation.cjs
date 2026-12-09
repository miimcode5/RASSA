/* Browser smoke tests for the saved page, served under a Pages-style subpath. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright-core');
const chromiumBinary = require('@sparticuz/chromium').default;

const site = path.resolve(__dirname, '../site');
const prefix = '/RASSA/';
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.glb': 'model/gltf-binary',
};
const sections = [
  ['خدمات ما', 'services'],
  ['ابزارها', 'tools'],
  ['درباره ما', 'about'],
  ['نمونه کارها', 'portfolio'],
];
const categories = [
  ['طراحی رابط کاربری', 'uiux'],
  ['ادیت ویدیو', 'video-edit'],
  ['توسعه و پیاده سازی', 'developing'],
  ['طراحی سه بعدی', '3d-design'],
];

const mockCooperationSubmissions = [];

function createServer() {
  return http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname === `${prefix}__test/cooperation` && req.method === 'POST') {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        try {
          mockCooperationSubmissions.push(JSON.parse(body));
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true, requestId: 'test-request', notificationSent: true }));
        } catch {
          res.writeHead(400).end();
        }
      });
      return;
    }
    if (!pathname.startsWith(prefix)) {
      res.writeHead(404).end();
      return;
    }
    const name = pathname.slice(prefix.length) || 'index.html';
    const file = path.resolve(site, name);
    if (!file.startsWith(site + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    fs.stat(file, (error, info) => {
      if (error || !info.isFile()) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
  });
}

async function setup(browser, base, options = {}) {
  const context = await browser.newContext({
    viewport: options.mobile ? { width: 390, height: 844 } : { width: 1265, height: 635 },
    isMobile: Boolean(options.mobile),
    hasTouch: Boolean(options.mobile),
    reducedMotion: options.motion || 'reduce',
    javaScriptEnabled: !options.noJavaScript,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors = [];
  const remote = [];
  const bad = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !/WebGL|\[Robot\] renderer unavailable/.test(message.text())) {
      errors.push(message.text());
    }
  });
  page.on('response', response => {
    if (response.status() >= 400) bad.push(`${response.status()} ${response.url()}`);
  });
  // Test navigation independently from slow or unavailable GPU hardware.
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return ['webgl', 'webgl2', 'experimental-webgl'].includes(type)
        ? null : original.call(this, type, ...args);
    };
  });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(base)) return route.continue();
    remote.push(url);
    return route.abort();
  });
  await page.goto(base + (options.hash || ''), { waitUntil: 'load' });
  if (!options.noJavaScript) await page.waitForSelector('[data-robot-fallback]', { timeout: 30_000 });
  return { context, page, errors, remote, bad };
}

async function sectionIsVisible(page, id, hash) {
  await page.waitForFunction(({ id, hash }) => {
    const target = document.getElementById(id);
    const navbar = document.querySelector('.navbar');
    if (!target || !navbar || location.hash !== hash) return false;
    const expectedTop = navbar.getBoundingClientRect().bottom + 24;
    return Math.abs(target.getBoundingClientRect().top - expectedTop) < 55;
  }, { id, hash }, { timeout: 20_000 });
  assert.equal(new URL(page.url()).pathname, prefix);
}

async function categoryIsSelected(page, category) {
  await page.waitForFunction(value => {
    const tab = document.querySelector(`#portfolio [role="tab"][id$="-trigger-${value}"]`);
    return tab && tab.getAttribute('data-state') === 'active';
  }, category, { timeout: 15_000 });
}

async function currentDesktopLink(page, label) {
  await page.waitForFunction(label => {
    const current = document.querySelectorAll('.navbar a[aria-current="location"]');
    return current.length === 1 && current[0].textContent.trim() === label;
  }, label, { timeout: 15_000 });
}

async function assertTeamRoster(page, noJavaScript = false) {
  await page.waitForFunction(noJavaScript => {
    const photos = [...document.querySelectorAll('#about img:not(.rassa-team-bio-avatar)')].filter(image => {
      const card = image.closest('.relative.p-1');
      const bounds = card?.getBoundingClientRect();
      return card && getComputedStyle(card).display !== 'none' && bounds.width > 0 && bounds.height > 0;
    });
    const members = photos.filter(image => image.dataset.rassaTeamRole === 'member');
    const placeholders = photos.filter(image => image.dataset.rassaTeamRole === 'placeholder');
    const memberNames = new Set(members.map(image => image.alt));
    const placeholderFiles = new Set(placeholders.map(image => new URL(image.src).pathname.split('/').pop()));
    const images = [...document.querySelectorAll('#about img:not(.rassa-team-bio-avatar)')];
    const mojtaba = images.find(image => image.dataset.rassaMemberId === 'mojtaba');
    const seyed = images.find(image => image.dataset.rassaMemberId === 'seyed');
    const alireza = images.find(image => image.dataset.rassaMemberId === 'alireza');
    const mohammad = images.find(image => image.dataset.rassaMemberId === 'mohhammad');
    const expectedCount = innerWidth >= 1024 ? 13 : 9;
    const seyedIndex = innerWidth >= 1024 ? 9 : 7;
    const alirezaIndex = innerWidth >= 1024 ? 6 : 4;
    const mohammadIndex = 13;
    const expectedPlaceholderFiles = !noJavaScript && innerWidth >= 1024 ? 3 : 2;
    const centerCard = images[10];
    return photos.length === expectedCount && members.length === 4 && memberNames.size === 4 &&
      placeholders.length === expectedCount - 4 && placeholderFiles.size === expectedPlaceholderFiles &&
      images.indexOf(mojtaba) === 11 && new URL(mojtaba.src).pathname.endsWith('/mojtaba-mydani.webp') &&
      (noJavaScript || images.indexOf(seyed) === seyedIndex) &&
      new URL(seyed.src).pathname.endsWith('/seyed-abolfazl-mirzazade.webp') &&
      seyed.alt === 'سید ابوالفضل میرزازاده' &&
      (noJavaScript || images.indexOf(alireza) === alirezaIndex) &&
      new URL(alireza.src).pathname.endsWith('/alireza-hajizade.webp') &&
      alireza.alt === 'علیرضا حاجی زاده' &&
      (noJavaScript || images.indexOf(mohammad) === mohammadIndex) &&
      new URL(mohammad.src).pathname.endsWith('/mohhammad-sahranavard.webp') &&
      mohammad.alt === 'محمد صحرانورد' &&
      (noJavaScript || innerWidth < 1024 || (centerCard.dataset.rassaTeamRole === 'placeholder' &&
        new URL(centerCard.src).pathname.endsWith('/Unknown-question-card.png'))) &&
      placeholderFiles.has('Unknow-Woman.06_hduzqupb8g.webp') &&
      placeholderFiles.has('Unknown-man2.1c2rc1bcu5v-j.webp');
  }, noJavaScript, { timeout: 10_000 });
}

async function assertNoOtherTeamCapsules(page) {
  const placeholders = page.locator('#about img[data-rassa-team-role="placeholder"]:visible');
  const count = await placeholders.count();
  for (let index = 0; index < count; index += 1) {
    const portrait = placeholders.nth(index);
    await portrait.evaluate(image => image.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await portrait.hover();
    await page.waitForTimeout(180);
    assert.equal(await page.locator('body [class*="z-[100]"]').count(), 0,
      `non-member card ${index} should not open a hover capsule`);
  }
  await page.mouse.move(5, 5);
}

async function assertMojtabaHoverCard(page) {
  const portrait = page.locator('#about img[data-rassa-member-id="mojtaba"]');
  const card = portrait.locator('xpath=ancestor::div[contains(@class,"relative")][1]');
  await portrait.evaluate(image => image.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.waitForTimeout(900);
  const tooltip = page.locator('#rassa-mojtaba-hover-tooltip');
  await portrait.hover();
  await page.waitForFunction(() => {
    const portrait = document.querySelector('#about img[data-rassa-member-id="mojtaba"]');
    const tooltip = document.querySelector('#rassa-mojtaba-hover-tooltip');
    const avatar = tooltip?.querySelector('img');
    return tooltip && getComputedStyle(tooltip).opacity > 0.9 && avatar &&
      new URL(avatar.currentSrc).pathname.endsWith('/mojtaba-mydani.webp') &&
      tooltip.textContent.includes('مجتبی میدانی') && tooltip.textContent.includes('توسعه‌دهنده فرانت‌اند، مدیر هوش مصنوعی');
  });
  await page.mouse.move(5, 5);
  await page.waitForFunction(() => !document.querySelector('#rassa-mojtaba-hover-tooltip'));

  await card.focus();
  await page.waitForFunction(() => {
    const card = document.querySelector('#about img[data-rassa-member-id="mojtaba"]')?.closest('.relative.p-1');
    const tooltip = document.querySelector('#rassa-mojtaba-hover-tooltip');
    return document.activeElement === card && card?.getAttribute('aria-describedby') === 'rassa-mojtaba-hover-tooltip' &&
      getComputedStyle(card).outlineStyle === 'solid' && tooltip?.getAttribute('role') === 'tooltip' &&
      Number(getComputedStyle(tooltip).opacity) > 0.9;
  });
  await page.keyboard.press('Tab');
  await page.waitForFunction(() => !document.querySelector('#rassa-mojtaba-hover-tooltip'));
}

async function assertAlirezaHoverCard(page) {
  const portrait = page.locator('#about img[data-rassa-member-id="alireza"]');
  await portrait.evaluate(image => image.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.waitForTimeout(700);
  await portrait.hover();
  await page.waitForFunction(() => {
    const portrait = document.querySelector('#about img[data-rassa-member-id="alireza"]');
    const capsule = [...document.querySelectorAll('body div.fixed')].find(node =>
      node.textContent.includes('علیرضا حاجی زاده') && node.textContent.includes('طراح محصول'));
    const avatar = capsule?.querySelector('img');
    return capsule && Number(getComputedStyle(capsule).opacity) > 0.9 && avatar &&
      new URL(avatar.currentSrc).pathname.endsWith('/alireza-hajizade.webp');
  });
}

async function assertMohammadHoverCard(page) {
  const portrait = page.locator('#about img[data-rassa-member-id="mohhammad"]');
  await portrait.evaluate(image => image.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.waitForTimeout(700);
  await portrait.hover();
  await page.waitForFunction(() => {
    const portrait = document.querySelector('#about img[data-rassa-member-id="mohhammad"]');
    const capsule = [...document.querySelectorAll('body div.fixed')].find(node =>
      node.textContent.includes('محمد صحرانورد') && node.textContent.includes('ادیتور و طراح رابط کاربری'));
    const avatar = capsule?.querySelector('img');
    return capsule && Number(getComputedStyle(capsule).opacity) > 0.9 && avatar &&
      new URL(avatar.currentSrc).pathname.endsWith('/mohhammad-sahranavard.webp');
  });
}

async function assertSeyedHoverCard(page, keyboardOnly = false) {
  const portrait = page.locator('#about img[data-rassa-member-id="seyed"]');
  const card = portrait.locator('xpath=ancestor::div[contains(@class,"relative")][1]');
  const bio = page.locator('#rassa-seyed-bio');
  assert.equal(await bio.evaluate(node => getComputedStyle(node).visibility), 'hidden');

  if (!keyboardOnly) {
    await portrait.evaluate(image => image.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.waitForTimeout(700);
    await portrait.hover();
    await page.waitForFunction(() => {
      const portrait = document.querySelector('#about img[data-rassa-member-id="seyed"]');
      const bio = document.querySelector('#rassa-seyed-bio');
      const avatar = bio?.querySelector('.rassa-team-bio-avatar');
      return bio && getComputedStyle(bio).visibility === 'visible' && Number(getComputedStyle(bio).opacity) > 0.9 &&
        avatar?.src === portrait.src && bio.textContent.includes('سید ابوالفضل میرزازاده') &&
        bio.textContent.includes('توسعه دهنده بک اند');
    });
    const before = await bio.boundingBox();
    const portraitBounds = await portrait.boundingBox();
    await page.mouse.move(portraitBounds.x + 12, portraitBounds.y + 12);
    await page.waitForTimeout(120);
    const after = await bio.boundingBox();
    assert.ok(Math.abs(after.x - before.x) > 5 || Math.abs(after.y - before.y) > 5,
      'Seyed capsule should follow the pointer over his card');
    await page.mouse.move(5, 5);
    await page.waitForFunction(() => {
      const bio = document.querySelector('#rassa-seyed-bio');
      return bio && getComputedStyle(bio).visibility === 'hidden';
    });
  }

  await card.focus();
  await page.waitForFunction(() => {
    const card = document.querySelector('#about img[data-rassa-member-id="seyed"]')?.closest('.relative.p-1');
    const bio = document.querySelector('#rassa-seyed-bio');
    return document.activeElement === card && card?.getAttribute('aria-describedby') === 'rassa-seyed-bio' &&
      card?.getAttribute('aria-label') === 'سید ابوالفضل میرزازاده، توسعه دهنده بک اند' &&
      getComputedStyle(card).outlineStyle === 'solid' && bio?.getAttribute('role') === 'tooltip' &&
      getComputedStyle(bio).visibility === 'visible';
  });
  await page.keyboard.press('Tab');
  await page.waitForFunction(() => {
    const bio = document.querySelector('#rassa-seyed-bio');
    return bio && getComputedStyle(bio).visibility === 'hidden';
  });
}

async function clean(run) {
  assert.deepEqual(run.errors, [], 'unexpected browser errors');
  assert.deepEqual(run.remote, [], 'unexpected requests outside the project subpath');
  assert.deepEqual(run.bad, [], 'failed local requests');
  await run.context.close();
}

async function testDesktop(browser, base) {
  const run = await setup(browser, base);
  const { page } = run;
  assert.match(await page.title(), /استودیو رسا/);
  assert.match(await page.locator('meta[name="description"]').getAttribute('content'), /^استودیو رسا/);
  const heroCopy = await page.locator('h1').filter({ hasText: 'اما پر تجرب' }).evaluate(node => node.parentElement.innerText);
  assert.match(heroCopy, /استودیو خلاقیــــــــــت رَسا/);
  assert.doesNotMatch(heroCopy, /ما در استودیو رسا/);
  const heroBrand = await page.evaluate(() => {
    const title = [...document.querySelectorAll('p.flex.flex-wrap.justify-center')]
      .find(node => node.textContent.includes('استودیو'));
    return title?.innerText.replace(/\s+/g, ' ').trim();
  });
  assert.equal(heroBrand, 'استودیو خلاقیــــــــــت رَسا');
  assert.doesNotMatch(await page.locator('body').innerText(), /تیم\s*نرم‌افزاری|تیم نرم افزاری/);
  const navbar = page.locator('.navbar');
  const brandLogo = navbar.locator('img[alt="RASSA logo"]');
  await brandLogo.waitFor({ state: 'visible' });
  await page.waitForFunction(() => {
    const logo = document.querySelector('.navbar img[alt="RASSA logo"]');
    return logo?.complete && logo.naturalWidth > 0 && logo.currentSrc.endsWith('/assets/rassa-logo.png');
  });
  await assertTeamRoster(page);
  await assertNoOtherTeamCapsules(page);
  await assertMojtabaHoverCard(page);
  await assertSeyedHoverCard(page);
  await assertAlirezaHoverCard(page);
  await assertMohammadHoverCard(page);
  assert.doesNotMatch(await page.locator('body').innerText(), /Rabeck|ربک/);
  const footerPortraits = await page.locator('.col-span-4.ms-10.space-y-5.pt-6 img').evaluateAll(images =>
    images.map(image => ({
      alt: image.alt,
      src: new URL(image.getAttribute('src'), document.baseURI).pathname,
      radius: getComputedStyle(image).borderRadius,
      parentRadius: getComputedStyle(image.parentElement).borderRadius,
      overflow: getComputedStyle(image.parentElement).overflow,
      width: Math.round(image.getBoundingClientRect().width),
      height: Math.round(image.getBoundingClientRect().height),
    })));
  assert.deepEqual(footerPortraits.map(image => [image.alt, image.src.split('/').pop()]), [
    ['مجتبی میدانی', 'mojtaba-mydani.webp'],
    ['محمد صحرانورد', 'mohhammad-sahranavard.webp'],
  ], 'footer contact avatars should show Mojtaba and Mohammad');
  assert.ok(footerPortraits.every(image => image.radius === '50%' && image.parentRadius === '50%' &&
    image.overflow === 'hidden' && image.width === image.height),
  'footer contact avatars should be circular crops');
  const hiddenLegacyContacts = page.locator('a[href^="#contact-pending"], a[href="mailto:"], a[href^="tel:"]');
  assert.equal(await hiddenLegacyContacts.evaluateAll(links => links.filter(link => getComputedStyle(link).display !== 'none').length), 0);

  for (const [label, id] of sections) {
    const link = navbar.getByRole('link', { name: label, exact: true });
    assert.equal(await link.getAttribute('href'), `${base}#${id}`);
    await link.click();
    await sectionIsVisible(page, id, `#${id}`);
    await currentDesktopLink(page, label);
  }
  for (const [label, category] of categories) {
    await page.mouse.move(20, 200);
    await navbar.getByRole('link', { name: 'نمونه کارها', exact: true }).hover();
    const link = navbar.getByRole('link', { name: label, exact: true });
    await link.waitFor({ state: 'visible' });
    assert.equal(await link.getAttribute('href'), `${base}#portfolio-${category}`);
    await link.click();
    await sectionIsVisible(page, 'portfolio', `#portfolio-${category}`);
    await categoryIsSelected(page, category);
    await currentDesktopLink(page, 'نمونه کارها');
  }

  await page.goBack();
  await sectionIsVisible(page, 'portfolio', '#portfolio-developing');
  await categoryIsSelected(page, 'developing');
  await page.goForward();
  await sectionIsVisible(page, 'portfolio', '#portfolio-3d-design');
  await categoryIsSelected(page, '3d-design');
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-robot-fallback]', { timeout: 30_000 });
  await sectionIsVisible(page, 'portfolio', '#portfolio-3d-design');
  await categoryIsSelected(page, '3d-design');
  await currentDesktopLink(page, 'نمونه کارها');

  const logo = navbar.getByRole('link', { name: 'RASSA logo', exact: true });
  assert.equal(await logo.getAttribute('href'), base);
  await logo.click();
  await page.waitForFunction(() => scrollY < 5 && !location.hash, null, { timeout: 20_000 });
  await currentDesktopLink(page, 'صفحه اصلی');

  const language = navbar.locator('[role="combobox"]:visible');
  await language.click();
  assert.equal(await page.getByRole('option', { name: /انگلیسی/ }).getAttribute('aria-disabled'), 'true');
  await page.getByRole('option', { name: /فارسی/ }).click();
  assert.equal(new URL(page.url()).pathname, prefix);

  await navbar.getByRole('button', { name: 'شروع همکاری' }).click();
  await page.waitForFunction(() => {
    const box = document.getElementById('register-form').getBoundingClientRect();
    return box.top > -100 && box.top < 500;
  }, null, { timeout: 20_000 });
  await clean(run);
  console.log('Desktop menu, categories, history, refresh, logo, language and collaboration passed.');
}

async function testMobile(browser, base) {
  const run = await setup(browser, base, { mobile: true });
  const { page } = run;
  await assertTeamRoster(page);
  await assertSeyedHoverCard(page, true);
  const open = page.getByRole('button', { name: 'باز کردن منو' });
  const menu = page.locator('[data-rassa-menu]');
  for (const [label, id] of sections) {
    await open.click();
    await menu.waitFor({ state: 'visible' });
    const link = menu.getByRole('link', { name: label, exact: true });
    assert.equal(await link.getAttribute('href'), `${base}#${id}`);
    await link.click();
    await sectionIsVisible(page, id, `#${id}`);
    await page.waitForFunction(() => document.querySelector('.navbar button[aria-label]')?.getAttribute('aria-expanded') === 'false');
    await open.click();
    await menu.waitFor({ state: 'visible' });
    assert.equal(await menu.getByRole('link', { name: label, exact: true }).getAttribute('aria-current'), 'location');
    // The explicit close control must remain clickable above the dimming backdrop.
    await page.getByRole('button', { name: 'بستن منو' }).click();
    await page.waitForFunction(() => document.querySelector('.navbar button[aria-label]')?.getAttribute('aria-expanded') === 'false');
  }
  await open.click();
  await menu.getByRole('link', { name: 'صفحه اصلی', exact: true }).click();
  await page.waitForFunction(() => scrollY < 5 && !location.hash, null, { timeout: 20_000 });
  await page.locator('.navbar').getByRole('button', { name: 'شروع همکاری' }).click();
  await page.waitForFunction(() => {
    const box = document.getElementById('register-form').getBoundingClientRect();
    return box.top > -100 && box.top < 650;
  }, null, { timeout: 20_000 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await clean(run);
  console.log('Mobile menu, section navigation, collaboration and active indicators passed.');
}

async function testDirectLinkAndMotion(browser, base) {
  const deep = await setup(browser, base, { hash: '#portfolio-video-edit' });
  await sectionIsVisible(deep.page, 'portfolio', '#portfolio-video-edit');
  await categoryIsSelected(deep.page, 'video-edit');
  await currentDesktopLink(deep.page, 'نمونه کارها');
  await clean(deep);

  const animated = await setup(browser, base, { motion: 'no-preference' });
  const nav = animated.page.locator('.navbar');
  await nav.getByRole('link', { name: 'خدمات ما', exact: true }).click();
  await nav.getByRole('link', { name: 'درباره ما', exact: true }).click();
  await sectionIsVisible(animated.page, 'about', '#about');
  await clean(animated);
  console.log('Direct category links and normal-motion navigation passed.');
}

async function testCooperationSubmission(browser, base) {
  mockCooperationSubmissions.length = 0;
  const run = await setup(browser, base, { hash: '#register-form' });
  const { page } = run;
  await page.evaluate(endpoint => { window.RASSA_COOPERATION_ENDPOINT = endpoint; }, `${base}__test/cooperation`);
  const form = page.locator('#register-form form');
  await form.getByText('طراحی رابط کاربری (UI)', { exact: true }).click();
  await form.getByRole('button', { name: 'مرحله بعد' }).click();
  await form.locator('textarea[placeholder="جزئیات پروژه"]').fill('طراحی سایت فروشگاهی');
  await form.getByRole('button', { name: 'مرحله بعد' }).click();
  await form.locator('input[name="firstName"]').fill('نام آزمایشی');
  await form.locator('input[name="lastName"]').fill('رسا');
  await form.locator('input[name="phoneNumber"]').fill('09123456789');
  await form.locator('input[name="email"]').fill('test@example.com');
  await form.locator('[data-rassa-privacy-consent] input').check({ force: true });
  await form.getByRole('button', { name: 'ثبت درخواست' }).click();
  await form.locator('[data-rassa-submit-status][data-state="success"]').waitFor({ state: 'visible' });
  assert.equal(mockCooperationSubmissions.length, 1);
  assert.deepEqual(mockCooperationSubmissions[0], {
    firstName: 'نام آزمایشی',
    lastName: 'رسا',
    phoneNumber: '09123456789',
    email: 'test@example.com',
    features: ['طراحی رابط کاربری (UI)'],
    budget: '',
    hasBudget: false,
    projectDetail: 'طراحی سایت فروشگاهی',
    company_website: '',
    privacyConsent: true,
  });
  assert.match(await form.locator('[data-rassa-submit-status]').innerText(), /پیام آن از طریق ربات روبیکا/);
  await clean(run);
  console.log('Cooperation form submits validated data to the configured endpoint.');
}

async function testRubikaChatIdPanel(browser, base) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const receivedRequests = [];
  await page.route('https://ibsesesafyqlebkdxajg.supabase.co/functions/v1/rubika-configure', async route => {
    const allowOrigin = new URL(base).origin;
    const corsHeaders = {
      'Access-Control-Allow-Origin': allowOrigin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
    };
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    const payload = route.request().postDataJSON();
    receivedRequests.push(payload);
    await route.fulfill({
      status: 200,
      contentType: 'application/json; charset=utf-8',
      headers: corsHeaders,
      body: JSON.stringify(payload.action === 'lookup'
        ? { ok: true, chatIds: ['test-private-chat-id'] }
        : { ok: true, saved: true, chatId: payload.chatId }),
    });
  });
  await page.goto(`${base}rubika-setup.html`, { waitUntil: 'load' });
  await page.locator('#bot-token').fill('test-bot-token');
  await page.locator('#panel-key').fill('test-one-time-panel-key');
  await page.getByRole('button', { name: 'پیدا کردن Chat ID' }).click();
  await page.getByText('test-private-chat-id').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'رمزگذاری و ذخیرهٔ توکن و Chat ID' }).click();
  await page.getByText('انجام شد؛ توکن و Chat ID به‌صورت رمزگذاری‌شده در دیتابیس ذخیره شدند.').waitFor({ state: 'visible' });
  assert.deepEqual(receivedRequests.map(request => request.action), ['lookup', 'save']);
  assert.equal(receivedRequests[0].botToken, 'test-bot-token');
  assert.equal(receivedRequests[0].panelKey, 'test-one-time-panel-key');
  assert.equal(receivedRequests[1].chatId, 'test-private-chat-id');
  assert.equal(receivedRequests[1].botToken, 'test-bot-token');
  assert.equal(receivedRequests[1].panelKey, 'test-one-time-panel-key');
  assert.equal(await page.locator('#bot-token').inputValue(), '');
  assert.equal(await page.locator('#panel-key').inputValue(), '');
  assert.equal(await page.evaluate(() => Object.keys(localStorage).length), 0);
  await context.close();
  console.log('Rubika setup panel looks up and saves credentials via its protected backend flow.');
}

async function testWithoutJavaScript(browser, base) {
  const run = await setup(browser, base, { noJavaScript: true });
  await assertTeamRoster(run.page, true);
  await run.page.setViewportSize({ width: 390, height: 844 });
  await assertTeamRoster(run.page, true);
  await run.page.setViewportSize({ width: 1265, height: 635 });
  for (const [label, id] of sections) {
    const link = run.page.locator('.navbar').getByRole('link', { name: label, exact: true });
    assert.equal(await link.getAttribute('href'), `./#${id}`);
    await link.click();
    assert.equal(new URL(run.page.url()).hash, `#${id}`);
  }
  await clean(run);
  console.log('Saved header links remain local without JavaScript.');
}

(async () => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}${prefix}`;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: await chromiumBinary.executablePath(),
      args: chromiumBinary.args,
      headless: true,
    });
    await testDesktop(browser, base);
    await testMobile(browser, base);
    await testDirectLinkAndMotion(browser, base);
    await testCooperationSubmission(browser, base);
    await testRubikaChatIdPanel(browser, base);
    await testWithoutJavaScript(browser, base);
    console.log('Navigation browser tests passed.');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
