import assert from 'node:assert/strict';
import test from 'node:test';
import {businessWorkspaces} from '../businesses.mjs';

class Element extends EventTarget {
  constructor(tag,caption='') {super();Object.assign(this,{tag,caption,value:'',children:[]});}
  append(...nodes) {for(const node of nodes){node.parent=this;this.children.push(node);}}
  replaceChildren(...nodes) {this.children=[];this.append(...nodes);}
  all() {return [this,...this.children.flatMap(n=>n.all())];}
  contains(node) {return this.all().includes(node);}
  get textContent() {return this.caption+this.children.map(n=>n.textContent).join('');}
  set textContent(value) {this.caption=value;this.children=[];}
  setAttribute(name,value) {this[name]=value;}
  scrollIntoView() {}
  focus() {this.focused=true;}
}
const create=(tag,text)=>new Element(tag,text);
const subject='example-person';
const pay='Confirm opening statement and pay 1 CC';
const review='Review opening statement';
const price={payer:subject,price:'1',funding:'trial'};
const settled=({business,reference})=>({business,reference});
async function fixture({quote=async()=>price,post=settled}={}) {
  const body=create('div'),changes=[],quotes=[],messages=[];
  const companies=['A','B'].map(id=>({id,name:'Sample '+id,canKeepBooks:true}));
  let valid=true,failDetails=false;
  const request=async(op,fields)=>{
    switch(op) {
      case 'business-catalog':return {active:'A',companies};
      case 'business-select':return {};
      case 'business-detail':{
        if(failDetails) throw Error('Synthetic detail failure');
        const company=companies.find(c=>c.id===fields.business);
        return {...company,business:company.id,appointments:[{person:subject,scope:company.id,duty:'pay'}],
          openingSponsors:[{id:'grant',payer:'Sponsor'}]};
      }
      case 'business-opening-quote':
        quotes.push(fields);
        return quote(fields);
      case 'business-change':
        changes.push(structuredClone(fields));
        return post(fields);
      default:throw Error('Unexpected operation: '+op);
    }
  };
  await businessWorkspaces({body,create,request,subject,username:'Example',destination:'accounting',
    valid:()=>valid,message:m=>messages.push(m),
    button:(name,handler)=>Object.assign(create('button',name),{onclick:handler}),
    field:(name,input)=>{const label=create('label',name);label.append(input);return label;}});
  const find=(tag,caption)=>body.all().find(n=>n.tag===tag&&n.caption===caption);
  const input=label=>find('label',label).children[0];
  const click=label=>find('button',label).onclick();
  const section=find('button',review).parent;
  for(const [name,value] of Object.entries({'Home currency':'EUR','Local calendar':'Gregorian','Effective date':'2026-12-01',
    'Account 1':'QA Debit','Account 2':'QA Credit','Signed amount 1':'10','Signed amount 2':'-10','Charged to':subject})) {
    input(name).value=value;
  }
  return {body,quotes,changes,messages,click,input,section,confirm:()=>find('button',pay),
    expire:()=>{valid=false;},failDetails:()=>{failDetails=true;}};
}

test('pending +10/-10 review cannot quote changed +20/-20 at the same 1 CC fee',async()=>{
  const slow=Promise.withResolvers();
  const f=await fixture({quote:()=>slow.promise});
  const old=f.click(review);
  f.input('Signed amount 1').value='20';
  f.input('Signed amount 2').value='-20';
  f.section.dispatchEvent(new Event('input'));
  slow.resolve(price);await old;
  assert(!f.body.textContent.includes('QA Debit  10 EUR'));
  assert(!f.confirm());
  assert.equal(f.changes.length,0);
  await f.click(review);
  assert(f.body.textContent.includes('QA Debit  20 EUR'));
  assert(f.body.textContent.includes('QA Credit  -20 EUR'));
  assert(f.confirm().parent.textContent.includes('Business referenceA'));
  assert.equal(f.changes.length,0);
  await f.click(pay);
  assert.equal(f.changes.length,1);
  assert.equal(f.changes[0].change.price,'1');
  assert.deepEqual(f.changes[0].change.lines.map(row=>row.amount),['20','-20']);
});

