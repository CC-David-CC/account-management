import assert from 'node:assert/strict';
import test from 'node:test';
import {mount} from '../app.mjs';

class Element {
  constructor(tag) { this.tag = tag; }
  children = [];
  attributes = {};
  events = {};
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

async function fixture(t) {
  const requests = [];
  let active = 'one', listSections, pending;
  const files = {async request(operation, {business}) {
    requests.push([operation, business]);
    if (operation === 'self') return {username:'person', permissions:[], businessWorkspaces:true};
    if (operation === 'business-catalog') {
      if (pending) await pending;
      return {active, invitations:[], companies:[{id:'one', name:'First'}, {id:'two', name:'Second'}]};
    }
    if (operation === 'business-detail') return {name:'Second', appointments:[], affiliations:[]};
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
