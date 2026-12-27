# Account Management

Open **System Tools → Account Management** in a signed-in WebOS desktop with this component enabled. **My account** changes the Chat display name, profile image and password. Change password verifies the current password and ends existing sessions. Images are cropped to 64 × 64 pixels before storage.

Accounts with the user-search permission also see **Manage users**. The backend checks each action separately. A moderator with the default grants can inspect users. An administrator can change reset retention, suspend or restore sign-in, issue a single-use password reset code valid for 15 minutes, and record requested mail settings. The public pilot’s installed mail policy applies until a mail change has been reconciled. Password reset codes belong in a private channel.

## My businesses

With two or more businesses, type part of a name or reference to narrow the list. The filter runs on this device and keeps the current selection. **Clear filter** or Escape restores the list. If names match, check the reference before choosing **Open**. Opening a business makes it active. **Open by reference** remains separate for a full reference.

An eligible signed-in person can register their own business or provision one for a client. The client accepts ownership. Each business starts with its own book and an empty regular CC wallet. Owners invite people by username and date their company or branch duties independently of customer, supplier, resident and employment relationships. A successor accepts before the departing owner’s authority ends. Existing team memberships remain visible under Team projects.

A bookkeeper can enter balanced opening amounts, the home currency, local calendar and effective date. The confirmation identifies the acting business and the payer before posting the 1 CC service charge. Accounting and Records reopen the same company statement, including the original signer and payment reference.

## Source and build

The entry point is `app.mjs`, which exports `mount(host)`. Its stylesheet is `style.css`. There are no app dependencies or compilation steps. Run `node --check app.mjs` and `node --check businesses.mjs` in this checkout. The WebOS viewer builder accepts `--account-management enabled` and packages both modules and the stylesheet in the app’s content-addressed directory. The app uses the signed WebOS Files gateway transport to reach the Accounts backend. The account service resolves permissions from the signed-in subject for each request.

The queue, database migration, reset behavior and rollout checks are documented in the WebOS checkout under `migration/ACCOUNT-MANAGEMENT-AND-MAIL-PLAN.md`.

## Access and recovery

Start at **My account**. **Manage users** appears for accounts with user lookup permission. Enter part of a username, choose Search and select the intended account. Editing the search clears the previous selection. Each reset code requires confirmation, replaces the earlier code and should be shared privately. Use **My account** to change your own password. Keep sign-in, retention and mail permissions separate.

A signed-in Desktop can run `list-account-sections` with `{}` on a mounted Account Management window. It checks the current profile through the same authorized request and tab selection logic as **My account**. The result contains a single `sections` array of tab labels. It never includes names, codes, keys, balances or profile data. Extra arguments, a closed window or a changed session cause an error. A new call reflects revoked permissions. Changes to other accounts still require interactive controls.

### Recovering from an interruption

If a profile request fails, use **Try again**. The app clears the previous section before loading the new one. If sign-in has ended and your name remains in the Desktop panel, close the window, sign out and sign in again.

### Checking an action

Review the recipient, payer, CC cap, covered services and expiration before offering a sponsorship. Cancelling leaves the form available for editing. Check the result of an interrupted request before changing the offer. Retrying the same request preserves its reference.

When creating an API key, provide a label so you can identify it later. Review the label before confirming. Store the displayed value privately, then select **Hide key**. Revocation and transcript deletion require separate confirmation. Deleting a transcript leaves usage totals in place.

## Chromium compatibility

On 12 December 2026, local WebOS tests in Chromium 141 passed on Intel UHD 620 at 390 and 1366 CSS pixels and on SwiftShader at 390, 820 and 1366. The narrow layouts used touch emulation. Ordinary, moderator and administrator tests exercised the local account service, including revocation, sign-in restoration, invalidated reset codes and command parity. Business and sponsorship tests used simulated responses. Production role changes and mail delivery were outside these tests.

Run `python3 tests/account_browser.py` with Playwright and Chromium installed to exercise the interface against in-memory roles.


