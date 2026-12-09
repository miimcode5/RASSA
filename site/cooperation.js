/* Public form client: the Rubika token and Supabase service key never enter the browser. */
(() => {
  const drafts = new WeakMap();
  const statusMessages = {
    service_not_configured: 'ثبت آنلاین درخواست هنوز راه‌اندازی نشده است.',
    rate_limited: 'درخواست‌های زیادی فرستاده شده؛ کمی بعد دوباره تلاش کنید.',
    validation_failed: 'اطلاعات واردشده کامل یا معتبر نیست؛ فرم را بررسی کنید.',
    privacy_consent_required: 'برای ارسال درخواست، تأیید ذخیره و ارسال اطلاعات لازم است.',
    storage_failed: 'ثبت درخواست انجام نشد؛ لطفاً کمی بعد دوباره تلاش کنید.',
  };

  function isCooperationForm(form) {
    return form instanceof HTMLFormElement && Boolean(form.querySelector('input[name="company_website"]'));
  }

  function stateFor(form) {
    let state = drafts.get(form);
    if (!state) {
      state = { values: Object.create(null), features: new Set(), submitting: false, completed: false };
      drafts.set(form, state);
    }
    return state;
  }

  function ensurePrivacyConsent() {
    document.querySelectorAll('form').forEach((form) => {
      if (!isCooperationForm(form) || !form.querySelector('input[name="email"]') || form.querySelector('[data-rassa-privacy-consent]')) return;
      const label = document.createElement('label');
      label.dataset.rassaPrivacyConsent = '';
      label.className = 'rassa-consent';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.required = true;
      checkbox.setAttribute('aria-label', 'رضایت برای ذخیره و ارسال اطلاعات فرم');
      label.append(checkbox);
      const text = document.createElement('span');
      text.textContent = 'با ذخیره اطلاعات درخواست و ارسال جزئیات برای مدیر رسا در روبیکا موافقم.';
      label.append(text);
      const actions = form.querySelector('button[type="submit"]')?.closest('.flex.flex-row-reverse');
      if (actions) actions.before(label);
      else form.append(label);
    });
  }

  document.addEventListener('DOMContentLoaded', ensurePrivacyConsent);
  new MutationObserver(ensurePrivacyConsent).observe(document.documentElement, { childList: true, subtree: true });

  function cacheField(event) {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement)) return;
    const form = field.closest('form');
    if (!isCooperationForm(form)) return;

    const state = stateFor(form);
    if (field.type === 'checkbox' && !field.name) {
      if (!field.closest('[data-rassa-privacy-consent]')) state.values.hasBudget = field.checked;
      return;
    }
    const key = field.name || (field instanceof HTMLTextAreaElement && field.placeholder === 'جزئیات پروژه' ? 'projectDetail' : '');
    if (key && key !== 'company_website') state.values[key] = field.value;
  }

  document.addEventListener('input', cacheField, true);
  document.addEventListener('change', cacheField, true);

  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const chip = event.target.closest('.cursor-pointer');
    const form = chip?.closest('form');
    const label = chip?.querySelector('span');
    if (!isCooperationForm(form) || !chip.querySelector('audio[src*="Tab-Click"]') || !label) return;

    const state = stateFor(form);
    const feature = label.textContent.trim();
    // The capture handler sees the chip before React toggles its selected class.
    if (label.classList.contains('font-bold')) state.features.delete(feature);
    else state.features.add(feature);
  }, true);

  function showStatus(form, text, type) {
    let status = form.querySelector('[data-rassa-submit-status]');
    if (!status) {
      status = document.createElement('p');
      status.dataset.rassaSubmitStatus = '';
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      status.className = 'rassa-submit-status';
      const actions = form.querySelector('button[type="submit"]')?.closest('.flex.flex-row-reverse');
      if (actions) actions.before(status);
      else form.append(status);
    }
    status.dataset.state = type;
    status.textContent = text;
  }

  function buildPayload(form, state) {
    const current = Object.fromEntries(new FormData(form).entries());
    const values = { ...state.values, ...current };
    const budgetCheck = [...form.querySelectorAll('input[type="checkbox"]')]
      .find((checkbox) => !checkbox.closest('[data-rassa-privacy-consent]'));
    return {
      firstName: String(values.firstName ?? '').trim(),
      lastName: String(values.lastName ?? '').trim(),
      phoneNumber: String(values.phoneNumber ?? '').trim(),
      email: String(values.email ?? '').trim(),
      features: [...state.features],
      budget: String(values.budget ?? '').trim(),
      hasBudget: budgetCheck ? budgetCheck.checked : Boolean(state.values.hasBudget) || Boolean(String(values.budget ?? '').trim()),
      projectDetail: String(values.projectDetail ?? '').trim(),
      company_website: String(current.company_website ?? '').trim(),
      privacyConsent: Boolean(form.querySelector('[data-rassa-privacy-consent] input[type="checkbox"]')?.checked),
    };
  }

  function errorMessage(code) {
    return statusMessages[code] || 'ارتباط با سرویس ثبت درخواست برقرار نشد؛ لطفاً بعداً دوباره تلاش کنید.';
  }

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!isCooperationForm(form)) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    const state = stateFor(form);
    if (state.submitting || state.completed) return;

    const endpoint = String(window.RASSA_COOPERATION_ENDPOINT || '').trim();
    if (!endpoint) {
      showStatus(form, statusMessages.service_not_configured, 'error');
      return;
    }

    let endpointUrl;
    try {
      endpointUrl = new URL(endpoint, document.baseURI);
      if (endpointUrl.protocol !== 'https:' && endpointUrl.hostname !== 'localhost' && endpointUrl.hostname !== '127.0.0.1') {
        throw new Error('https_required');
      }
    } catch {
      showStatus(form, statusMessages.service_not_configured, 'error');
      return;
    }

    const payload = buildPayload(form, state);
    if (!payload.privacyConsent) {
      showStatus(form, statusMessages.privacy_consent_required, 'error');
      return;
    }
    const submitter = event.submitter instanceof HTMLButtonElement ? event.submitter : form.querySelector('button[type="submit"]');
    state.submitting = true;
    if (submitter) submitter.disabled = true;
    showStatus(form, 'درخواست در حال ثبت است…', 'loading');

    try {
      const response = await fetch(endpointUrl.href, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        mode: 'cors',
        credentials: 'omit',
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.ok !== true) {
        showStatus(form, errorMessage(result.error), 'error');
        return;
      }

      state.completed = true;
      if (submitter) submitter.disabled = true;
      showStatus(
        form,
        result.notificationSent === false
          ? 'درخواست ثبت شد، اما پیام روبیکا ارسال نشد؛ درخواست شما در سامانه ذخیره شده است.'
          : 'درخواست ثبت شد و پیام آن از طریق ربات روبیکا برای شما فرستاده شد.',
        result.notificationSent === false ? 'warning' : 'success',
      );
    } catch {
      showStatus(form, 'ارتباط با سرویس ثبت درخواست برقرار نشد؛ لطفاً بعداً دوباره تلاش کنید.', 'error');
    } finally {
      state.submitting = false;
      if (!state.completed && submitter?.isConnected) submitter.disabled = false;
    }
  }, true);
})();
