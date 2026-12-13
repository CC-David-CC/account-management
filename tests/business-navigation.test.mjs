import assert from 'node:assert/strict';
import test from 'node:test';
import {mount} from '../app.mjs';
import {businessWorkspaces} from '../businesses.mjs';

class Element {
  constructor(tag) { this.tag = tag; }
  children = [];
  attributes = {};
  events = {};
  value = '';
  focus() { this.focused = true; }
  contains(item) { return !!this.find(n => n === item); }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  setAttribute(name, value) { this.attributes[name] = value; }
  getAttribute(name) { return this.attributes[name]; }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(name, callback) { this.events[name] = callback; }
  get firstElementChild() { return this.children[0]; }
  attachShadow() { return this.shadowRoot = new Element('shadow'); }
  find(predicate) {
    if (predicate(this)) return this;
    for (const child of this.children) {
      const match = child instanceof Element && child.find(predicate);
      if (match) return match;
    }
  }
}

async function fixture(t, companies = [{id:'one', name:'First'}, {id:'two', name:'Second'}]) {
  const requests = [];
  let active = companies[0]?.id ?? null, listSections, pending;
  const files = {async request(operation, {business}) {
    requests.push([operation, business]);
    if (operation === 'self') return {username:'person', permissions:[], businessWorkspaces:true};
    if (operation === 'business-catalog') {
      if (pending) await pending;
      return {active, invitations:[], companies};
    }
    if (operation === 'business-detail') return {name:companies.find(c => c.id === business).name, appointments:[], affiliations:[]};
    if (operation === 'business-select') { active = business; return {}; }
    throw Error('Unexpected operation');
  }};
  const app = mount({
    document:{createElement:tag => new Element(tag)},
    storage:{signedInSubject:() => 'fixture', accountFileContext:async () => ({files,valid:() => true})},
    commands:{register(_, fn) { listSections = fn; return () => {}; }}
  });
  t.after(() => app.dispose());
  await new Promise(resolve => setImmediate(resolve));
  const root = app.element.shadowRoot;
  const main = root.find(n => n.tag === 'main');
  const press = label => root.find(n => n.tag === 'button' && n.textContent === label).events.click();
  return {main,press,requests,listSections,hold:promise => { pending = promise; }};
}

test('the catalog explains switching before a choice and returning to settings keeps the company', async t => {
  const {main,press,requests,listSections} = await fixture(t);
  assert.deepEqual(await listSections({}), {sections:['My account','API keys','My businesses']});
  await press('My businesses');
  const [hint, group] = main.children;
  assert.match(hint.textContent, /Opening a business makes it active.*My account.*without switching.*Use personal account/);
  assert.ok(hint.id);
  assert.equal(group.getAttribute('role'), 'group');
  assert.equal(group.getAttribute('aria-describedby'), hint.id);
  for (const label of ['Open Second','Open business','Use personal account']) {
    assert.ok(group.find(n => n.tag === 'button' && n.textContent === label));
  }
  await press('My account');
  assert.equal(main.firstElementChild.textContent, 'My account');
  assert.deepEqual(requests.map(r => r[0]), ['self','self','business-catalog','self']);
  await press('My businesses');
  await press('Open Second');
  assert.deepEqual(requests.slice(-2), [['business-detail','two'],['business-select','two']]);
  await press('All my businesses');
  assert.ok(main.find(n => n.textContent === 'Acting for Second'));
  assert.equal(main.firstElementChild.textContent, hint.textContent);
  await press('Use personal account');
  assert.deepEqual(requests.slice(-2), [['business-select',null],['business-catalog',undefined]]);
  assert.ok(main.find(n => n.textContent === 'Acting for person'));
});

test('a late catalog cannot restore the business panel after returning to My account', async t => {
  const {main,press,requests,hold} = await fixture(t);
  let finish;
  hold(new Promise(resolve => { finish = resolve; }));
  const opening = press('My businesses');
  await new Promise(resolve => setImmediate(resolve));
  await press('My account');
  finish();
  await opening;
  assert.equal(main.firstElementChild.textContent, 'My account');
  assert.deepEqual(requests.map(r => r[0]), ['self','business-catalog','self']);
});

test('opening a reference under the same guidance still selects only the requested company', async t => {
  const {main,press,requests} = await fixture(t);
  await press('My businesses');
  const [hint, group] = main.children;
  assert.equal(group.getAttribute('aria-describedby'), hint.id);
  group.find(n => n.getAttribute('aria-label') === 'Business reference').value = ' two ';
  assert.deepEqual(requests.map(r => r[0]), ['self','business-catalog']);
  await press('Open business');
  assert.deepEqual(requests.slice(2), [['business-detail','two'],['business-select','two']]);
  await press('My account');
  assert.deepEqual(requests.slice(4), [['self',undefined]]);
});

