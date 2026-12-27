// No billing mutations are exposed through the app command registry.
const decisions = {
  dispute:'Dispute charge', partial:'Partial refund', reverse:'Refund in full', uphold:'Uphold charge',
  highest_input_v1:'Assess unknown input at highest rate', waive_v1:'Waive charge',
};
const past = {dispute:'Dispute opened', partial:'Partial refund issued', reverse:'Refund issued', uphold:'Charge upheld',
  highest_input_v1:'Charge assessed', waive_v1:'Charge waived'};
const cc = value => BigInt(value).toLocaleString() + ' CC';
const when = seconds => new Date(seconds*1000).toLocaleString();
function state(row) {
  if (row.refunded) return 'Refunded';
  if (row.contested) return 'Disputed';
  if (BigInt(row.refundedAmount ?? 0)>0n) return 'Partially refunded';
  if (row.resolution === 'uphold') return 'Upheld';
  if (row.policy) return row.policy === 'waive_v1' ? 'Waived' : 'Assessed';
  return row.aged ? 'Held over 30 min' : {held:'Reserved',posted:'Charged',released:'Released'}[row.status];
}

export async function billingReview({body, create, action, field, request, active, review}) {
  const title = review ? 'Billing review' : 'Billing';
  let version = 0;
  const current = id => active() && id === version;
  const send = (method, fields) => request('billing-review', {review:{
    scope:review ? 'review' : 'mine', method, ...fields,
  }});
  function show(...nodes) {
    body.replaceChildren(create('h2',title), ...nodes);
    body.scrollTop = 0;
  }
  function container(name, ...nodes) {
    const div = create('div');
    div.className = 'billing-' + name;
    div.append(...nodes);
    return div;
  }
  function menu(values) {
    const select = create('select');
    for (const [value, text] of values) {
      const option = create('option',text);
      option.value = value;
      select.append(option);
    }
    return select;
  }
  function facts(object) {
    const list = create('dl');
    list.className = 'billing-facts';
    for (const [label, value] of Object.entries(object)) {
      if (value != null) list.append(create('dt',label), create('dd',String(value)));
    }
    return list;
  }
  const queue = menu([['all','All entries'],['attention','Needs attention'],['held','Reservations'],
    ['posted','Charges'],['disputes','Disputes'],['decisions','Decisions and refunds']]);
  if (review) queue.value = 'attention';
  const service = menu([['','All services'], ...['Inference','Compute','Checkpoint transfer','Mail',
    'Business','Renewal','Other'].map(value => [value,value])]);
  const search = create('input');
  search.type = 'search';
  search.placeholder = review ? 'Bill, reference or username' : 'Bill or reference';
  search.maxLength = 200;
  const refresh = action('Search', () => list([]));
  search.addEventListener('keydown', e => { if (e.key === 'Enter') refresh.click(); });
  for (const control of [service,queue]) control.addEventListener('change',() => refresh.click());
  const controls = container('filters',field('Show',queue),field('Service',service),
    field('Exact match',search),refresh);
  async function list(pages) {
    const id = ++version;
    const {items} = await send('list',{queue:queue.value,service:service.value || null,
      search:search.value.trim(), before:pages.at(-1) ?? null});
    if (!current(id)) return;
    const entries = container('entries');
    const explanation = queue.value === 'attention' ?
      'Reservations older than 30 minutes, open disputes and late evidence appear here. Long jobs may still be running.' :
      'A reservation temporarily sets credits aside. A released reservation costs nothing. A separate charge shows what you paid.';
    show(controls,create('p',explanation),entries);
    if (!items.length) entries.append(create('p',queue.value === 'attention' ? 'Nothing needs attention for these filters.' : 'No matching entries.'));
    for (const row of items.slice(0,25)) {
      const button = action('',() => detail(row.bill,pages));
      button.append(container('summary',create('strong',row.service),create('span',state(row)),
        create('strong',cc(row.net ?? row.amount))), create('small',
          ['#'+row.bill,row.customer,when(row.created_at),row.late && 'Late evidence'].filter(Boolean).join(' · ')));
      entries.append(button);
    }
    if (pages.length) body.append(action('Newer',() => list(pages.slice(0,-1))));
    if (items.length > 25) body.append(action('Older',() => list([...pages,items[24].bill])));
  }
  async function detail(bill,pages,saved=false) {
    const id = ++version;
    const item = await send('detail',{bill});
    if (!current(id)) return;
    const panel = create('section');
    show(action('Back to list',() => list(pages)),panel);
    if (saved) panel.append(create('p','Saved. The history below includes this decision.'));
    panel.append(create('h3',item.service+' · #'+bill),facts({
      Status:state(item),Account:item.customer, [item.status==='posted'?'Original charge':'Reservation']:cc(item.amount),
      'Total refunded':item.status==='posted' ? cc(item.refundedAmount ?? (item.refunded ? item.amount : 0)) : null,
      'Net charge':item.status==='posted' ? cc(item.net ?? item.amount) : null,
      'Available to refund':item.reverse ? cc(item.net ?? item.amount) : null,
      Reference:item.reference,
      Created:when(item.created_at),Finished:item.finished_at && when(item.finished_at), ...item.evidence,
    }));
    if (item.policy==='highest_input_v1') panel.append(create('p',
      'Some input tokens had no verified cache category. An operator priced only those tokens at the highest input rate for this tariff. The other tokens kept their measured categories.'));
    if (item.policy==='waive_v1') panel.append(create('p','An operator waived this charge. The full reservation was released.'));
    if (item.status==='held') panel.append(create('p','These credits are reserved. The final charge is still pending.'));
    if (item.late) panel.append(create('p','New evidence arrived after assessment. The original bill is unchanged.'));
    if (item.legacyOperator) panel.append(create('p','Earlier database operator · '+item.legacyOperator));
    if (item.history.length) panel.append(create('h3','History'));
    for (const event of item.history) panel.append(container('event',
      create('strong',past[event.action]+(['partial','reverse'].includes(event.action) ? ' · '+cc(event.amount) : '')),
      create('small',[event.posting && 'Ledger #'+event.posting,event.operator,new Date(event.time).toLocaleString()].filter(Boolean).join(' · ')),
      create('p',event.reason)));
    const labels = {...decisions};
    if (BigInt(item.refundedAmount ?? 0)>0n) labels.reverse = 'Refund remaining balance';
    const options = Object.entries(labels).filter(([key]) => item[key.endsWith('_v1')?'assess':key]);
    if (!options.length) return;
    const editor = create('section');
    const decision = menu([['','Choose an action'],...options]);
    if (!review) decision.value = 'dispute';
    const amount = create('input');
    amount.inputMode = 'numeric';
    amount.maxLength = 19;
    const amountField = field('Refund amount in whole CC',amount);
    amountField.hidden = true;
    const reason = create('input');
    reason.maxLength = 240;
    const preview = container('preview');
    const invalidate = () => {preview.replaceChildren();};
    reason.addEventListener('input',invalidate);
    amount.addEventListener('input',invalidate);
    decision.addEventListener('change',() => {
      invalidate();
      amountField.hidden = decision.value!=='partial';
      if (!amountField.hidden) amount.focus();
    });
    let confirming = false;
    const check = action('Preview',async () => {
      if (!current(id) || confirming) return;
      invalidate();
      if (!decision.value || reason.value.trim().length < 8) throw Error('Choose an action and enter at least 8 characters.');
      const fields = {bill,choice:decision.value,reason:reason.value.trim(),token:crypto.randomUUID()};
      if (fields.choice==='partial') {
        if (!/^[1-9][0-9]{0,18}$/.test(amount.value) || BigInt(amount.value)>=BigInt(item.net))
          throw Error('Enter a whole amount from 1 to '+cc(BigInt(item.net)-1n)+'.');
        fields.refundAmount = amount.value;
      }
      const quote = await send('preview',fields);
      if (fields.choice==='partial' && fields.refundAmount!==amount.value) return;
      if (!current(id) || fields.reason!==reason.value.trim() || fields.choice!==decision.value) return;
      const effect = ['partial','reverse'].includes(quote.choice) ?
        'Return '+cc(quote.amount)+' to the original wallets. The new net charge will be '+cc(quote.net ?? 0)+'.' :
        quote.returned != null ? 'Charge '+cc(quote.amount)+' and release '+cc(quote.returned)+'.' :
        'No credits will move.';
      const confirm = action('Confirm '+labels[fields.choice].toLowerCase(),async () => {
        if (!current(id) || !preview.contains(confirm) || confirming) return;
        confirming = amount.disabled = reason.disabled = decision.disabled = check.disabled = true;
        try {
          await send('confirm',{...fields,digest:quote.digest});
          if (current(id)) await detail(bill,pages,true);
        } finally {
          confirming = amount.disabled = reason.disabled = decision.disabled = check.disabled = false;
        }
      });
      preview.append(create('h3',labels[fields.choice]),create('p',effect),create('p',fields.reason));
      if (quote.wallets) preview.append(facts({
        'Regular credits':cc(quote.wallets.regular ?? 0),
        'Trial credits':cc(quote.wallets.trial ?? 0),
        'Total refunded after confirmation':cc(BigInt(quote.refundedAmount)+BigInt(quote.amount)),
      }));
      if (quote.counts) preview.append(facts(Object.fromEntries(Object.entries(quote.counts).map(([k,n]) =>
        [k.replaceAll('_',' '),n+' tokens · '+(quote.rates[k]??0)+' CC per 1,000']))));
      preview.append(confirm);
      confirm.focus();
    });
    editor.append(create('h3',review?'Review decision':'Question this charge'),field('Action',decision),amountField,
      field(review?'Explanation visible to the customer':'Reason for the dispute',reason),
      create('small','8 to 240 characters. Leave out passwords, keys and private content.'),check,preview);
    body.append(editor);
  }
  await list([]);
}
