const dutyLabels = {manage:'Manager', work:'Worker', bookkeep:'Bookkeeper', pay:'Payer', review:'Reviewer'};
const relationshipLabels = {employee:'Employee', customer:'Customer', supplier:'Supplier', resident:'Resident'};
export const directoryTitles = {people:'People and affiliations', crm:'Customers and suppliers', hiring:'Staff register'};

export function businessWorkspaces({body, create, button, field, request, message, valid, subject, username,
  destination='management', openPersonal}) {
  let sequence = 0, clearOpening;
  const managing=destination==='management';
  const directory=Object.hasOwn(directoryTitles,destination);
  const title=directory?directoryTitles[destination]:managing?'My businesses':destination==='accounting'?'Company books':'Company statements';
  function input(type, label, size) {
    const node = create('input');
    node.type = type;
    if (size) node.maxLength = size;
    return [field(label, node), node];
  }
  function select(label, entries) {
    const node = create('select');
    for (const [value, caption] of entries) {
      const option = create('option', caption); option.value = value; node.append(option);
    }
    return [field(label, node), node];
  }
  function card(title) {
    const element = create('section'); element.append(create('h3', title)); return element;
  }
  function facts(entries) {
    const list = create('dl');
    for (const [label, value] of entries) list.append(create('dt', label), create('dd', value));
    return list;
  }
  const showDate = value => new Date(value).toLocaleString();
  function renderHandover(p, packet) {
    p.append(facts([
      ['Outgoing signer',packet.outgoingName],['Incoming steward',packet.incomingName],
      ['Represented business',packet.business],['Records delivery',packet.title],
      ['Delivery reference',packet.delivery],['Manifest SHA-256',packet.manifestSHA256],
    ]));
    const files=create('ul');
    for (const item of packet.files) files.append(create('li',item.name));
    p.append(files);
    if (packet.acceptedAt) p.append(create('p','Ownership accepted '+showDate(packet.acceptedAt)));
    if (packet.balances) {
      const cc=value=>BigInt(value).toLocaleString()+' CC';
      p.append(facts([['Accounting book',packet.balances.book],['Wallet ID at handover',packet.balances.wallet],
        ['Regular balance at handover',cc(packet.balances.regular)],['Held at handover',cc(packet.balances.held)],
        ['Available at handover',cc(packet.balances.available)],['Trial balance at handover',cc(packet.balances.trial)]]));
    }
  }
  const task = (operation, data={}) => request('business-'+operation, data);
  // Retain only a digest and reference while a confirmation is outstanding.
  // Re-entering the same action after a lost response reopens its receipt.
  const pending = new Map();
  async function change(business, details, stillCurrent) {
    const bytes = new TextEncoder().encode(JSON.stringify([subject, business, details]));
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map(b => b.toString(16).padStart(2,'0')).join('');
    // The draft can change while its idempotency key is being computed.
    if (stillCurrent && !stillCurrent()) return null;
    const key = 'webos:business-action:'+digest;
    let id = pending.get(key);
    try { id ||= sessionStorage.getItem(key); } catch {}
    id ||= crypto.randomUUID();
    pending.set(key, id);
    try { sessionStorage.setItem(key, id); } catch {}
    function forget() {
      pending.delete(key); try { sessionStorage.removeItem(key); } catch {}
    }
    let result;
    try { result = await task('change', {business:business ?? id, reference:id, change:details}); }
    catch (error) {
      if ([400,403,404,409,422].includes(error.status)) forget();
      throw error;
    }
    if (result.reference !== id || result.business !== (business ?? id)) throw Error('The business action could not be confirmed.');
    forget();
    return result;
  }
  async function personal() {
    clearOpening?.();
    await task('select',{business:null});
    if (openPersonal) openPersonal(); else await home();
  }
  const fold = text => text.trim().normalize().toLowerCase();
  function businessFilter(rows) {
    const [label, query] = input('search','Filter businesses by name or reference',120);
    query.autocomplete = 'off';
    query.spellcheck = false;
    const clear = create('button','Clear filter');
    clear.type = 'button';
    const result = create('span');
    result.setAttribute('aria-live','polite');
    result.setAttribute('aria-atomic','true');
    const controls = create('div'), choices = create('div');
    controls.className = 'business-filter';
    choices.className = 'business-choices';
    controls.append(label,clear,result);
    for (const row of rows) choices.append(row.open);
    body.append(controls,choices);
    function update() {
      if (!valid()) return;
      const term = fold(query.value);
      let count = 0;
      for (const row of rows) {
        const match = row.name.includes(term) || row.reference.includes(term);
        row.open.hidden = !match;
        if (match) count++;
      }
      clear.disabled = !query.value;
      result.textContent = count ? count+' of '+rows.length+' businesses' : 'No matches.';
    }
    function reset() {
      query.value = '';
      update();
      query.focus();
    }
    clear.addEventListener('click',reset);
    query.addEventListener('input',update);
    query.addEventListener('keydown',event => {
      if (event.isComposing || event.key !== 'Escape' || !query.value) return;
      event.preventDefault();
      event.stopPropagation();
      reset();
    });
    update();
  }
  async function home(openSelected=false) {
    clearOpening?.();
    const current = ++sequence;
    const catalog = await task('catalog');
    if (!valid() || current !== sequence) return;
    const chosen = catalog.companies.find(c => c.id === catalog.active);
    if (openSelected && chosen && (directory || chosen.canKeepBooks)) return detail(chosen.id);
    body.replaceChildren(create('h2',title));
    const eligible = managing || directory ? catalog.companies : catalog.companies.filter(c=>c.canKeepBooks);
    const counts = new Map();
    for (const company of eligible) {
      const name = fold(company.name);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    // Keep quick access for distinct embedded choices and single-business lists.
    const searchable = eligible.length > 1 && (managing || counts.size < eligible.length);
    const caption = c => counts.get(fold(c.name)) > 1 ? c.name+' · '+c.id : c.name;
    body.append(create('p','Acting for '+(chosen ? caption(chosen) : username)));
    if (!managing && searchable) body.append(create('p','Opening a business makes it active. Check the reference when names match.'));
    if (!directory && (chosen || !managing)) body.append(button(managing?'Use personal account':destination==='accounting'?'Open my personal book':'Open my personal records',personal));
    const rows = [];
    for (const company of eligible) {
      const open = button('Open '+caption(company), () => {
        if (valid() && !open.hidden && body.contains(open)) return detail(company.id);
      });
      if (searchable) rows.push({open, name:fold(company.name), reference:fold(company.id)});
      else body.append(open);
    }
    if (searchable) businessFilter(rows);
    if (managing && catalog.existingTeams?.length) {
      const teams=card('Team projects');
      for (const team of catalog.existingTeams) teams.append(create('p',team.name+' · '+(team.role==='manager'?'Manager':'Worker')));
      teams.append(create('p','Open Team projects in the app that holds the work.'));body.append(teams);
    }
    const open = card('Open by reference');
    const [referenceLabel,reference] = input('text','Business reference',36);
    open.append(referenceLabel,button('Open business',() => detail(reference.value.trim())));
    body.append(open);
    if (!managing) return;
    if (catalog.invitations.length) {
      const invites = card('Invitations');
      for (const row of catalog.invitations) {
        const section = create('section');
        const title = row.kind === 'appointment' ? dutyLabels[row.assignment]+' · '+row.scope :
          row.kind === 'affiliation' ? relationshipLabels[row.assignment] :
          row.kind === 'successor' ? 'Succeed the current owner' : 'Accept ownership';
        section.append(create('h4',row.name),create('p',title+' · Offered by '+row.inviter));
        const answer = async accept => {
          await change(row.business,{action:'answer',invitation:row.id,accept}); await home();
          message(accept?'Invitation accepted.':'Invitation declined.');
        };
        if (row.handover) {
          const review=create('details');
          review.append(create('summary','Review handover'));
          renderHandover(review,row.handover);
          if (row.handover.documentsAcceptedAt) {
            review.append(button('Accept handover and take ownership',() => answer(true)));
          } else {
            review.append(create('p','Accept and review the originals in Records before taking ownership.'),
              button('Check Records delivery',() => home()));
          }
          section.append(review);
        } else section.append(button('Accept invitation', () => answer(true)));
        section.append(button('Decline invitation', () => answer(false)));
        invites.append(section);
      }
      body.append(invites);
    }
    if (catalog.eligible) {
      const newBusiness = card('Register a business');
      const [nameLabel,name] = input('text','Business name',120);
      const [modeLabel,mode] = select('Ownership',[['own','I own this business'],['client','I am setting this up for a client']]);
      const [targetLabel,target] = input('text','Client username',28); targetLabel.hidden = true;
      mode.addEventListener('change',() => { targetLabel.hidden=mode.value!=='client'; });
      newBusiness.append(nameLabel,modeLabel,targetLabel,button('Create business',async () => {
        const details = {action:'create',name:name.value.trim()};
        if (mode.value==='client') details.client=target.value.trim().toLowerCase();
        const result=await change(null,details);
        if (details.client) { await home(); message('Ownership invitation sent to '+details.client+'.'); }
        else { await detail(result.business); message('Business registered.'); }
      }));
      body.append(newBusiness);
    }
  }
  function addInvites(panel, company) {
    const mine=company.appointments.filter(a=>a.person===subject && !a.until);
    function may(scope,duty) {
      return company.isOwner || mine.some(a=>a.duty===duty && (a.scope===company.business || a.scope===scope));
    }
    const scopes=company.scopes.filter(s=>may(s.id,'manage')).map(s=>[s.id,s.name]);
    const invite=card('Offer an appointment or relationship');
    const [personLabel,person]=input('text','Recipient username',28);
    const kinds=[['appointment','Operating appointment']];
    if (may(company.business,'manage')) kinds.push(['affiliation','Relationship']);
    if (company.isOwner) kinds.push(['ownership','Add a co-owner'],['successor','Transfer my ownership and end my duties']);
    const [kindLabel,kind]=select('Invitation type',kinds);
    const [scopeLabel,scope]=select('Scope',scopes);
    const [dutyLabel,duty]=select('Operating duty',[]);
    function updateDuties() {
      const previous=duty.value;
      duty.replaceChildren();
      for (const [value,caption] of Object.entries(dutyLabels)) {
        if (!may(scope.value,value)) continue;
        const option=create('option',caption);option.value=value;duty.append(option);
      }
      if (Array.from(duty.options).some(option=>option.value===previous)) duty.value=previous;
    }
    scope.addEventListener('change',updateDuties);updateDuties();
    const [relationshipLabel,relationship]=select('Relationship',Object.entries(relationshipLabels));
    const [deliveryLabel,delivery]=input('text','Handover delivery reference',36);
    const handover=create('div');
    handover.append(create('p','Send the mandate, asset and key register, balances, and open obligations to the successor in Records. Paste the reference from its delivery receipt.'),deliveryLabel);
    const update = () => {
      scopeLabel.hidden=dutyLabel.hidden=kind.value!=='appointment';
      relationshipLabel.hidden=kind.value!=='affiliation';
      handover.hidden=kind.value!=='successor'||!company.handoverAvailable;
    };
    kind.addEventListener('change',update);update();
    invite.append(personLabel,kindLabel,scopeLabel,dutyLabel,relationshipLabel,handover,button('Send invitation',async () => {
      const details={action:'invite',recipient:person.value.trim().toLowerCase(),kind:kind.value};
      if (kind.value==='appointment') Object.assign(details,{scope:scope.value,assignment:duty.value});
      if (kind.value==='affiliation') details.assignment=relationship.value;
      if (!handover.hidden) {
        details.handoverDelivery=delivery.value.trim();
        if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(details.handoverDelivery)) {
          throw Error('Enter the handover delivery reference shown in Records.');
        }
      }
      const result=await change(company.business,details);
      message('Invitation sent. Reference '+result.reference);person.value='';delivery.value='';
    }));
    panel.append(invite);
  }
  function renderOpening(panel, company) {
    const statement=company.statement;
    if (statement) {
      const section=card('Opening statement');
      section.append(facts([['Book owner',company.name],['Home currency',statement.currency],['Local calendar',statement.calendar],
        ['Effective date',statement.effective],['Entered by',statement.enteredName ?? statement.enteredBy],['Entered at',showDate(statement.enteredAt)]]));
      const lines=create('table');
      for (const item of statement.lines) {
        const row=create('tr'),account=create('th',item.account);
        account.scope='row';row.append(account,create('td',item.amount+' '+statement.currency));lines.append(row);
      }
      section.append(lines);
      if (statement.charge) {
        const charge=statement.charge;
        section.append(create('h4','Service receipt'),facts([['Acting for',company.name],['Charged to',
          charge.payerName ?? (charge.payer===subject?username:charge.payer==='party:'+company.business?company.name:charge.payer)],
          ['Posted charge',charge.price+' '+charge.funding+' CC'],['Reference',charge.reference]]));
      }
      panel.append(section);return;
    }
    const section=card('Open the company book');
    const [currencyLabel,currency]=input('text','Home currency',3);currency.placeholder='EUR';
    const [calendarLabel,calendar]=input('text','Local calendar',80);calendar.placeholder='Gregorian';
    const [effectiveLabel,effective]=input('date','Effective date');
    const rows=create('div'),lines=[];
    function appendLine() {
      const number=lines.length+1, row=create('div');
      const [accountLabel,account]=input('text','Account '+number,120);
      const [valueLabel,value]=input('text','Signed amount '+number,24);value.inputMode='decimal';
      row.append(accountLabel,valueLabel);rows.append(row);lines.push({account,value});
    }
    appendLine();appendLine();
    const payers=[['','Choose a payer']];
    if (company.appointments.some(a=>!a.until && a.person===subject && a.scope===company.business && a.duty==='pay')) payers.push(['party:'+company.business,company.name+' regular wallet']);
    payers.push([subject,'My own available CC']);
    for (const sponsor of company.openingSponsors ?? []) payers.push(['sponsor:'+sponsor.id,sponsor.payer+' sponsorship']);
    const [payerLabel,payer]=select('Charged to',payers);
    const quote=create('div');
    const business=company.business, companyName=company.name;
    let revision=0, posting=false, posted=false;
    const clear=()=>{revision++;quote.replaceChildren();};
    clearOpening=clear;
    const active=()=>valid() && panel.contains(section) && company.business===business && company.name===companyName;
    const values=()=>JSON.stringify([currency.value,calendar.value,effective.value,payer.value,
      lines.map(({account,value})=>[account.value,value.value])]);
    const review=button('Review opening statement',async () => {
      if (posting || posted || !active()) return;
      clear();
      if (!payer.value) throw Error('Choose who will pay the 1 CC service charge.');
      const version=revision, snapshot=values();
      function current() {
        if (version!==revision) return false;
        if (active() && values()===snapshot) return true;
        clear();
        return false;
      }
      const draft={action:'open-book',currency:currency.value.trim().toUpperCase(),calendar:calendar.value.trim(),effective:effective.value,
        lines:lines.map(({account,value})=>({account:account.value.trim(),amount:value.value.trim()})),payer:payer.value};
      let price;
      try {price=await task('opening-quote',{business,payer:draft.payer});}
      catch (error) {if (current()) throw error;return;}
      if (!current()) return;
      // A sponsorship selects a grant. Its quoted payer is the actual wallet.
      const selected=price.sponsorship?'sponsor:'+price.sponsorship:price.payer;
      if (selected!==draft.payer || price.price!=='1' || (price.actingFor!==undefined && price.actingFor!==business) ||
          (price.actor!==undefined && price.actor!==subject)) throw Error('Review the opening statement again.');
      const details={...draft,payer:price.payer,price:price.price,funding:price.funding,
        ...(price.sponsorship ? {sponsorship:price.sponsorship} : {})};
      const payerName=price.payerName ?? (price.payer===subject?username:companyName);
      const summary=facts([['Acting for',companyName],['Business reference',business],['Entered by',username],['Charged to',payerName],
        ['Price',price.price+' CC for one posted opening statement'],['Funding wallet',price.funding ?? 'Insufficient available credits']]);
      const funded=['regular','trial'].includes(details.funding);
      const confirm=button('Confirm opening statement and pay 1 CC',async () => {
        const ready=()=>current() && quote.contains(confirm);
        if (!funded || posting || posted || !ready()) return;
        posting=true;
        section.inert=true;
        try {
          if (!await change(business,details,ready)) return;
          posted=true;
          const visible=current();
          clear();
          if (!visible) return;
          try {await detail(business);}
          catch (error) {
            if (valid()) message('Opening statement posted. Reopen the business to see it.');
            return;
          }
          if (valid()) message('Opening statement posted.');
        } catch (error) {
          clear();
          throw error;
        } finally {
          posting=false;
          section.inert=false;
        }
      });
      confirm.disabled=!funded;
      quote.replaceChildren(create('h4','Review opening statement'),summary,
        create('p',draft.currency+' · '+draft.calendar+' · '+draft.effective),
        ...draft.lines.map(l=>create('p',l.account+'  '+l.amount+' '+draft.currency)),confirm);
      quote.scrollIntoView({block:'nearest'});
    });
    section.addEventListener('input',clear,true);
    section.addEventListener('change',clear,true);
    section.append(currencyLabel,calendarLabel,effectiveLabel,create('p','Enter debits as positive amounts and credits as negative amounts.'),rows,
      button('Add opening account',()=>{clear();appendLine();}),payerLabel,review,quote);
    panel.append(section);
  }
  function showPeople(c) {
    if ((managing || destination==='people') && c.transferMandates?.length) {
      const mandates=card('Transfer mandates');
      for (const m of c.transferMandates) {
        const state=m.active?'Active':m.closed || m.appointmentEnded?'Ended':'Expired';
        const period=m.closed ?? m.appointmentEnded;
        mandates.append(create('h4',(m.name??m.person)+' · '+state),facts([
          ['Acting for',c.name],['Permitted action','Pay from the organization’s regular CC wallet'],
          ['Authorized by',m.authorizerName??m.authorizedBy],['Starts',showDate(m.starts)],['Valid through',m.expires+' UTC'],
          ...(period?[['Ended',showDate(period)]]:[]),['Transfer limit including fees',BigInt(m.limit).toLocaleString()+' CC'],
          ['Debited including fees',BigInt(m.debited).toLocaleString()+' CC'],['Mandate reference',m.id],
        ]));
      }
      body.append(mandates);
    }
    const appointments=card('Operating appointments');
    for (const a of c.appointments) {
      const row=create('div');
      row.append(create('p',(a.name ?? a.person)+' · '+dutyLabels[a.duty]+' · '+a.scopeName+' · '+showDate(a.from)+(a.until?' to '+showDate(a.until):' to present')));
      if (managing && c.isOwner && !a.until && !c.owners?.some(o=>o.person===a.person&&!o.until) && a.person!==subject) {
        row.append(button('End '+dutyLabels[a.duty]+' appointment',async () => {
          await change(c.business,{action:'end-appointment',scope:a.scope,assignment:a.duty,person:a.person});await detail(c.business);
        }));
      }
      appointments.append(row);
    }
    if (destination!=='crm' && c.appointments.length) body.append(appointments);
    const visible=c.affiliations.filter(a=>destination==='crm'?['customer','supplier'].includes(a.relationship):
      destination==='hiring'?a.relationship==='employee':true);
    if (!visible.length && !directory) return;
    const affiliations=card('Relationships');
    if (!visible.length) affiliations.append(create('p','No recorded relationships in this register.'));
    for (const a of visible) {
      const row=create('div'), caption=relationshipLabels[a.relationship];
      row.append(create('p',(a.name ?? a.person)+' · '+caption+' · '+showDate(a.from)+(a.until?' to '+showDate(a.until):' to present')));
      if (managing && !a.until && (c.isOwner || c.canManage || a.person===subject)) {
        row.append(button('End '+caption+' relationship',async () => {
          await change(c.business,{action:'end-affiliation',person:a.person,relationship:a.relationship,since:a.from});
          if (a.person===subject) await home(); else await detail(c.business);
          message(caption+' relationship ended.');
        }));
      }
      affiliations.append(row);
    }
    body.append(affiliations);
  }
  async function detail(business) {
    clearOpening?.();
    const current=++sequence;
    const c=await task('detail',{business});
    if (!valid()||current!==sequence) return;
    if (!managing && !directory && !c.canKeepBooks) throw Error('A company bookkeeping appointment is required to open this book.');
    await task('select',{business});
    if (!valid()||current!==sequence) return;
    body.replaceChildren(create('h2',c.name),create('p','Acting for '+c.name),button('All my businesses',home),
      facts([['Business reference',business]]));
    if (directory) { showPeople(c); return; }
    if (!managing) {
      body.append(button(destination==='accounting'?'Open my personal book':'Open my personal records',personal));
      if (destination==='accounting' && c.wallet?.regularHeld!==undefined) {
        const wallet=card('Current settlement wallet');
        const cc=amount=>BigInt(amount).toLocaleString()+' CC';
        wallet.append(facts([['Wallet owner',c.name],['Viewing as',username],['Wallet ID',c.wallet.id],
          ['Regular balance',cc(c.wallet.regular)],['Pending regular holds',cc(c.wallet.regularHeld)],
          ['Available regular CC',cc(c.wallet.available)],['Trial balance',cc(c.wallet.trial)]]));
        body.append(wallet);
      }
      if (c.statement || destination==='accounting') renderOpening(body,c);
      else body.append(create('p','No opening statement has been posted.'));
      return;
    }
    if (c.wallet) body.append(facts([['Business regular wallet',BigInt(c.wallet.regular).toLocaleString()+' CC'],['Wallet ID',c.wallet.id]]));
    if (c.owners) {
      const owners=card('Ownership');
      for (const o of c.owners) owners.append(create('p',(o.name ?? o.person)+' · '+showDate(o.from)+(o.until?' to '+showDate(o.until):' to present')));
      body.append(owners);
    }
    if (c.handovers?.length) {
      const history=card('Ownership handovers');
      for (const packet of c.handovers) {
        const item=create('details');
        item.append(create('summary',packet.outgoingName+' to '+packet.incomingName+' · '+showDate(packet.acceptedAt)));
        renderHandover(item,packet);
        history.append(item);
      }
      body.append(history);
    }
    showPeople(c);
    if (c.canManage) {
      const branch=card('Branches'),[label,name]=input('text','Branch name',120);
      branch.append(...c.scopes.filter(s=>s.id!==business).map(s=>create('p',s.name)),label,button('Add branch',async () => {
        await change(business,{action:'branch',name:name.value.trim()});await detail(business);
      }));body.append(branch);
    }
    if (c.isOwner || c.appointments.some(a=>a.duty==='manage'&&a.person===subject&&!a.until)) addInvites(body,c);
    if (c.canKeepBooks) renderOpening(body,c);
    if (!c.isOwner) {
      const departure=card('Leave this business');
      departure.append(button('Review departure',() => {
        departure.replaceChildren(create('p','End your active appointments and relationships at '+c.name+'?'),
          button('Confirm departure',async ()=>{await change(business,{action:'leave'});await home();message('Departure recorded.');}),
          button('Keep my appointments',()=>detail(business)));
      }));
      body.append(departure);
    }
  }
  return home(!managing);
}
