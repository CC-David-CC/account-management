export async function renderApiKeys({body, create, action, open, request}) {
  body.replaceChildren(create('h2', 'API keys'));
  const docs = create('p', 'OpenAI-compatible base URL ');
  const prices = create('a', 'Worker prices and speeds');
  prices.href = 'https://github.com/CC-David-CC/WebOS/blob/webos/public-inference-api/deploy/INFERENCE-PRICING.md';
  prices.target = '_blank';
  prices.rel = 'noopener noreferrer';
  docs.append(create('code', 'https://api.ksu.codes/v1'),
    '. You pay for measured token use on the worker that answers. The API reserves the maximum cost up front and releases unused credit. No transfer fee. ',
    prices);
  body.append(docs);

  const keys = create('section');
  keys.append(create('h3', 'Manage keys'));
  const label = create('input');
  label.type = 'text';
  label.maxLength = 80;
  const labelField = create('label', 'Key label ');
  labelField.append(label);
  const reveal = create('div');
  reveal.setAttribute('role', 'status');
  function hideKey() {
    reveal.replaceChildren();
    label.focus();
  }
  let keyRevision = 0;
  keys.append(labelField, action('Create key', async () => {
    if (!open()) return;
    if (reveal.childElementCount) {
      reveal.querySelector('input').focus();
      throw Error('Copy the displayed key if you need it, then hide it before creating another.');
    }
    const name = label.value.trim();
    if (!name) { label.focus(); throw Error('Enter a key label.'); }
    const review = 'Create API key “' + name + '”? Anyone with this key can spend your CC.';
    if (!body.ownerDocument.defaultView.confirm(review)) return;
    const result = await request('create-key', {label:name});
    if (!open()) return;
    if (label.value.trim() === name) label.value = '';
    const secret = create('input');
    secret.type = 'text';
    secret.readOnly = true;
    secret.setAttribute('aria-label', 'New API key');
    secret.value = result.secret;
    reveal.replaceChildren(create('p', 'Copy this key now. You can reveal it only here.'), secret,
      action('Copy API key', () => navigator.clipboard.writeText(secret.value)),
      action('Hide key', hideKey));
    secret.select();
    await refreshKeys();
  }), reveal);
  const keyList = create('ul');
  keys.append(keyList);

  async function refreshKeys() {
    const current = ++keyRevision;
    const {keys: rows} = await request('list-keys');
    if (!open() || current !== keyRevision) return;
    keyList.replaceChildren(...rows.map(row => {
      const item = create('li', row.label + ' · ' + row.prefix + '…');
      if (row.revoked_at) item.append(' · Revoked');
      else item.append(' ', action('Revoke', async () => {
        const review = 'Revoke API key “' + row.label + '” (' + row.prefix + '…)? Apps using it will stop working.';
        if (!open() || !body.ownerDocument.defaultView.confirm(review)) return;
        await request('revoke-key', {id: row.id});
        if (!open()) return;
        if (reveal.querySelector('input')?.value.startsWith(row.prefix)) reveal.replaceChildren();
        item.replaceChildren(row.label + ' · ' + row.prefix + '… · Revoked');
        label.focus();
        await refreshKeys();
      }));
      return item;
    }));
  }

  let historyRevision = 0;
  let transcriptRevision = 0;
  function clearTranscript() {
    ++transcriptRevision;
    detail.replaceChildren();
  }
  const usage = create('section');
  usage.append(create('h3', 'Request history'));
  const history = create('div');
  const detail = create('section');
  const next = create('div');
  usage.append(action('Delete all transcripts', async () => {
    if (!body.ownerDocument.defaultView.confirm('Permanently delete all API request and reply text? Usage totals will remain.')) return;
    await request('delete-transcripts');
    if (!open()) return;
    clearTranscript();
    history.querySelectorAll('button').forEach(control => control.remove());
    await refreshHistory();
  }), history, next, detail);
  body.append(keys, usage);

  async function refreshHistory(before) {
    const current = ++historyRevision;
    const {requests, next: cursor} = await request('list-requests', before ? {before} : {});
    if (!open() || current !== historyRevision) return;
    history.replaceChildren();
    clearTranscript();
    next.replaceChildren();
    if (!requests.length) history.append(create('p', 'No requests on this page.'));
    for (const item of requests) {
      const row = create('article');
      row.append(create('p', [
        new Date(item.started_at).toLocaleString(), item.key_label, item.served_model && item.served_model !== item.model
          ? item.model + ' → ' + item.served_model : item.model, item.status,
        item.cc + ' CC'
      ].join(' · ')));
      row.append(create('p',
        `Input ${item.input_messages} messages, ${item.input_chars} characters, ${item.input_tokens ?? 'unknown'} tokens. ` +
        `Output ${item.output_messages} messages, ${item.output_chars} characters, ${item.output_tokens ?? 'unknown'} tokens.`));
      row.append(create('code', item.id));
      if (item.transcript) {
        row.append(action('View transcript', async () => {
          clearTranscript();
          const revision = transcriptRevision;
          const result = await request('get-transcript', {id: item.id});
          if (!open() || revision !== transcriptRevision || !history.contains(row)) return;
          detail.replaceChildren(create('h4', 'Transcript · ' + item.id));
          const messages = [...result.messages, ...(result.response?.choices.map(c => c.message) ?? [])];
          for (const message of messages) detail.append(create('h5', message.role), create('pre', message.content));
          detail.append(action('Hide transcript', () => {
            clearTranscript();
            row.querySelector('button')?.focus();
          }));
          detail.scrollIntoView({block: 'nearest'});
        }), action('Delete transcript', async () => {
          const review = 'Permanently delete transcript ' + item.id + '? Usage totals will remain.';
          if (!body.ownerDocument.defaultView.confirm(review)) return;
          await request('delete-transcript', {id: item.id});
          if (!open()) return;
          clearTranscript();
          row.querySelectorAll('button').forEach(control => control.remove());
          await refreshHistory(before);
        }));
      }
      history.append(row);
    }
    if (before) next.append(action('Newest requests', () => refreshHistory()));
    if (cursor) next.append(action('Older requests', () => refreshHistory(cursor)));
  }

  await Promise.all([refreshKeys(), refreshHistory()]);
}
