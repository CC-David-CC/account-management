"""Account Management in Chromium with a synthetic billing endpoint."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

base = Path(__file__).resolve().parents[1]
origin = 'https://billing.invalid/'
shell = """<meta name="viewport" content="width=device-width"><style>body{height:100vh;margin:0}</style>
<script type=module>
import {mount} from './app.mjs';
const elevated=location.search==='?admin';
const profile={username:'tester',subject:'tester',permissions:elevated?['billing.review']:[],billingReview:true};
const item={service:'Inference',bill:'15',amount:'55',status:'posted',created_at:1700000000,history:[],
  policy:'highest_input_v1',reference:'gpu:synthetic',evidence:{'Input tokens':115},dispute:!elevated,reverse:elevated};
window.changes=0;
const files={async request(operation,{review:r}){
  if(operation==='self')return profile;
  if(operation!=='billing-review'||r.scope!==(elevated?'review':'mine')) throw Error('Wrong scope');
  if(r.method==='list')return {items:[item]};
  if(r.method==='detail')return item;
  if(r.method==='preview')return {...r,digest:'quoted',amount:'55'};
  if(r.digest!=='quoted'||r.method!=='confirm') throw Error('Not previewed');
  window.changes++;
  item.dispute=item.reverse=false;
  item.history.push({action:r.choice,reason:r.reason,time:Date.now()});
  return {saved:true};
}};
const storage={signedInSubject:()=>profile.subject,accountFileContext:async()=>({files,valid:()=>true})};
document.body.append(mount({storage}).element);
</script>"""


def serve(route):
    name = route.request.url.removeprefix(origin)
    if name in ('', '?admin'):
        route.fulfill(body=shell, content_type='text/html')
    elif name in ('app.mjs','api-keys.mjs','billing-review.mjs','businesses.mjs','style.css'):
        route.fulfill(path=base/name, content_type='text/css' if name.endswith('css') else 'text/javascript')
    else:
        route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chromium', executable_path=os.environ.get('BROWSER_BIN'), chromium_sandbox=True)
    for admin in (True,False):
        page = browser.new_page(viewport={'width':360 if not admin else 920,'height':720})
        page.route('**/*',serve)
        page.goto(origin+('?admin' if admin else ''))
        button = lambda name: page.get_by_role('button',name=name,exact=True)
        button('Billing review' if admin else 'Billing').click()
        expect(button('Billing review')).to_have_count(int(admin))
        page.get_by_role('button',name='Inference',exact=False).click()
        expect(page.get_by_text('Some input tokens',exact=False)).to_be_visible()
        if admin:
            page.get_by_label('Action',exact=True).select_option('reverse')
        reason=page.get_by_role('textbox')
        reason.fill('Please review this bill')
        button('Preview').click()
        confirm=button('Confirm refund in full' if admin else 'Confirm dispute charge')
        expect(confirm).to_be_visible()
        assert page.evaluate('changes')==0
        reason.fill('New explanation <img onerror=fail()>')
        expect(confirm).to_have_count(0)
        button('Preview').click()
        confirm.click()
        expect(page.get_by_text('Saved.',exact=False)).to_be_visible()
        assert page.evaluate('changes')==1 and not page.locator('img').count()
        assert page.locator('main').evaluate('m => m.scrollWidth <= m.clientWidth')
        page.close()
    browser.close()
    print('PASS customer and reviewer, narrow and desktop, preview invalidation and explicit confirmation')