test('a newer review survives a superseded late response or rejection',async()=>{
  for(const reject of [false,true]) {
    const slow=Promise.withResolvers();
    let first=true;
    const f=await fixture({quote:()=>{if(first){first=false;return slow.promise;}return price;}});
    const old=f.click(review);
    f.input('Home currency').value='USD';
    await f.click(review);
    const latest=f.confirm();
    if(reject) slow.reject(Error('Late rejection')); else slow.resolve({...price,funding:null});
    await old;
    assert.equal(f.confirm(),latest);
    assert.equal(latest.disabled,false);
    assert(f.body.textContent.includes('QA Debit  10 USD'));
    assert.equal(f.changes.length,0);
  }
});

test('silent edits invalidate both the late response and any programmatically invoked confirmation',async()=>{
  for(const label of ['Home currency','Local calendar','Effective date','Account 1','Account 2','Signed amount 1','Signed amount 2','Charged to']){
    const slow=Promise.withResolvers();
    const f=await fixture({quote:()=>slow.promise});
    const old=f.click(review);
    f.input(label).value='changed';
    slow.resolve(price);await old;
    assert.equal(f.confirm(),undefined,label);
    const g=await fixture();
    await g.click(review);
    const confirm=g.confirm();
    g.input(label).value='changed';
    await confirm.onclick();
    assert.equal(g.confirm(),undefined,label);
    assert.equal(g.changes.length,0,label);
  }
});

test('reverting edits, adding a line, navigating, or losing access invalidates a captured handler',async()=>{
  for(const action of ['input','change','add','personal','switch','expired']){
    const f=await fixture();
    await f.click(review);
    const button=f.confirm();
    if(action==='add') await f.click('Add opening account');
    else if(action==='switch'){await f.click('All my businesses');await f.click('Open Sample B');}
    else if(action==='personal')await f.click('Open my personal book');
    else if(action==='expired')f.expire();
    else f.section.dispatchEvent(new Event(action));
    await button.onclick();
    assert.equal(f.changes.length,0,action);
    assert(!f.body.contains(button),action);
  }
});

test('a response after switching companies cannot restore the old review',async()=>{
  const slow=Promise.withResolvers();
  const f=await fixture({quote:()=>slow.promise});
  const pending=f.click(review);
  await f.click('All my businesses');await f.click('Open Sample B');
  slow.resolve(price);await pending;
  assert(!f.confirm());
  assert(!f.section.textContent.includes('Confirm opening statement'));
  assert(f.body.textContent.includes('Acting for Sample B'));
  assert.equal(f.changes.length,0);
});

test('the final check covers edits made while computing the action digest',async()=>{
  const f=await fixture();
  await f.click(review);
  const pending=f.click(pay);
  f.input('Home currency').value='JPY';
  await pending;
  assert.equal(f.changes.length,0);
  assert(!f.confirm());
});

test('multiple activations or an unavailable refresh cannot post twice',async()=>{
  const f=await fixture();
  await f.click(review);
  f.failDetails();
  const button=f.confirm();
  await Promise.all([button.onclick(),button.onclick(),f.click(review)]);
  await button.onclick();
  await f.click(review);
  assert.equal(f.changes.length,1);
  assert.equal(f.quotes.length,1);
  assert.match(f.messages.at(-1),/posted.*Reopen/);
  assert(!f.confirm());
});

test('a missing response keeps the action reference and requires a fresh explicit review',async()=>{
  let first=true;
  const f=await fixture({post:fields=>{if(first){first=false;throw Error('Response missing');}return settled(fields);}});
  await f.click(review);
  const original=f.confirm();
  await assert.rejects(original.onclick(),/Response missing/);
  await original.onclick();
  assert.equal(f.changes.length,1);
  await f.click(review);await f.click(pay);
  assert.equal(f.changes.length,2);
  assert.deepEqual(f.changes[0],f.changes[1]);
});