test('filtering a large catalog is local, keeps the active account and cannot select a hidden result', async t => {
  const companies = [{id:'one',name:'Orchard'}, {id:'fdab-273c',name:'Café [East]'},
    ...Array.from({length:200},(_,n) => ({id:'unit-'+n,name:'Studio '+n}))];
  const {main,press,requests} = await fixture(t,companies);
  await press('My businesses');
  const search = main.find(n => n.type === 'search');
  assert.equal(search.getAttribute('aria-label'),'Filter businesses by name or reference');
  assert.equal(search.autocomplete,'off');
  const clear = main.find(n => n.textContent === 'Clear filter');
  const summary = main.find(n => n.getAttribute('aria-live') === 'polite');
  assert.equal(summary.getAttribute('aria-atomic'),'true');
  const orchard = main.find(n => n.textContent === 'Open Orchard');
  const cafe = main.find(n => n.textContent === 'Open Café [East]');
  const reference = main.find(n => n.getAttribute('aria-label') === 'Business reference');
  reference.value = 'manual';
  const type = value => { search.value = value; search.events.input(); };
  assert.equal(clear.disabled,true);
  type('  CAFE\u0301 [E  ');
  assert.equal(orchard.hidden,true);
  assert.equal(cafe.hidden,false);
  assert.equal(summary.textContent,'1 of 202 businesses');
  assert.ok(main.find(n => n.textContent === 'Acting for Orchard'));
  assert.ok(main.find(n => n.textContent === 'Use personal account'));
  search.events.keydown({key:'Enter'});
  await orchard.events.click();
  type('  AB-27 ');
  assert.equal(cafe.hidden,false);
  assert.equal(summary.textContent,'1 of 202 businesses');
  type('.*');
  assert.match(summary.textContent,/No matches/);
  assert.equal(cafe.hidden,true);
  assert.equal(clear.disabled,false);
  search.events.keydown({key:'Escape',isComposing:true});
  assert.equal(search.value,'.*');
  await press('Clear filter');
  assert.equal(search.focused,true);
  assert.equal(search.value,'');
  assert.equal(clear.disabled,true);
  assert.equal(orchard.hidden,false);
  assert.equal(summary.textContent,'202 of 202 businesses');
  type('Studio');
  assert.equal(summary.textContent,'200 of 202 businesses');
  let prevented=false, stopped=false;
  search.events.keydown({key:'Escape', preventDefault(){prevented=true;}, stopPropagation(){stopped=true;}});
  assert.ok(prevented && stopped);
  assert.equal(search.value,'');
  assert.equal(reference.value,'manual');
  assert.deepEqual(requests.map(r => r[0]),['self','business-catalog']);
});

test('same-name businesses have distinct references and only explicit Open switches the selection', async t => {
  const {main,press,requests} = await fixture(t,[{id:'one',name:'North'}, {id:'two',name:'NORTH'}]);
  await press('My businesses');
  const search = main.find(n => n.type === 'search');
  search.value = 'TWO';
  search.events.input();
  assert.ok(main.find(n => n.textContent === 'Acting for North · one'));
  assert.equal(main.find(n => n.textContent === 'Open North · one').hidden,true);
  const choice = main.find(n => n.textContent === 'Open NORTH · two');
  await choice.events.click();
  assert.deepEqual(requests.slice(2),[['business-detail','two'],['business-select','two']]);
  await press('All my businesses');
  assert.ok(main.find(n => n.textContent === 'Acting for NORTH · two'));
  assert.equal(main.find(n => n.type === 'search').value,'');
  await choice.events.click();
  assert.deepEqual(requests.slice(4),[['business-catalog',undefined]]);
  const other = main.find(n => n.textContent === 'Open North · one');
  await press('My account');
  await other.events.click();
  assert.deepEqual(requests.slice(5),[['self',undefined]]);
});

test('zero and one business keep quick access and manual opening without an extra filter', async t => {
  for (const companies of [[],[{id:'one',name:'One'}]]) {
    const {main,press} = await fixture(t,companies);
    await press('My businesses');
    assert.equal(main.find(n => n.type === 'search'),undefined);
    assert.ok(main.find(n => n.textContent === 'Open business'));
    if (companies.length) assert.ok(main.find(n => n.textContent === 'Open One'));
  }
});

test('the shared book and directory pickers retain their own visibility rules', async () => {
  const companies = [{id:'first',name:'First',canKeepBooks:true},{id:'second',name:'Second',canKeepBooks:false}];
  for (const destination of ['accounting','records','people','crm','hiring']) {
    const body = new Element('section');
    const create = (tag,textContent) => Object.assign(new Element(tag),{textContent});
    const requests = [];
    await businessWorkspaces({body,create,destination,valid:()=>true,username:'person',
      field:(name,input)=>input,button:label=>create('button',label),
      request:async operation => { requests.push(operation); return {companies,active:null}; }});
    assert.deepEqual(requests,['business-catalog']);
    assert.equal(body.find(n => n.type === 'search'),undefined);
    assert.ok(body.find(n => n.textContent === 'Open First'));
    assert.equal(!!body.find(n => n.textContent === 'Open Second'),!['accounting','records'].includes(destination));
  }
});

test('the shared dialogs still reopen an active eligible company and recheck book access', async () => {
  for (const destination of ['accounting','records','people','crm','hiring']) {
    const books = ['accounting','records'].includes(destination);
    const body = new Element('section');
    const create = (tag,textContent) => Object.assign(new Element(tag),{textContent});
    const requests = [];
    await businessWorkspaces({body,create,destination,valid:()=>true,username:'person',
      field:(name,input)=>input,button:label=>create('button',label),
      request:async (operation,{business}) => {
        requests.push([operation,business]);
        if (operation === 'business-catalog') return {active:'one',companies:[
          {id:'one',name:'First',canKeepBooks:books},{id:'two',name:'Second'}]};
        if (operation === 'business-detail') return {name:'First',canKeepBooks:books,
          statement:{lines:[]},appointments:[],affiliations:[]};
        if (operation === 'business-select') return {};
        throw Error('Unexpected operation');
      }});
    assert.deepEqual(requests,[['business-catalog',undefined],['business-detail','one'],['business-select','one']]);
    assert.equal(body.find(n => n.type === 'search'),undefined);
    assert.ok(body.find(n => n.textContent === 'Acting for First'));
  }
});
