"""Playwright account control rehearsals. The entire gateway is in memory."""
import argparse
from pathlib import Path
import os
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'http://127.0.0.1:8131/'
SHELL = """<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%}</style><script type=module>
import {mount} from './app.mjs';
const user={subject:'member',username:'member',displayName:'Member',serviceSponsorships:true,permissions:[]};
const company={id:'orchard',name:'Orchard',owner:true};
const terms={id:'agreement',forMe:true,renewal:true,cap:'800',spent:'0',beneficiary:'member',
 payer:'Garden',state:'offered',expiresAt:'2035-01-01T00:00:00Z'};
const state=window.fixture={writes:[],keys:[],renewalSponsor:null,retry:true,delay:false,
 requests:['one','two'].map(id=>({id,transcript:true,started_at:'2025-01-01T00:00:00Z',status:'Done',
 key_label:'Sample',model:'Mock',cc:1,input_messages:1,input_chars:5,output_messages:1,output_chars:4}))};
const files={async request(op,args) {
 if(args.resource==='account-management') {
  if(op==='self')return user;
  if(op==='business-catalog')return {companies:[company,{id:'visitor',name:'Visitor',owner:false}]};
  if(op==='sponsorship-list')return {agreements:[{...terms}],renewalSponsor:state.renewalSponsor};
  if(op==='sponsorship-change') {
   const {reference,change}=args;
   state.writes.push({op,reference,change});
   if(change.action==='offer'&&state.retry){state.retry=false;throw Error('No receipt. Retry the same offer.')}
   if(change.action==='accept'){terms.state='accepted';terms.canSelect=true}
   if(change.action==='select')state.renewalSponsor=terms.id;
   if(change.action==='self-pay')state.renewalSponsor=null;
   if(change.action==='end'){terms.state='ended';terms.canSelect=false}
   return {reference};
  }
 }
 if(args.resource==='api-inference') {
  if(op==='list-keys')return {keys:state.keys};
  if(op==='create-key'){
   state.writes.push({op,label:args.label});
   state.keys=[{id:'example',label:args.label,prefix:'fake'}];
   return {secret:'fake example'};
  }
  if(op==='revoke-key'&&args.id==='example') {
   state.writes.push({op});state.keys[0].revoked_at='2025-01-02';return {};
  }
  if(op==='list-requests')return {requests:state.requests};
  if(op==='get-transcript'){
   if(state.delay)await new Promise(done=>{state.finish=done;state.delay=false});
   return {messages:[{role:'user',content:'Example '+args.id}]};
  }
  if(op==='delete-transcript'||op==='delete-transcripts'){
   state.writes.push({op});
   for(const row of state.requests)if(!args.id||row.id===args.id)row.transcript=false;
   return {};
  }
 }
 throw Error('Unexpected operation '+op);
}};
const storage={signedInSubject:()=>user.subject,accountFileContext:async()=>({files,valid:()=>true})};
document.body.append(mount({storage}).element);
</script>"""


def intercept(route):
    url = route.request.url
    if url == ORIGIN:
        return route.fulfill(body=SHELL, content_type='text/html')
    for name in ('app.mjs', 'api-keys.mjs', 'billing-review.mjs', 'businesses.mjs', 'style.css'):
        if url == ORIGIN + name:
            kind = 'text/css' if name.endswith('.css') else 'text/javascript'
            return route.fulfill(path=ROOT / name, content_type=kind)
    route.abort()


