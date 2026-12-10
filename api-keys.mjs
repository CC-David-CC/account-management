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
  keys.append(labelField, action('Create key', async () => {
    const result = await request('create-key', {label: label.value});
    if (!open()) return;
    label.value = '';
    const secret = create('input');
    secret.type = 'text';
    secret.readOnly = true;
    secret.setAttribute('aria-label', 'New API key');
    secret.value = result.secret;
    reveal.replaceChildren(create('p', 'Copy this key now. You can reveal it only here.'), secret,
      action('Copy API key', () => navigator.clipboard.writeText(secret.value)),
      action('Hide key', () => reveal.replaceChildren()));
    secret.select();
    await refreshKeys();
  }), reveal);
  const keyList = create('ul');
  keys.append(keyList);

  async function refreshKeys() {
    const {keys: rows} = await request('list-keys');
    if (!open()) return;
    keyList.replaceChildren(...rows.map(row => {
      const item = create('li', row.label + ' · ' + row.prefix + '…');
      if (row.revoked_at) item.append(' · Revoked');
      else item.append(' ', action('Revoke', async () => {
        if (!body.ownerDocument.defaultView.confirm('Revoke this API key?')) return;
        await request('revoke-key', {id: row.id});
        await refreshKeys();
      }));
      return item;
    }));
  }

  const usage = create('section');
  usage.append(create('h3', 'Request history'));
  const history = create('div');
  const detail = create('section');
  const next = create('div');
  usage.append(action('Delete all transcripts', async () => {
    if (!body.ownerDocument.defaultView.confirm('Permanently delete all API request and reply text? Usage totals will remain.')) return;
    await request('delete-transcripts');
    await refreshHistory();
  }), history, next, detail);
  body.append(keys, usage);

  async function refreshHistory(before) {
    const {requests, next: cursor} = await request('list-requests', before ? {before} : {});
    if (!open()) return;
    history.replaceChildren();
    detail.replaceChildren();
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
          const result = await request('get-transcript', {id: item.id});
          if (!open()) return;
          detail.replaceChildren(create('h4', 'Transcript · ' + item.id));
          const messages = [...result.messages, ...(result.response?.choices.map(c => c.message) ?? [])];
          for (const message of messages) detail.append(create('h5', message.role), create('pre', message.content));
          detail.scrollIntoView({block: 'nearest'});
        }), action('Delete transcript', async () => {
          if (!body.ownerDocument.defaultView.confirm('Permanently delete this transcript?')) return;
          await request('delete-transcript', {id: item.id});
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
