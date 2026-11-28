# Cafeteria administrator subscription

Only the **cafeteria administrator** (Fushati administrator, the owner of the cafeteria) pays, monthly or yearly.
The school manager, the Student Affairs Agent, cafeteria agents and parents are free and never see any of this.
The system administrator sets the prices and approves the payments.

Rules: `lib/fushati/subscription.ts` (pure, tested). Route: `app/api/fushati/subscription/route.ts`.
Screens: `app/fushati/subscription-panel.tsx` (tab "Subscription" and the reminder row), words in `app/fushati/subscription-ui.ts`.
Tests: `scripts/test-cafeteria-subscription.mjs`. Tables: migration `0035_fushati_subscriptions.sql`.

## Off by default

A fresh or upgraded system has subscriptions **off**. While off, nobody is warned, charged or shown a price, and the
cafeteria administrator has no Subscription tab. The system administrator turns it on in the Subscription tab, after
entering at least one price and a complete bank account (bank, beneficiary, IBAN). Before turning it on he can give free
days or exempt anyone, so nobody gets a warning by surprise.

## How a subscription works

* The subscription belongs to the **cafeteria administrator account** (not to a cafeteria).
* A subscription is an **end date** (the last covered day). Paying adds a period after the later of today and the current
  end date, so paying early loses nothing. A month ends on the same day of the next month (a short month ends on its last
  day).
* States: `none` (never covered) → `active` → `ending` (inside the reminder window, default 14 days) → `grace` (the end
  passed, inside the grace period, default 7 days) → `expired` (grace over). `exempt` is never charged or warned.
* **Nothing is ever blocked.** An expired subscription only shows the warning: no cafeteria, sale, menu, report, staff or
  transfer function checks the subscription.

## Paying

The cafeteria administrator chooses monthly or yearly and how many, sees the amount due and the bank account, transfers
the money, then attaches the screenshot (PNG / JPG / WebP / PDF, up to 4 MB; a big photo is shrunk first) and enters the
bank reference. The file's real type is checked by its bytes; the same reference can never be used twice. One payment
waits at a time. The file is private: only the administrator who sent it and the system administrator can open it.

The system administrator sees the payments waiting (and a reminder row on every tab), checks the bank, and approves or
rejects (with a reason the administrator sees). Approval extends the end date once, even if pressed twice. A decision is final.

## What the system administrator can do for any administrator

* give **free days** (1–366; two free periods given at once both count);
* **extend** by hand (months or years, the same as a payment);
* set the **exact end date**;
* **exempt** the account (with a note) and remove the exemption.

Every change, approval and rejection is written to the audit log. Prices, the grace period and the reminder window can be
changed at any time; a payment keeps the price it was made at.

## Not built (decided later)

* Warnings by e-mail: there is no scheduler in the system yet, so warnings are shown in the screens only.
* A real payment gateway: payment is by bank transfer and approval by hand, like parents' top-ups.