def exercise(page, touch, renderer):
    def button(name):
        return page.get_by_role('button', name=name, exact=True).first

    def press(name):
        control = button(name)
        control.tap() if touch else control.click()

    def writes():
        return page.evaluate('fixture.writes')

    def review(name, fragments, approve=False):
        dialogs = []
        before = writes()
        def respond(dialog):
            dialogs.append(dialog.message)
            dialog.accept() if approve else dialog.dismiss()
        page.once('dialog', respond)
        press(name)
        assert len(dialogs) == 1 and all(text in dialogs[0] for text in fragments), (name, dialogs)
        if approve:
            page.wait_for_function('n=>fixture.writes.length>n', arg=len(before))
            assert len(writes()) == len(before) + 1
        else:
            assert writes() == before

    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.route('**/*', intercept)
    page.goto(ORIGIN)
    actual = page.evaluate("""() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      return gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
    }""")
    assert actual and ('SwiftShader' in actual) == (renderer == 'software'), actual
    print('Renderer', actual, flush=True)
    press('Sponsorships')
    status = page.locator('.account-surface > [role=status]')
    press('Offer sponsorship')
    expect(status).to_contain_text('future expiration')
    page.get_by_label('Expires at (local time)').fill('2035-08-14T17:30')
    press('Offer sponsorship')
    expect(page.get_by_label('Recipient username')).to_be_focused()
    page.get_by_label('Recipient username').fill('friend1')
    expect(status).to_have_text('')
    cap = page.get_by_label('Spending cap (CC)')
    for invalid in ['0', '1.5', '9000000000000000001']:
        cap.fill(invalid)
        press('Offer sponsorship')
        expect(cap).to_be_focused()
        expect(status).to_contain_text('whole CC')
    cap.fill('800')
    page.get_by_label('Cover four-hour renewals').uncheck()
    press('Offer sponsorship')
    expect(status).to_contain_text('at least one service')
    assert writes() == []
    page.get_by_label('Cover four-hour renewals').check()
    expect(status).to_have_text('')
    payer = page.get_by_label('Payer', exact=True)
    expect(payer.get_by_role('option')).to_have_count(2)
    payer.select_option('orchard')
    page.get_by_label('Cover a company opening statement').select_option('visitor')
    terms = ['friend1','800 CC','Orchard','2035','200 CC','Visitor']
    review('Offer sponsorship', terms)
    expect(cap).to_have_value('800')
    review('Offer sponsorship', terms, True)
    expect(status).to_contain_text('No receipt')
    cap.fill('801')
    expect(status).to_contain_text('No receipt')
    cap.fill('800')
    review('Offer sponsorship', terms, True)
    expect(status).to_contain_text('Sponsorship offered.')
    first, second = writes()
    assert first['reference'] and first == second
    assert first['change']['payerBusiness'] == 'orchard' and first['change']['openingBusiness'] == 'visitor'
    for name, op in [('Accept sponsorship','accept'), ('Use for renewals','select'),
                     ('Switch to self-payment','self-pay'), ('End sponsorship','end')]:
        parts = ['Garden', '200 CC'] if op == 'self-pay' else ['Garden', 'member', '800 CC', '2035']
        review(name, parts)
        review(name, parts, True)
        assert writes()[-1]['change']['action'] == op
    expect(status).to_contain_text('Sponsorship ended.')
    press('API keys')
    press('Create key')
    label = page.get_by_label('Key label')
    expect(label).to_be_focused()
    label.fill('Demo')
    review('Create key', ['Demo', 'spend'])
    review('Create key', ['Demo', 'spend'], True)
    shown = page.get_by_label('New API key')
    expect(shown).to_be_visible()
    label.fill('Another')
    press('Create key')
    expect(status).to_contain_text('hide it')
    assert writes()[-1] == {'op':'create-key', 'label':'Demo'}
    review('Revoke', ['Demo','fake'])
    expect(shown).to_be_visible()
    review('Revoke', ['Demo','fake'], True)
    expect(shown).to_have_count(0)
    expect(page.get_by_text('Revoked', exact=False)).to_be_visible()
    view = page.get_by_role('button', name='View transcript', exact=True)
    page.evaluate('fixture.delay=true')
    view.first.click()
    page.wait_for_function('typeof fixture.finish==="function"')
    view.last.click()
    expect(page.get_by_text('Example two')).to_be_visible()
    page.evaluate('fixture.finish()')
    expect(view.first).not_to_have_attribute('aria-disabled','true')
    expect(page.get_by_text('Example two')).to_be_visible()
    expect(page.get_by_text('Example one')).to_have_count(0)
    press('Hide transcript')
    expect(page.get_by_text('Example two')).to_have_count(0)
    page.evaluate('fixture.delay=true; delete fixture.finish')
    view.first.click()
    page.wait_for_function('typeof fixture.finish==="function"')
    review('Delete transcript', ['one'])
    review('Delete transcript', ['one'], True)
    expect(view).to_have_count(1)
    page.evaluate('fixture.finish()')
    press('View transcript')
    expect(page.get_by_text('Example two')).to_be_visible()
    expect(page.get_by_text('Example one')).to_have_count(0)
    review('Delete all transcripts', ['Usage totals'])
    review('Delete all transcripts', ['Usage totals'], True)
    expect(view).to_have_count(0)
    expect(page.get_by_text('Example two')).to_have_count(0)
    assert len(writes()) == 10
    assert page.locator('main').evaluate('node=>node.scrollWidth<=node.clientWidth')
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--renderer', choices=('gpu', 'software'), default='software')
    args = parser.parse_args()
    flags = (['--enable-gpu', '--use-gl=angle', '--use-angle=gl'] if args.renderer == 'gpu'
             else ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chromium', executable_path=os.environ.get('BROWSER_BIN'), chromium_sandbox=True, args=flags)
        try:
            for width, height in ((390,844),(1366,810)):
                page = browser.new_page(viewport={'width':width,'height':height},
                                        has_touch=width<600, is_mobile=width<600, service_workers='block')
                page.set_default_timeout(5000)
                exercise(page,width<600,args.renderer)
                page.close()
                print('PASS', width, height, flush=True)
        finally:
            browser.close()