test('preserve company and sponsorship wallet selection, deny unfunded or mismatched quotes',async()=>{
  for(const [payer,reply] of [['party:A',{...price,payer:'party:A',funding:'regular'}],
    ['sponsor:grant',{...price,payer:'Sponsor',sponsorship:'grant',funding:'regular'}]]){
    const f=await fixture({quote:()=>reply});
    f.input('Charged to').value=payer;
    await f.click(review);await f.click(pay);
    assert.deepEqual(f.quotes,[{business:'A',payer}]);
    assert.equal(f.changes[0].change.payer,reply.payer);
    assert.equal(f.changes[0].change.sponsorship,reply.sponsorship);
  }
  const f=await fixture({quote:()=>({...price,funding:null})});
  await f.click(review);
  assert(f.confirm().disabled);
  await f.confirm().onclick();
  assert.equal(f.changes.length,0);
  for(const wrong of [{actingFor:'B'},{actor:'other'},{payer:'other'},{price:'2'}]){
    const f=await fixture({quote:()=>({...price,...wrong})});
    await assert.rejects(f.click(review),/Review/);
    assert(!f.confirm());
    assert.equal(f.changes.length,0);
  }
});

async function chooser(destination,companies) {
  const body=create('section'),calls=[];
  let active=null;
  await businessWorkspaces({body,create,destination,subject,username:'Example',valid:()=>true,
    field:(_,input)=>input,button:(text,onclick)=>Object.assign(create('button',text),{onclick}),
    request:async(op,{business})=>{
      calls.push([op,business]);
      if(op==='business-catalog') return {active,companies};
      if(op==='business-detail') return {...companies.find(c=>c.id===business),business,appointments:[],affiliations:[]};
      if(op==='business-select') {active=business;return {};}
      throw Error('Unexpected request');
    }});
  const search=()=>body.all().find(n=>n.type==='search');
  const button=title=>body.all().find(n=>n.tag==='button'&&n.caption===title);
  const type=value=>{const n=search();n.value=value;n.dispatchEvent(new Event('input'));};
  return {body,search,button,type,calls};
}

test('same-name book and directory choices show exact references, filter locally, and change only on explicit Open',async()=>{
  const companies=[{id:'qa-a',name:'Café',canKeepBooks:true},{id:'qa-b',name:'CAFE\u0301',canKeepBooks:true},
    {id:'qa-c',name:'Other',canKeepBooks:false}];
  for(const destination of ['accounting','records','people','crm','hiring']){
    const f=await chooser(destination,companies);
    const count=['accounting','records'].includes(destination)?2:3;
    assert(f.body.textContent.includes('Opening a business makes it active.'));
    assert(f.body.textContent.includes(count+' of '+count+' businesses'));
    const a=f.button('Open Café · qa-a'),b=f.button('Open CAFE\u0301 · qa-b');
    assert(a&&b);
    assert.equal(!!f.button('Open Other'),count===3);
    f.type('qa-c');
    if(count===2) assert.match(f.body.textContent,/No matches/);
    f.type('  QA-B  ');
    assert.equal(a.hidden,true);
    assert.equal(b.hidden,false);
    await a.onclick();
    const escape=Object.assign(new Event('keydown',{cancelable:true}),{key:'Escape'});
    f.search().dispatchEvent(escape);
    assert(escape.defaultPrevented&&f.search().focused);
    assert.equal(f.search().value,'');
    assert.equal(a.hidden,false);
    f.type('qa-a');
    f.button('Clear filter').dispatchEvent(new Event('click'));
    assert.equal(f.search().value,'');
    assert.deepEqual(f.calls,[['business-catalog',undefined]]);
    await b.onclick();
    assert.deepEqual(f.calls.slice(1),[['business-detail','qa-b'],['business-select','qa-b']]);
    await f.button('All my businesses').onclick();
    f.type('qa-a');
    assert(f.body.textContent.includes('Acting for CAFE\u0301 · qa-b'));
    await a.onclick();
    assert.deepEqual(f.calls.slice(3),[['business-catalog',undefined]]);
  }
});

test('a non-bookkeeper duplicate cannot enter the picker, inflate counts or add a filter to a single book',async()=>{
  const companies=[{id:'public',name:'QA Store',canKeepBooks:true},{id:'other',name:'QA Store',canKeepBooks:false}];
  for(const destination of ['accounting','records']){
    const f=await chooser(destination,companies);
    assert(!f.search());
    assert(f.button('Open QA Store'));
    assert(f.button('Open business'));
    assert(!f.body.textContent.includes('other'));
    assert.deepEqual(f.calls,[['business-catalog',undefined]]);
  }
});
