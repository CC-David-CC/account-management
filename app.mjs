import {billingReview} from './billing-review.mjs';
import {renderApiKeys} from './api-keys.mjs';

import {businessWorkspaces} from './businesses.mjs';

const mailSettings = {
  mailbox: 'Mailbox access',
  send_local: 'Send to WebOS users',
  receive_external: 'Receive outside mail',
  send_external: 'Send outside mail',
};

export function mount(host) {
  const doc = host.document ?? document;
  const element = doc.createElement('section');
  element.className = 'window-content';
  const root = element.attachShadow({mode: 'open'});
  const create = (tag, text) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const style = create('link');
  style.rel = 'stylesheet';
  style.href = new URL('./style.css', import.meta.url);
  const nav = create('nav');
  nav.setAttribute('aria-label', 'Account settings');
  const body = create('main');
  const status = create('p');
  status.setAttribute('role', 'status');
  const surface = create('div');
  surface.className = 'account-surface';
  surface.append(nav, status, body);
  root.append(style, surface);
  const subject = host.storage?.signedInSubject?.();
  let closed = false;
  let page = 0;
  let me;
  const pendingSponsorships = new Map();
  function valid() { return !closed && subject && host.storage.signedInSubject() === subject; }
  async function request(operation, fields = {}, resource = 'account-management') {
    const context = await host.storage.accountFileContext();
    if (!valid() || !context.valid()) throw Error('Your session ended. Sign in again.');
    const result = await context.files.request(operation, {resource, ...fields});
    if (!valid() || !context.valid()) throw Error('Your session ended. Sign in again.');
    return result;
  }
  function message(text) { if (!closed) status.textContent = text; }
  async function reportError(error, current) {
    if (page !== current || !valid()) return;
    const text = error.message || 'The request failed.';
    if (error.status === 403 && text === 'Permission denied') {
      try {
        const profile = await request('self');
        if (page !== current) return;
        await openSection('My account', profile);
        if (page !== current + 1 || !valid()) return;
        nav.querySelector('button')?.focus();
        message('Your account permissions changed. Your controls were refreshed.');
        return;
      } catch {
        if (page !== current || !valid()) return;
      }
    }
    message(text);
  }
  function action(label, callback) {
    const button = create('button', label);
    button.type = 'button';
    button.addEventListener('click', async () => {
      if (button.getAttribute('aria-disabled') === 'true') return;
      const current = page;
      button.setAttribute('aria-disabled', 'true');
      message('');
      try { await callback(); }
      catch (error) { await reportError(error, current); }
      finally { button.removeAttribute('aria-disabled'); }
    });
    return button;
  }
  function field(text, input) {
    const label = create('label', text);
    input.setAttribute('aria-label', text);
    label.append(input);
    return label;
  }
  function input(type, autocomplete) {
    const item = create('input');
    item.type = type;
    if (autocomplete) item.autocomplete = autocomplete;
    return item;
  }
  function section(title) {
    const box = create('section');
    box.append(create('h3', title));
    body.append(box);
    return box;
  }
  function avatarCanvas(data) {
    const canvas = create('canvas');
    canvas.width = canvas.height = 64;
    canvas.setAttribute('aria-label', 'Current avatar');
    if (data) {
      const pixels = Uint8ClampedArray.from(atob(data), c => c.charCodeAt(0));
      canvas.getContext('2d').putImageData(new ImageData(pixels, 64, 64), 0, 0);
    }
    return canvas;
  }
  async function encodeAvatar(file) {
    if (!file || !['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 4 * 1024 * 1024)
      throw Error('Choose a PNG, JPEG or WebP image under 4 MiB.');
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = avatarCanvas(null);
      const ctx = canvas.getContext('2d');
      const side = Math.min(bitmap.width, bitmap.height);
      ctx.drawImage(bitmap, (bitmap.width-side)/2, (bitmap.height-side)/2, side, side, 0, 0, 64, 64);
      const raw = ctx.getImageData(0,0,64,64).data;
      return btoa(String.fromCharCode(...raw));
    } finally { bitmap.close(); }
  }
  function sections(profile) {
    const visible = ['My account', 'API keys'];
    if (profile.businessWorkspaces) visible.push('My businesses');
    if (profile.serviceSponsorships) visible.push('Sponsorships');
    if (profile.billingReview) visible.push('Billing');
    if (profile.billingReview && profile.permissions.includes('billing.review')) visible.push('Billing review');
    if (profile.permissions.includes('users.read')) visible.push('Manage users');
    return visible;
  }
  async function openSection(label, profile) {
    const current = ++page;
    const active = () => valid() && page === current;
    const views = {
      'My account': () => personal(current, profile),
      'API keys': () => renderApiKeys({body, create, action, open: active,
        request: (operation, fields) => request(operation, fields, 'api-inference')}),
      'My businesses': async () => {
        // Keep the guidance with this settings view when the shared workspace
        // replaces its contents after opening a company or returning to the list.
        const panel = create('div');
        const guidance = create('p', 'Opening a business makes it active. Choose “My account” to return without switching. To act as yourself again, choose “Use personal account”.');
        guidance.id = 'business-selection';
        panel.setAttribute('role', 'group');
        panel.setAttribute('aria-label', 'Business settings');
        panel.setAttribute('aria-describedby', guidance.id);
        await businessWorkspaces({body:panel, create, button:action, field, request,
          message: text => { if (active()) message(text); },
          valid:active, subject, username:me.username});
        if (active()) body.replaceChildren(guidance, panel);
      },
      'Sponsorships': () => sponsorships(current),
      'Billing': () => billingReview({body, create, action, field, request, active, review:false}),
      'Billing review': () => billingReview({body, create, action, field, request, active, review:true}),
      'Manage users': () => manage(current),
    };
    message('');
    body.replaceChildren(create('h2', label), create('p', 'Loading…'));
    body.scrollTop = 0;
    for (const tab of nav.children) tab.setAttribute('aria-current', tab.textContent === label ? 'page' : 'false');
    try {
      await views[label]();
    } catch (error) {
      if (!active()) return;
      const retry = action('Try again', () => openSection(label));
      body.replaceChildren(create('h2', label), create('p', 'Could not load this section.'), retry);
      await reportError(error, current);
      if (active()) retry.focus();
    }
  }
  async function personal(current, profile) {
    profile ??= await request('self');
    if (current !== page) return;
    me = profile;
    nav.replaceChildren(...sections(me).map(label => action(label, () => openSection(label))));
    nav.firstElementChild.setAttribute('aria-current', 'page');
    body.replaceChildren(create('h2', 'My account'), create('p', me.username));
    if (me.permissions.includes('retention.manage')) {
      const schedule = section('Four-hour account management');
      const details = create('div');
      details.setAttribute('aria-live', 'polite');
      details.append(create('p', 'Checking schedule…'));
      const refresh = () => loadRenewalStatus(details, current);
      schedule.append(details, action('Refresh status', refresh));
      void refresh();
    }
    if (host.openLedger) {
      const credits = section('');
      const title = credits.firstElementChild;
      title.className = 'coin-name';
      title.append(create('strong', 'C'), 'odi', create('strong', 'C'), 'oin');
      credits.append(action('Open Ledger', host.openLedger));
      void loadCreditTiming(credits, current);
    }
    const profileBox = section('Profile');
    const name = input('text','nickname');
    name.value = me.displayName;
    name.maxLength = 64;
    if (me.canEditName) profileBox.append(field('Display name', name), action('Save name', async () => {
      await request('display-name', {name:name.value});
      if (current === page) message('Display name saved.');
    }));
    else profileBox.append(create('p', me.displayName));
    const photo = section('Avatar');
    const preview = create('div');
    if (me.avatar) preview.append(avatarCanvas(me.avatar));
    const file = input('file');
    file.accept = 'image/png,image/jpeg,image/webp';

    async function updateAvatar(chosenFile, otherButton) {
      otherButton.setAttribute('aria-disabled', 'true');
      try {
        const rgba = chosenFile === null ? null : await encodeAvatar(chosenFile);
        if (page !== current) return;
        await request('avatar', {rgba});
        if (page !== current) return;
        if (rgba) {
          preview.replaceChildren(avatarCanvas(rgba));
          if (file.files[0] === chosenFile) file.value = '';
        } else {
          if (root.activeElement === removeAvatar) file.focus();
          preview.replaceChildren();
        }
        removeAvatar.hidden = !rgba;
        message(rgba ? 'Avatar saved.' : 'Avatar removed.');
      } finally {
        otherButton.removeAttribute('aria-disabled');
      }
    }

    const saveAvatar = action('Save avatar', () => updateAvatar(file.files[0], removeAvatar));
    const removeAvatar = action('Remove avatar', () => {
      if (window.confirm('Remove your current avatar?')) return updateAvatar(null, saveAvatar);
    });
    removeAvatar.hidden = !me.avatar;
    photo.append(preview, field('Profile image', file), saveAvatar, removeAvatar);
    const passwords = section('Password');
    const old = input('password','current-password');
    const next = input('password','new-password');
    const repeat = input('password','new-password');
    passwords.append(create('p','Use 4–32 characters. Changing your password signs you out on every device.'),
      field('Current password',old),field('New password',next),field('Confirm new password',repeat),
      action('Change password',async () => {
        if (!old.value) { old.focus(); throw Error('Enter your current password.'); }
        const length = Array.from(next.value).length;
        if (length < 4 || length > 32) { next.focus(); throw Error('Use 4–32 characters for your new password.'); }
        if (next.value !== repeat.value) { repeat.focus(); throw Error('New passwords must match.'); }
        if (!window.confirm(`Change the password for ${me.username} and sign out on every device?`)) return;
        await request('password',{current:old.value,password:next.value});
        ++page;
        body.replaceChildren(create('p', 'If the desktop still shows your name, close this window and choose Sign out from your account menu.'));
        nav.replaceChildren(); message('Password changed. Sign in again.');
      }));
  }

  async function sponsorships(current) {
    const [result, catalog] = await Promise.all([request('sponsorship-list'), request('business-catalog')]);
    if (!valid() || current !== page) return;
    const {agreements, renewalSponsor} = result;
    async function change(details, confirmation, review) {
      if (!valid() || current !== page || !window.confirm(review)) return;
      const input = new TextEncoder().encode(JSON.stringify([subject, details]));
      const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
      if (!valid() || current !== page) return;
      const key = 'webos:sponsorship:' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
      let reference = pendingSponsorships.get(key);
      try { reference ||= sessionStorage.getItem(key); } catch {}
      reference ||= crypto.randomUUID();
      pendingSponsorships.set(key, reference);
      try { sessionStorage.setItem(key, reference); } catch {}
      function forget() {
        pendingSponsorships.delete(key);
        try { sessionStorage.removeItem(key); } catch {}
      }
      try {
        const receipt = await request('sponsorship-change', {reference, change:details});
        if (receipt.reference !== reference) throw Error('Check the sponsorship before trying again.');
      } catch (error) {
        if ([403, 409, 422].includes(error.status)) forget();
        throw error;
      }
      forget();
      if (current === page && valid()) {
        await openSection('Sponsorships');
        if (page === current + 1 && !status.textContent) message(confirmation);
      }
    }
    const selected = agreements.find(agreement => agreement.id === renewalSponsor);
    const selection = section('Four-hour renewal payer');
    selection.append(create('p', selected ? selected.payer + ' · ' + (selected.canCoverRenewal ? 'Covers the next eligible 200 CC renewal' :
      'Paused. Choose another sponsor or confirm self-payment.') : 'Self-payment from your available CC.'));
    if (selected) selection.append(action('Switch to self-payment', () =>
      change({action:'self-pay'}, 'Your next renewal will use your own available CC.',
        'Use your own available CC instead of ' + selected.payer + ' for the next 200 CC renewal?')));

    const history = section('Sponsorship agreements');
    const states = {offered:'Awaiting acceptance', accepted:'Accepted', ended:'Ended', expired:'Expired', paused:'Paused'};
    for (const agreement of agreements) {
      const card = create('article');
      const services = [];
      if (agreement.renewal) services.push('200 CC per four-hour renewal');
      if (agreement.openingBusiness) services.push('1 CC for the opening statement at ' + agreement.openingBusinessName);
      card.append(create('h4', agreement.forMe ? 'From ' + agreement.payer : 'For ' + agreement.beneficiary),
        create('p', states[agreement.state] + ' · ' + services.join(' · ')),
        create('p', agreement.spent + ' of ' + agreement.cap + ' CC charged · Ends ' + new Date(agreement.expiresAt).toLocaleString()),
        create('p', 'Payer ' + agreement.payer + ' · Authorized by ' + (agreement.signer ?? agreement.payer)));
      const {id} = agreement;
      const terms = agreement.payer + ' covers ' + services.join(' and ') + ' for ' +
        agreement.beneficiary + ' up to ' + agreement.cap + ' CC through ' +
        new Date(agreement.expiresAt).toLocaleString() + '.';
      if (agreement.forMe && agreement.state === 'offered') {
        card.append(action('Accept sponsorship', () => change({action:'accept',agreement:id}, 'Sponsorship accepted.', 'Accept this sponsorship? ' + terms)));
      }
      if (agreement.forMe && agreement.canSelect && agreement.renewal && renewalSponsor !== id) {
        card.append(action('Use for renewals', () => change({action:'select',agreement:id}, 'Renewal sponsor selected.', 'Use this sponsorship for renewals? ' + terms)));
      }
      if (['offered','accepted','paused'].includes(agreement.state)) {
        card.append(action('End sponsorship', () => change({action:'end',agreement:id}, 'Sponsorship ended.', 'End this sponsorship? ' + terms)));
      }
      history.append(card);
    }
    if (!agreements.length) history.append(create('p', 'No sponsorship agreements yet.'));

    function choose(initial, companies) {
      const select = create('select');
      const first = create('option', initial);
      first.value = '';
      select.append(first);
      for (const company of companies) {
        const option = create('option', company.name);
        option.value = company.id;
        select.append(option);
      }
      return select;
    }
    const offer = section('Offer a sponsorship');
    const beneficiary = input('text');
    beneficiary.maxLength = 28;
    const payer = choose('My regular wallet', catalog.companies.filter(company => company.owner));
    const cap = input('text');
    cap.inputMode = 'numeric';
    cap.maxLength = 19;
    const expires = input('datetime-local');
    const renewal = input('checkbox');
    renewal.checked = true;
    const opening = choose('No opening statement', catalog.companies);
    let warning;
    function invalidOffer(control, text) {
      warning = {control, text};
      control.focus();
      throw Error(text);
    }
    offer.addEventListener('input', event => {
      if (!warning || current !== page || !valid()) return;
      const corrected = event.target === warning.control ||
        (warning.control === renewal && event.target === opening);
      if (corrected && status.textContent === warning.text) {
        message('');
        warning = null;
      }
    });
    offer.append(field('Recipient username', beneficiary), field('Payer', payer), field('Spending cap (CC)', cap),
      field('Expires at (local time)', expires), field('Cover four-hour renewals', renewal),
      field('Cover a company opening statement', opening), action('Offer sponsorship', async () => {
        const end = new Date(expires.value);
        if (!Number.isFinite(end.getTime()) || end <= new Date()) {
          invalidOffer(expires, 'Choose a future expiration date and time.');
        }
        const recipient = beneficiary.value.trim();
        const limit = cap.value.trim();
        if (!/^[a-z][a-z0-9]{2,27}$/.test(recipient)) {
          invalidOffer(beneficiary, 'Enter the recipient’s WebOS username using 3–28 lowercase letters or digits, starting with a letter.');
        }
        if (!/^[1-9][0-9]{0,18}$/.test(limit) || BigInt(limit) > 9_000_000_000_000_000_000n) {
          invalidOffer(cap, 'Enter a whole CC cap greater than zero.');
        }
        const services = [];
        if (renewal.checked) services.push('200 CC per four-hour renewal');
        if (opening.value) services.push('1 CC for the opening statement at ' + opening.selectedOptions[0].textContent);
        if (!services.length) {
          invalidOffer(renewal, 'Choose at least one service to cover.');
        }
        const review = 'Offer ' + recipient + ' up to ' + limit + ' CC from ' + payer.selectedOptions[0].textContent +
          ' through ' + end.toLocaleString() + '? ' + services.join(' and ') + '.';
        await change({action:'offer',beneficiary:recipient,cap:limit,
          expiresAt:end.toISOString(),renewal:renewal.checked,
          ...(payer.value ? {payerBusiness:payer.value} : {}), ...(opening.value ? {openingBusiness:opening.value} : {})},
        'Sponsorship offered.', review);
      }));
    body.replaceChildren(create('h2', 'Sponsorships'), selection, history, offer);
  }
  async function loadRenewalStatus(details, current) {
    try {
      const {retained, scheduleState, nextRun, lastRun} = await request('renewal-status');
      if (page !== current) return;
      const time = value => new Date(value * 1000).toLocaleString();
      const states = {
        scheduled: 'Scheduled renewals and cleanup are active.',
        paused: 'Scheduled renewals and cleanup are paused.',
        unavailable: 'The renewal and cleanup schedule is unavailable.',
      };
      const outcomes = {completed: 'completed', 'retry-needed': 'retry needed', failed: 'failed'};
      details.replaceChildren(
        create('p', retained ? 'Your account is kept across resets.' : 'Your account follows the renewal schedule.'),
        create('p', states[scheduleState] ?? states.unavailable),
      );
      if (scheduleState === 'scheduled')
        details.append(create('p', nextRun === null ? 'Next run unavailable.' : 'Next run: ' + time(nextRun)));
      details.append(create('p', lastRun
        ? 'Last run: ' + outcomes[lastRun.outcome] + ' at ' + time(lastRun.finishedAt)
        : 'Last run unavailable.'));
    } catch (error) {
      if (page !== current || !valid()) return;
      details.replaceChildren(create('p', 'Account management status is unavailable.'));
      await reportError(error, current);
    }
  }
  async function loadCreditTiming(box, current) {
    try {
      const context = await host.storage.accountFileContext();
      if (!valid() || !context.valid() || page !== current) return;
      const {accountTiming} = await context.files.request('statement', {resource: 'ledger', limit: 1});
      if (!valid() || !context.valid() || page !== current || !accountTiming) return;
      const time = value => new Date(value * 1000).toLocaleString();
      const paidThrough = accountTiming.retained ? 'Kept across resets' : time(accountTiming.paidThrough);
      const dates = [create('p', 'Paid through: ' + paidThrough)];
      if (accountTiming.scheduleState === 'paused') dates.push(create('p', 'Scheduled renewals and cleanup are paused.'));
      if (accountTiming.scheduleState === 'unavailable') dates.push(create('p', 'The renewal and cleanup schedule is unavailable.'));
      if (accountTiming.estimatedPaidThrough !== undefined) {
        const value = accountTiming.estimatedPaidThrough;
        dates.push(create('p', 'Estimated paid through: ' + (value === null ? 'Beyond year 9999' : time(value))
          + '. Assumes no new paid API usage.'));
      }
      if (accountTiming.nextCleanup !== null) dates.push(create('p', 'Next cleanup: ' + time(accountTiming.nextCleanup)));
      box.firstElementChild.after(...dates);
    } catch {
      if (valid() && page === current) box.append(create('p', 'Credit timing is unavailable.'));
    }
  }
  function manage(current) {
    body.replaceChildren(create('h2','Manage users'));
    const search = input('search');
    const results = create('ul');
    const detail = create('section');
    let selection = 0;
    function clearSelection() {
      ++selection;
      detail.replaceChildren();
      results.replaceChildren();
      message('');
    }
    search.addEventListener('input',clearSelection);
    async function find() {
      clearSelection();
      const query=search.value.trim();
      if (!query || query.length>28) {
        message('Enter part of a username (1–28 characters).');
        search.focus();
        return;
      }
      const id=selection;
      const {users} = await request('search',{query});
      if (page!==current || id!==selection) return;
      for (const u of users) {
        const li = create('li');
        li.append(action(u.username,async () => {
          const key=++selection;
          detail.replaceChildren();
          const user=await request('inspect',{target:u.subject});
          if (page===current && key===selection) render(user,key);
        }));
        results.append(li);
      }
      message(users.length ? '' : 'No matching users.');
    }
    const submit=action('Search',find);
    search.addEventListener('keydown',e=>{if(e.key==='Enter') submit.click();});
    body.append(field('Find by username',search),submit,results,detail);
    search.focus();
    function render(user,key) {
      const focused = root.activeElement;
      const focusControl = detail.contains(focused) ? focused.dataset.accountControl : null;
      detail.replaceChildren(create('h3',user.username));
      const can = p=>me.permissions.includes(p);
      const target=user.subject;
      const self=target===subject;
      if (self) detail.append(create('p','Use My account to change your password. Your sign-in and retention settings are protected here.'));
      const updated = data=>{if(page===current && selection===key) render(data,key);};
      function toggle(title, value, permission, op, fields={}) {
        const check=input('checkbox');
        check.checked=value;
        check.disabled=!can(permission) || (self && op!=='mail');
        check.dataset.accountControl=fields.setting ?? op;
        let saving=false;
        check.addEventListener('click', event => { if (saving) event.preventDefault(); });
        check.addEventListener('change',async () => {
          const enabled=check.checked;
          if (op==='retention' && !enabled && !window.confirm(`Allow ${user.username} to follow the scheduled renewal and cleanup policy?`)) {
            check.checked=true;return;
          }
          if (op==='suspend' && enabled && !window.confirm(`Suspend sign-in for ${user.username} and revoke all their sessions?`)) {
            check.checked=false;return;
          }
          if (op==='mail' && fields.setting!=='send_local' &&
              !window.confirm(`${enabled ? 'Enable' : 'Disable'} “${mailSettings[fields.setting]}” for ${user.username}?`)) {
            check.checked=value;return;
          }
          // Keep the checkbox focusable while the server processes the change.
          saving=true;
          check.setAttribute('aria-disabled','true');
          try {
            const result = await request(op, {target, enabled, ...fields});
            if (page!==current || selection!==key) return;
            updated(result);
            if (op !== 'mail') message('Setting saved.');
            else if (result.mailState === 'applied') message('Mail server settings verified.');
            else message('Mail setting saved. Waiting for the mail server to confirm it.');
          }
          catch (error) {
            check.checked = value;
            if (selection === key) await reportError(error, current);
          }
          finally {
            saving=false;
            check.removeAttribute('aria-disabled');
          }
        });
        const label=create('label');
        label.className='toggle';
        label.append(check,doc.createTextNode(title));detail.append(label);
      }
      toggle('Suspend sign-in',user.suspended,'users.suspend','suspend');
      toggle('Keep across resets',user.retained,'retention.manage','retention');
      if (!self && can('users.reset')) {
        const recovery=create('div');
        const reset = action('Issue password reset code',async () => {
          if (!window.confirm(`Issue a password reset code for ${user.username}? This will invalidate any earlier code.`)) return;
          recovery.replaceChildren();
          const result=await request('issue-reset',{target});
          if (selection!==key || page!==current) return;
          const output=create('output',result.code);
          const link=create('a','Password reset page');
          link.href='/api/accounts/reset';link.target='_blank';link.rel='noopener noreferrer';
          recovery.replaceChildren(create('p','Share this one-time code privately. It expires in 15 minutes.'),output,link);
        });
        reset.dataset.accountControl='reset-code';
        reset.disabled=user.suspended;
        detail.append(reset,recovery);
        if (user.suspended) detail.append(create('p','Restore sign-in before issuing a reset code.'));
      }
      const mailStatus = {
        applied: 'Verified on the mail server.',
        pending: 'Updating the mail server. The last confirmed settings are shown below.',
        unprovisioned: 'This account is waiting for a mailbox.',
      };
      detail.append(create('h3','Mail settings'),
        create('p', mailStatus[user.mailState] || 'The mail operator applies these requests.'));
      for (const [setting,title] of Object.entries(mailSettings)) {
        const effective = Array.isArray(user.effectiveMail)
          ? title + (user.effectiveMail.includes(setting) ? ' (server on)' : ' (server off)')
          : title;
        toggle(effective,user.requestedMail.includes(setting),'mail.manage','mail',{setting});
      }
      if (focusControl) {
        detail.querySelector(`[data-account-control="${focusControl}"]`)?.focus({preventScroll:true});
      }
    }
  }
  const unregister = (subject ? host.commands : null)?.register({
    id:'list-account-sections',
    description:'List the Account Management tabs available to the signed-in user.',
    parameters:{}
  }, async args => {
    if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length) {
      throw TypeError('List account sections takes no arguments.');
    }
    // Use the same server grant check as My account. Never expose the profile.
    return {sections:sections(await request('self'))};
  });
  if (subject) void openSection('My account');
  else message('Sign in to use Account Management.');
  return {element,dispose(){closed=true;page++;unregister?.();root.replaceChildren();}};
}
