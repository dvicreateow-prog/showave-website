/* SHOWAVE-specific browser handoff. Ordinary top-level navigation only: never
   frame provider login, inspect its cookies, or alter the browser identity.
   The browser host chooses how to display a new tab; provider acceptance is
   not guaranteed. Authorization URLs stay in this short-lived DOM, not logs
   or storage. Google Testing access is independent of the browser handoff. */
(function (root) {
  'use strict';
  // A helper reply can arrive after the operator has moved to another attempt.
  // Only the current prompt may own the shared sign-in surface.
  const prompts = new WeakMap();
  function textNode(doc, tag, text) {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  }
  function officialLink(doc, text, href) {
    const link = textNode(doc, 'a', text);
    link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer';
    return link;
  }
  function googleGuidance(doc) {
    const customer = textNode(doc, 'div', 'You can choose an account already signed in to Google, but it must grant SHOWAVE its own access. Customers do not need to create a Google Cloud project.');
    const testing = textNode(doc, 'div', 'If Google explicitly says SHOWAVE is being tested and access is blocked, contact the SHOWAVE app owner. Being signed in does not grant test access.');
    const owner = doc.createElement('details');
    owner.open = false;
    const summary = textNode(doc, 'summary', 'For the SHOWAVE app owner');
    summary.tabIndex = 0; // Included in Studio's explicit [tabindex] modal focus trap.
    const project = textNode(doc, 'div', 'First verify that the Google Cloud project owns the exact OAuth client used by this connection. A similarly named project is not proof.');
    const development = textNode(doc, 'div', 'If that app is in Testing, add approved development accounts under Google Auth Platform → Audience → Test users. This is temporary testing access.');
    const production = textNode(doc, 'div', 'For public customers, configure production access and complete applicable Google verification. Publishing and verification are separate; customers should not join a developer test-user list.');
    const audienceLink = textNode(doc, 'div', '');
    audienceLink.replaceChildren(officialLink(doc, 'Google: Manage app audience', 'https://support.google.com/cloud/answer/15549945?hl=en'));
    const verificationLink = textNode(doc, 'div', '');
    verificationLink.replaceChildren(officialLink(doc, 'Google: Sensitive scope verification', 'https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification'));
    const errorLink = textNode(doc, 'div', '');
    errorLink.replaceChildren(officialLink(doc, 'Google: Understand sign-in errors', 'https://support.google.com/accounts/answer/16668185?hl=en'));
    owner.replaceChildren(summary, project, development, production, audienceLink, verificationLink, errorLink);
    return [customer, testing, owner];
  }

  // Static guidance only. Call after disposing the waiting prompt: no flow,
  // error body, authorization URL or device code is accepted or retained.
  // Known provider names keep even a mistakenly supplied sensitive label out
  // of recovery content. The caller owns its separate sanitized result text.
  function showRecovery({ provider, label, container, unconfirmed } = {}) {
    if (!container) return false;
    const previous = prompts.get(container);
    if (previous) previous();
    const doc = container.ownerDocument;
    const name = provider === 'youtube' ? 'YouTube' : provider === 'kick' ? 'Kick'
      : provider === 'twitch' ? 'Twitch' : 'Platform';
    const result = textNode(doc, 'div', unconfirmed === true
      ? name + ' connection was not confirmed. SHOWAVE cannot tell whether authorization is still in progress on the platform page.'
      : name + ' connection attempt returned an error. Review the connection message and the platform page for the reported reason.');
    const next = textNode(doc, 'div', 'Check the platform tab, then use Refresh channels to check for a saved connection before starting another sign-in. Closing this panel or stopping the wait does not cancel authorization.');
    const nodes = [result, next];
    if (provider === 'youtube') nodes.push(...googleGuidance(doc));
    container.replaceChildren(...nodes); container.hidden = false;
    return true;
  }

  function authorizationURL(provider, begun) {
    if (!begun || begun.browserHandoff !== 'caller' || begun.openedSystemBrowser !== false)
      throw new Error('The helper did not confirm sign-in in the current browser.');
    const raw = begun.authorizeUrl || begun.verificationUri;
    let url;
    try { url = new URL(raw); } catch (_) { throw new Error('The helper returned an invalid sign-in address.'); }
    const allowed = {
      youtube: [['accounts.google.com', '/o/oauth2/v2/auth']],
      kick: [['id.kick.com', '/oauth/authorize']],
      twitch: [['www.twitch.tv', '/activate'], ['twitch.tv', '/activate']]
    };
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !(Object.prototype.hasOwnProperty.call(allowed, provider) ? allowed[provider] : []).some(([host, path]) => url.hostname === host &&
          (url.pathname === path || url.pathname === path + '/')))
      throw new Error('The helper returned an unexpected sign-in address. No page was opened.');
    return url.href;
  }

  function reserve({ provider, label, container }) {
    if (!container) throw new Error('The sign-in prompt is unavailable. Reload Studio before trying again.');
    const previous = prompts.get(container);
    if (previous) previous();
    // A new user-requested attempt owns this surface, including while the
    // helper is negotiating its browser handoff. Do not leave stale recovery.
    container.replaceChildren(); container.hidden = true;
    let tab = null, navigated = false, disposed = false;
    prompts.set(container, dispose);
    function closeUnusedTab() {
      try { if (tab && !navigated && tab.location.href === 'about:blank') tab.close(); }
      catch (_) { /* A cross-origin page may belong to the user now; leave it. */ }
    }
    // Reserve during the card's user gesture, before awaiting the helper. A
    // denied popup is normal: the explicit link below uses the same flow.
    try {
      tab = root.open('about:blank', '_blank');
      if (tab) tab.opener = null;
    } catch (_) {
      closeUnusedTab();
      tab = null;
    }
    function dispose() {
      if (disposed) return;
      disposed = true;
      if (prompts.get(container) === dispose) {
        prompts.delete(container);
        container.replaceChildren(); container.hidden = true;
      }
      // Never close a provider page on failure/timeout: the user's consent may
      // still be in progress. Only close the blank tab owned by this request.
      closeUnusedTab();
      tab = null;
    }
    function show(begun) {
      if (disposed) throw new Error('This sign-in request is no longer waiting.');
      const url = authorizationURL(provider, begun);
      const doc = container.ownerDocument;
      const intro = doc.createElement('div');
      intro.textContent = 'Approve access in the ' + label + ' tab. SHOWAVE will check your connection and add available channels automatically when authorization finishes.';
      const link = doc.createElement('a');
      link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = 'Continue ' + label + ' sign-in';
      const help = doc.createElement('div');
      help.textContent = 'Choose an account already signed in to this browser, or sign in on the platform page. If no tab appeared, use the link above. Closing this panel does not cancel authorization.';
      if (begun.userCode) help.textContent += ' If prompted, enter code: ' + String(begun.userCode) + '.';
      const nodes = [intro, link, help];
      if (provider === 'youtube') {
        const consent = doc.createElement('div');
        consent.textContent = 'Google controls the consent screen. Review the permissions and approve them if you agree. You can decline. This does not start a broadcast.';
        nodes.push(consent);
      }
      container.replaceChildren(...nodes); container.hidden = false;
      if (tab) {
        try {
          if (!tab.closed && tab.location.href === 'about:blank') {
            tab.location.replace(url); navigated = true;
          }
        } catch (_) { /* The visible link remains usable if the host refuses. */ }
      }
    }
    return { show, dispose };
  }

  /* privacy-consent: Google's sensitive-scope verification and the YouTube API
     Services Developer Policies need SHOWAVE's privacy policy shown in the app,
     and the user's agreement to it and to the YouTube Terms of Service before
     the platform's consent page opens. Callers ask here before reserving a tab
     or asking the helper to begin, and start nothing unless this resolves
     true. The Agree click is also the user gesture for the tab that follows. */
  const POLICY_LINKS = Object.freeze({
    privacy: 'https://showave.afrounity.club/privacy/',
    terms: 'https://showave.afrounity.club/terms/',
    youtubeTerms: 'https://www.youtube.com/t/terms',
    googlePrivacy: 'https://policies.google.com/privacy',
    googlePermissions: 'https://security.google.com/settings/security/permissions'
  });
  const POLICY_STYLE_ID = 'showave-policy-style';
  // privacy-consent-area-reveal: fixed and inset like the modal, so a detached workspace
  // window's non-modal copy of the notice is centred too.
  const POLICY_CSS = [
    '.showave-policy-dialog{position:fixed;inset:0;z-index:2147483000;box-sizing:border-box;width:min(470px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;margin:auto;padding:18px 20px 16px;border:1px solid var(--n700,#3a3d45);border-radius:10px;background:var(--panel,#1b1d22);color:var(--n200,#d9dbe0);font:12px/1.55 system-ui,"Segoe UI",sans-serif;box-shadow:0 24px 80px rgba(0,0,0,.65)}',
    '.showave-policy-dialog::backdrop{background:rgba(3,5,11,.62)}',
    '.showave-policy-dialog h2{margin:0 0 10px;color:var(--n100,#f2f3f5);font-size:15px;font-weight:600;line-height:1.3}',
    '.showave-policy-dialog p{margin:0 0 9px}',
    '.showave-policy-dialog a{color:var(--a300,#8ab4ff);text-decoration:underline;text-underline-offset:2px}',
    '.showave-policy-dialog :is(a,button):focus-visible{outline:2px solid var(--a300,#8ab4ff);outline-offset:2px}',
    '.showave-policy-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:14px}',
    '.showave-policy-actions button{min-height:30px;padding:5px 14px;border:1px solid var(--n700,#3a3d45);border-radius:6px;background:var(--inset,#24262c);color:inherit;font:inherit;cursor:pointer}',
    '.showave-policy-actions button:hover{border-color:var(--n500,#6b6f78)}',
    '.showave-policy-actions .showave-policy-agree{border-color:transparent;background:var(--color-accent,#2f6fed);color:#fff;font-weight:600}'
  ].join('\n');
  const openPolicies = new WeakMap();
  function policyText(parts) {
    return parts.map(part => typeof part === 'string' ? part : part[0] + ' (' + part[1] + ')').join('');
  }
  function policyParagraph(doc, parts) {
    const node = doc.createElement('p');
    for (const part of parts) node.append(typeof part === 'string' ? part : officialLink(doc, part[0], part[1]));
    return node;
  }
  function policyCopy(provider, name) {
    const agree = 'By choosing Agree and continue, you agree to the SHOWAVE ';
    if (provider === 'youtube') return [
      ['SHOWAVE Live uses YouTube API Services. Next, Google asks you to allow SHOWAVE Live to manage your YouTube account. ' +
        'SHOWAVE uses that permission only to show your channel and to set up, run and end the live broadcasts you start from SHOWAVE.'],
      ['Your sign-in stays on this computer, encrypted with Windows Data Protection. SHOWAVE has no server that receives your ' +
        'Google or YouTube data, and it does not sell or share that data.'],
      [agree, ['Privacy Policy', POLICY_LINKS.privacy], ' and ', ['Terms of Use', POLICY_LINKS.terms],
        ', and to be bound by the ', ['YouTube Terms of Service', POLICY_LINKS.youtubeTerms], '. The ',
        ['Google Privacy Policy', POLICY_LINKS.googlePrivacy], ' describes how Google handles your data.'],
      ['You can revoke SHOWAVE Live\'s access at any time in your ', ['Google security settings', POLICY_LINKS.googlePermissions], '.']
    ];
    return [
      ['SHOWAVE Live opens ' + name + '\'s own sign-in page next. Your sign-in stays on this computer.'],
      [agree, ['Privacy Policy', POLICY_LINKS.privacy], ' and ', ['Terms of Use', POLICY_LINKS.terms], '. ' +
        name + '\'s own terms and privacy policy apply to your ' + name + ' account.']
    ];
  }

  // Resolves true only when the user chooses Agree and continue. Cancel,
  // Escape or a missing document resolve false. privacy-consent-polish: a second
  // request while the notice is open shares that notice's answer.
  function confirmPolicy({ provider, label, doc } = {}) {
    doc = doc || root.document;
    if (!doc || !doc.body) return Promise.resolve(false);
    const name = provider === 'youtube' ? 'YouTube' : String(label || provider || 'the platform');
    const copy = policyCopy(provider, name);
    const pending = openPolicies.get(doc);
    if (pending) {
      // For example a click forwarded from an undocked area window. Callers
      // re-check their own state after the answer, so one Agree starts one
      // sign-in, and nobody is told they declined a notice they never saw.
      try { (doc.defaultView || root).focus(); pending.dialog.focus(); }
      catch (_) { /* The open notice keeps its own state. */ }
      return pending.answer;
    }
    const dialog = doc.createElement('dialog');
    if (typeof dialog.showModal !== 'function') {
      // Without a modal dialog the same notice is still required: ask plainly.
      const view = doc.defaultView || root;
      const text = ['Before you connect ' + name].concat(copy.map(policyText)).join('\n\n');
      try { return Promise.resolve(!!view.confirm(text)); } catch (_) { return Promise.resolve(false); }
    }
    if (!doc.getElementById(POLICY_STYLE_ID)) {
      const style = doc.createElement('style');
      style.id = POLICY_STYLE_ID; style.textContent = POLICY_CSS;
      (doc.head || doc.body).append(style);
    }
    const id = 'showave-policy-' + Date.now().toString(36);
    dialog.className = 'showave-policy-dialog';
    dialog.setAttribute('aria-labelledby', id + '-title');
    dialog.setAttribute('aria-describedby', id + '-body');
    const title = textNode(doc, 'h2', 'Before you connect ' + name);
    title.id = id + '-title'; title.tabIndex = -1;
    // The heading takes initial focus so the notice is read from its start. It
    // is not a tab stop, so the shared dialog theme's focus box is not drawn.
    title.style.setProperty('outline', 'none', 'important');
    const body = doc.createElement('div');
    body.id = id + '-body';
    body.append(...copy.map(parts => policyParagraph(doc, parts)));
    const actions = doc.createElement('div');
    actions.className = 'showave-policy-actions';
    const cancel = textNode(doc, 'button', 'Cancel');
    cancel.type = 'button';
    const agree = textNode(doc, 'button', 'Agree and continue');
    // "on" marks the primary action for the shared window theme's dialogs.
    agree.type = 'button'; agree.className = 'showave-policy-agree on';
    actions.append(cancel, agree);
    dialog.append(title, body, actions);
    const back = doc.activeElement;
    const entry = { dialog, answer: null };
    entry.answer = new Promise(resolve => {
      let settled = false;
      const view = doc.defaultView || root;
      function finish(agreed) {
        if (settled) return;
        settled = true;
        view.removeEventListener('keydown', onKey, true);
        openPolicies.delete(doc);
        try { if (dialog.open) dialog.close(); } catch (_) { /* Removal below still ends it. */ }
        dialog.remove();
        try { if (back && back.isConnected && typeof back.focus === 'function') back.focus(); }
        catch (_) { /* The caller re-renders its own controls. */ }
        resolve(agreed === true);
      }
      cancel.addEventListener('click', () => finish(false));
      agree.addEventListener('click', () => finish(true));
      dialog.addEventListener('cancel', event => { event.preventDefault(); finish(false); });
      dialog.addEventListener('close', () => finish(false));
      // Page shortcuts and other dialogs' focus traps must not act behind this
      // modal notice. Some listen on the document in the capture phase (the
      // Create stream wizard does), so the notice takes its keys first, on the
      // window in the capture phase, for as long as it is open.
      function onKey(event) {
        if (!dialog.open) return;
        event.stopImmediatePropagation();
        if (event.key === 'Escape') { event.preventDefault(); finish(false); return; }
        if (event.key !== 'Tab') return;
        // privacy-consent-area-reveal: move focus on every Tab, not only at the ends. A
        // detached workspace window shows a copy of this notice whose focus
        // follows this one, so the browser's own Tab cannot move it there.
        const items = [...dialog.querySelectorAll('a[href],button:not([disabled])')];
        const index = items.indexOf(doc.activeElement);
        event.preventDefault();
        items[index < 0 ? (event.shiftKey ? items.length - 1 : 0)
          : (index + (event.shiftKey ? -1 : 1) + items.length) % items.length].focus();
      }
      view.addEventListener('keydown', onKey, true);
      openPolicies.set(doc, entry);
      doc.body.append(dialog);
      try { dialog.showModal(); }
      catch (_) { finish(false); return; }
      title.focus();
    });
    return entry.answer;
  }

  root.OpenLiveAccountBrowser = Object.freeze({ reserve, authorizationURL, showRecovery, confirmPolicy, policyLinks: POLICY_LINKS });
})(typeof window === 'undefined' ? globalThis : window);