The test in `tests/account_controls.py` used in-memory account and key data at 320, 390, 820 and 1366 pixels on both renderers. It covered validation, cancelling, retrying an interrupted offer and avoiding stale transcript results. Run it once with `--renderer gpu` and once with `--renderer software`. Clipboard access, real key issuance and live sponsorships remain outside this test.

## WebOS first-use checks on December 13, 2026

In **My businesses**, check who you are acting for before opening a company.
Opening a company selects it. **My account** returns to your settings and
keeps the current selection. **Use personal account** changes the selection.

The desktop checks compared the visible tabs with `list-account-sections`,
retried a failed profile load and followed Help back to the original search.
A synthetic business catalog tested the selection guidance. An ordinary
personal profile without the business grant hid that section. No real company
was selected and no owner privileges were exercised.

The local WebOS checks used Chromium 141 with an Intel UHD 620 and with
SwiftShader software rendering at 390 and 1366 CSS pixels. An 820 pixel
layout ran in software. Touch was emulated. Physical phones and assistive
technology still need separate trials.

## Searching My businesses

The local desktop rehearsal used 204 simulated businesses. A duplicate name
showed two distinct references. A reference fragment narrowed the list to
one choice. Enter left the active company unchanged. Escape and Clear filter
restored the list and focus without another request. The session did not
select a company. The shared list still respects each destination's access
rules. Separate real business workflows need further review.

The December 13 tests used Chromium 141 and an Intel UHD 620 at 390 and 1366
CSS pixels. SwiftShader software rendering ran at 390, 820 and 1366 pixels.
Touch was emulated. Physical devices and assistive technology remain open.

## Reviewing opening balances in WebOS

Open **Company books** in Accounting. When names match, filter by the
business name or reference and check the full reference before opening it.
Choosing a business changes the active workspace. Return to your personal
book when finished.

Before confirming an opening statement, check the acting business, payer,
amounts and service charge. If a field changes, select **Review opening
statement** again. An earlier quote cannot confirm the revised amounts,
even when the service charge is unchanged. Reopen the business to check
an accepted statement if the receipt fails to load.

The December 13, 2026 rehearsal used the Accounting dialog and simulated
services. Editing balanced EUR entries from 10 to 20 while a quote was
pending invalidated the old review. Only the revised entries reached the
simulation after confirmation. The account desktop checks covered a failed
profile load, a personal account and filtering 204 simulated businesses.
Both Intel UHD 620 graphics and SwiftShader passed in Chromium 141 at
390 and 1366 CSS pixels. SwiftShader also passed at 820. Mobile touch was
emulated. These checks do not certify a live payment, a physical phone or
screen-reader use.

Run `node --test tests/business-navigation.test.mjs tests/business-quotes.test.mjs`
for the navigation and quote regressions.

## Billing

Under **System Tools → Account Management → Billing**, look up a bill by number, request ID or exact ledger reference. Filter by service or status. A reservation temporarily reduces available credits. A released reservation and a separate charge for the same request are two stages of payment. Only the charge counts as spending.

Open a charged entry and select **Dispute charge**. Write an explanation, preview it and confirm. Check **Disputes** for the outcome. The list shows the net charge. Open the entry for the original charge, total refunded, remaining balance and individual decisions. The original charge stays in the history.

**Billing review** requires the server permission `billing.review`. Reviewers can see aging reservations, new disputes and late evidence. A reviewer cannot decide their own personal bill. Only a Treasury operator with review permission can refund a posted charge. For **Partial refund**, enter the amount to return in whole CC. Preview the wallet split and new net charge. Use **Refund remaining balance** to return everything left after a partial refund. A refund resolves an open dispute and leaves the original charge on the statement. An eligible inference hold can be waived or assessed using verified counts. Check the proposed amount and enter an explanation suitable for the customer. Each change requires a fresh preview and explicit confirmation.

The PostgreSQL gateway advertises these screens through `billingReview`. See [deployment and checks](https://github.com/CC-David-CC/WebOS/tree/webos/account-billing-review/deploy/billing-review). The app command list offers navigation discovery only.
