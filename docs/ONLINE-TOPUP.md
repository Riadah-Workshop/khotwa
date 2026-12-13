# Online wallet top-up

A parent can add money to a child's cafeteria wallet by paying online (mada, Apple Pay, STC Pay, cards) instead of making a bank transfer and sending a picture of the receipt for a person to approve.
The bank-transfer path is **unchanged and stays**: online payment is an extra card on the "Add credit" screen of the website and the iOS app, and it is only shown when the owner has switched it on.

## What the parent sees

1. **Add credit → Pay online**: pick an amount (10 to 1000 SAR, in one go), tap **Pay now**.
2. The payment provider's own page opens (on the website the browser goes there; in the iOS app it opens in a sheet). The card is typed there. Khotwa never sees a card number.
3. After paying, the parent comes back: a banner says the payment was received and the balance is updated within seconds.
   In the iOS app the parent closes the sheet (the website's sign-in page may show inside the sheet after paying, because the sheet is Safari and does not share the app's session; it is harmless, just tap **Done**) and the app asks the server what happened.

## How the money is made safe

The website **never believes what it is told**. Neither the parent's return to the site nor the provider's call to the website credits anything. They only make the website *ask the provider itself*, with the secret key, about the invoice it created:

| Check | Where |
|---|---|
| The invoice exists, is **paid**, is in **SAR**, for **exactly** the amount we asked | `lib/fushati/online-topup.ts` (`settleOnlinePayment`) |
| The wallet is credited by **one ledger row** whose reference is our own payment id; the ledger's `UNIQUE(entry_type, reference_id)` makes a second credit impossible, even for two calls at the same moment | same, and `drizzle/0027_fushati_cafeteria.sql` |
| A forged or replayed call to the webhook credits nothing: the address carries a signature (HMAC of the payment id with `KHOTWA_SESSION_SECRET`) that only this site can make, the body of the call is never read, and the answer comes from asking the provider | `app/api/webhooks/moyasar/route.ts` |
| The provider could not be reached: nothing changes, the webhook answers 503 so the provider retries, and the parent's next look credits it | `settleOnlinePayment` |
| Any look at the parent's top-up screen also settles that parent's open payments, so money is credited even when the provider's call never arrives | `settleParentOpen` |

Odd cases are never guessed. They are marked **review** and nothing is credited or taken back by itself:

| Case | Status / note | What a person does |
|---|---|---|
| Paid, but the amount or currency differs from what we asked | `review` / `amount_mismatch` | Check in the provider's dashboard; refund or credit by hand. |
| Paid while the child's cafeteria account was switched off | `review` / `account_inactive` | Switch the account on again: the next look credits it by itself. |
| Refunded by the provider **after** we credited | `review` / `refunded_after_credit` | Decide whether to take the amount back (the child may have spent it). |
| Refunded before we credited | `refunded` | Nothing: no credit was made. |
| Failed, cancelled or expired | `failed` | Nothing. |

Limits: 10 to 1000 SAR per payment; at most 3 open payments per wallet; at most 20 attempts per parent per day. The invoice expires after 60 minutes.

Not shared with the provider: the parent's phone number, the child's name, the school. The invoice description is "wallet top-up (a short reference)".

The cafeteria's **Top-ups** report now also shows the online payments that were credited (count and amount, by the day they were paid), next to the bank transfers.

## What the owner has to do (nothing is switched on until then)

1. **Open an account with the payment provider** (Moyasar, <https://moyasar.com>) as the business that receives the money, and complete its activation. The business decisions are yours: which legal entity is paid, **how the money reaches each cafeteria** (settlement to one account, then paid out to cafeterias, or an account per cafeteria), the provider's fees and who bears them, and refunds policy. Khotwa only records the payment and credits the wallet; it does not move money to cafeterias.
2. In the provider's dashboard copy the **secret key** (starts with `sk_test_` for the test mode, `sk_live_` for real money). **Do not send it in chat, an issue or a pull request.**
3. In Coolify, for the Khotwa application, add the variable `MOYASAR_SECRET_KEY` with that key. Also make sure `KHOTWA_APP_URL` is the exact public https address (`https://khotwa-ksa.com`), as it already is for invitation e-mails: it is where the parent comes back to and where the provider calls.
4. **Redeploy.** The new table (migration `0045_online_payments.sql`) is created at start.
5. **Test first with the test key**: the card then shows "Test mode: no real money is charged". Pay with the provider's published test cards and check the balance, the statement and the cafeteria's Top-ups report. Then replace the key with the `sk_live_` one and redeploy.
6. No webhook has to be configured in the provider's dashboard: each invoice carries its own signed call-back address.
7. To switch online payment off: remove `MOYASAR_SECRET_KEY` and redeploy. The card disappears; payments already made stay in the wallets.

## What could not be tested here

The provider's real API (the invoice request and answer, Basic-auth with the key as user name and an empty password, the call-back to `callback_url`) was written from the provider's public documentation and exercised against a **fake provider** in `scripts/test-online-topup.mjs`; no real payment was made. The first test-mode payment (step 5) is the real check. If the provider's answers differ from the documentation, the effect is safe: the website only credits on a clearly "paid" invoice of the exact amount, and anything else stays waiting or goes to review.

The iOS sheet and the web return banner could not be run in this workspace; they compile and run in the pipeline (the iOS tests cover the models and helpers, the browser tests cover the website).

## Files

* `drizzle/0045_online_payments.sql`: the `fushati_online_payments` table (one row per attempt; part of the cafeteria cleanup, backup and delete checks).
* `lib/fushati/payment-rules.ts`: amounts, the provider's request and answer shapes, the signed address. No database.
* `lib/fushati/online-topup.ts`: start a payment, settle a payment, list a parent's payments.
* `app/api/fushati/topup/route.ts` (parent only) and `app/api/webhooks/moyasar/route.ts` (public, signed).
* `app/parent/online-topup.tsx` (card and return banner), `ios/Khotwa/Features/Cafeteria/OnlineTopUpCard.swift`, `ios/Khotwa/Core/OnlinePayments.swift`.
* Tests: `scripts/test-online-topup.mjs` (rules, the routes against a fake provider, forged/replayed/late/partial/refunded cases), `ios/KhotwaTests/OnlinePaymentsTests.swift`.
