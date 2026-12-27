"""Run with Python and Playwright Chromium. All routes and role responses are in memory."""
from pathlib import Path
import os
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'http://127.0.0.1:8131'
SHELL = """<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%}</style><script type=module>
import {mount} from './app.mjs';
const self={subject:'owner',username:'owner',displayName:'Owner',businessWorkspaces:true,
 serviceSponsorships:true,permissions:['users.read','users.suspend','retention.manage','users.reset','mail.manage']};
const users=[self,{subject:'member',username:'member'}];
window.issued=0; window.offline=true; window.writes=[];
const files={async request(operation,{resource,query,target}) {
 if (resource!=='account-management') throw Error('Unexpected resource');
 switch(operation) {
  case 'self':
   if (window.offline) {window.offline=false;throw Error('Offline fixture')}
   return self;
  case 'password':case 'mail':case 'suspend':
   window.writes.push(operation);throw Error('Unexpected write');
  case 'renewal-status':return {retained:true,scheduleState:'paused'};
  case 'search':return {users:users.filter(user=>user.username.includes(query))};
  case 'inspect':return {...users.find(user=>user.subject===target),suspended:false,retained:target==='owner',requestedMail:[]};
  case 'issue-reset':
   if (target!=='member') throw Error('Wrong recipient');
   return {code:'example-'+(++window.issued)};
  default:throw Error('Unexpected operation');
 }
}};
const storage={signedInSubject:()=>self.subject,accountFileContext:async()=>({files,valid:()=>true})};
const commands = {register(spec,handler) {
 if (spec.id !== 'list-account-sections') throw Error('Unexpected command');
 window.tabs=handler;
 return () => {delete window.tabs};
}};
const account=mount({storage,commands});
document.body.append(account.element);
window.revoke=()=>{self.permissions=[]};
window.closeAccount=()=>account.dispose();
</script>"""


def intercept(route):
    url = route.request.url
    if url == ORIGIN + '/':
        return route.fulfill(body=SHELL, content_type='text/html')
    for name in ('app.mjs', 'api-keys.mjs', 'billing-review.mjs', 'businesses.mjs', 'style.css'):
        if url == ORIGIN + '/' + name:
            kind = 'text/css' if name.endswith('.css') else 'text/javascript'
            return route.fulfill(path=ROOT / name, content_type=kind)
    route.abort()


def exercise(page):
    def button(name):
        return page.get_by_role('button', name=name, exact=True)

    page.goto(ORIGIN + '/')
    nav = page.get_by_role('navigation', name='Account settings')
    expect(page.get_by_role('status')).to_have_text('Offline fixture')
    expect(button('Try again')).to_be_focused()
    button('Try again').click()
    button('Manage users').wait_for()
    page.wait_for_function("""() => document.querySelector('.window-content')
        .shadowRoot.querySelector('link').sheet !== null""")
    assert nav.evaluate('n => n.scrollWidth <= n.clientWidth')
    assert nav.get_by_role('button').count() == 5
    assert page.evaluate("tabs({})") == {'sections': nav.get_by_role('button').all_text_contents()}
    assert page.evaluate("tabs({subject:'member'}).then(()=>false, e=>e instanceof TypeError)")
    expect(nav.locator('[aria-current=page]')).to_have_text('My account')
    button('Save avatar').click()
    expect(page.get_by_role('status')).to_contain_text('PNG')
    expect(page.get_by_role('status')).to_be_in_viewport()
    button('Change password').click()
    expect(page.get_by_label('Current password')).to_be_focused()
    page.get_by_label('Current password').fill('fixture')
    page.get_by_label('New password', exact=True).fill('other')
    button('Change password').click()
    expect(page.get_by_label('Confirm new password')).to_be_focused()
    page.get_by_label('Confirm new password').fill('other')
    def cancel(dialog):
        dialogs.append(dialog.message)
        dialog.dismiss()
    dialogs = []
    page.once('dialog', cancel)
    button('Change password').click()
    assert 'owner' in dialogs[-1] and 'every device' in dialogs[-1]
    button('Manage users').click()
    search = page.get_by_role('searchbox')
    expect(search).to_be_focused()
    search.fill('  ')
    search.press('Enter')
    expect(page.get_by_role('status')).to_contain_text('Enter part of a username')
    search.fill('owner')
    search.press('Enter')
    button('owner').click()
    expect(page.get_by_label('Suspend sign-in')).to_be_disabled()
    expect(page.get_by_label('Keep across resets')).to_be_disabled()
    reset = button('Issue password reset code')
    expect(reset).to_have_count(0)
    search.fill('member')
    search.press('Enter')
    button('member').click()
    expect(reset).to_be_enabled()
    for setting in ('Suspend sign-in', 'Send outside mail', 'Receive outside mail', 'Mailbox access'):
        page.once('dialog', cancel)
        checkbox = page.get_by_label(setting)
        checkbox.click()
        expect(checkbox).not_to_be_checked()
        assert 'member' in dialogs[-1]
    assert len(dialogs) == 5 and page.evaluate('writes') == []
    page.evaluate('window.offline=true')
    button('My account').click()
    expect(page.get_by_role('status')).to_have_text('Offline fixture')
    expect(reset).to_have_count(0)
    expect(page.get_by_role('checkbox')).to_have_count(0)
    button('Try again').click()
    button('Manage users').click()
    search.fill('member')
    search.press('Enter')
    button('member').click()
    expect(reset).to_be_enabled()
    page.once('dialog', lambda dialog: dialog.dismiss())
    reset.click()
    assert page.evaluate('issued') == 0
    for sequence in (1, 2):
        def confirm(dialog):
            assert 'member' in dialog.message
            dialog.accept()
        page.once('dialog', confirm)
        reset.click()
        expect(page.locator('output')).to_have_text('example-' + str(sequence))
        expect(page.get_by_role('link', name='Password reset page')).to_have_count(1)
    search.fill('another')
    expect(reset).to_have_count(0)
    expect(page.locator('output')).to_have_count(0)
    expect(button('member')).to_have_count(0)
    page.evaluate("revoke()")
    assert page.evaluate("tabs({})") == {'sections':['My account','API keys','My businesses','Sponsorships']}
    page.evaluate("closeAccount()")
    assert page.evaluate("typeof tabs") == 'undefined'


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chromium', executable_path=os.environ.get('BROWSER_BIN'), chromium_sandbox=True)
        try:
            for width, height in ((390, 844), (1366, 810)):
                page = browser.new_page(viewport={'width': width, 'height': height},
                                        service_workers='block', has_touch=width < 600)
                page.set_default_timeout(5000)
                page.route('**/*', intercept)
                exercise(page)
                page.close()
                print('PASS', width, height)
        finally:
            browser.close()
