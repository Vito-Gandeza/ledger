# Ledger

Envelope budgeting for instalment loans and credit cards. One static HTML file, no build step,
no build step. Everything you enter is stored in your own browser's `localStorage`; turning on
sync additionally mirrors it to a row in Supabase keyed by a code only you hold.

## What it does

- **Six tabs.** Today (the headline, what is due next, funding and the weekly outlook),
  Wallets, Cards, Loans, People and Camera. A sidebar on a wide screen, a tab bar on a phone; each tab
  has its own link (`#/cards`), so Back walks through them, and the app reopens on the last
  one. A red count on Today means payments are overdue.
- **+ New** starts anything from any tab: a card purchase, another purchase, a debt, money
  moved between wallets, a loan, a card, a wallet section or a wish.
- **Search and keys.** Ctrl/Cmd+K, `/` or the magnifier finds any wallet, loan, card, person,
  debt, purchase or wish and takes you to it; it also runs actions. 1–6 switch tabs, N opens
  New, Ctrl/Cmd+Z undoes, `?` lists every shortcut.
- **Every change can be undone.** A change you make says what it did at the bottom of the
  screen, with Undo. Deletes ask first in the app's own sheet.
- **Money fields do sums.** `1200+350`, `1500*3` or `2500-180` in any amount or balance.
- **On a phone.** Forms are sheets that swipe down to close. Swipe a payment, statement or
  debt left to mark it paid or settled, right to edit it. Drag a wallet section by its grip to
  reorder it (arrow keys on the grip do the same).
- **Camera: can I buy it on BillEase without going below zero?** Set the price, down payment,
  term (6, 9, 12, 18 or 24 months) and weekly or fortnightly repayment, exactly as BillEase's
  checkout offers them. The tab quotes BillEase's payment to the peso (an amortised loan at
  0.96% a week, checked against 60 quotes from its checkout), then walks every day from today:
  your wallets, the allowance, every payment already scheduled, and the camera. It says whether
  you stay above a cushion you choose, shows where the lowest point falls, rates all ten
  term-and-frequency options at once, and "Find the best plan" picks the cheapest one that
  never dips below the cushion. Money people still owe you is drawn hatched on the weekly chart
  and is never counted unless you say when it will arrive. "Add to my loans" turns the plan into
  a real loan, so Today, Loans and the weekly outlook include it.
- **An allowance that never misses.** Turn on "Add it for me automatically" (in the Camera tab,
  or by editing the allowance wallet) and each allowance date is added to that wallet by itself,
  once, with no confirming. It starts with the next allowance, so nothing is added twice, and
  catches up at most 8 missed weeks if the app was closed.
  An allowance saved before this existed becomes automatic once; switch it off in the same place.
- **Demo without risk.** `?demo` (or "Look at a demo" on the welcome screen) opens a sample
  ledger that never reads or writes this browser's data or the cloud.

- **Brand colour and logo.** Every wallet and card takes a colour and an optional image, set
  from its edit dialog. Logos are downscaled to 96px before they are stored, so they sync with
  everything else. Unset providers get a suggested colour, or a stable one derived from the name.
- **Wallets with sections.** A main bank wallet holds named sub-sections ("envelopes") whose money
  the main wallet cannot spend until you move it. Reorderable. One section is marked the allowance
  pool — the place your income lands and every top-up is drawn from.
- **Balances are kept by hand.** The money itself moves in your bank and e-wallet apps; the
  app records it. Tap any balance to type the new figure — Enter or tapping away saves, Escape
  backs out, and an empty entry changes nothing. For money moved between two of your wallets,
  **Move money** changes both balances in one step. Every instalment and statement is settled with a one-tap "Paid" that records
  the payment and leaves the wallets alone; a card statement can also be marked part-paid, with
  the rest carried to the next cycle. A statement whose due day is at or before its billing
  day (billed the 25th, due the 5th) is due the month after.
- **Loans from people, and what loans cost.** A loan can come from an app or a person. Give an
  app loan the amount you actually received and it shows the interest, the markup on top, and
  an effective yearly rate — the markup alone hides time, and 16% over ten weeks is a very
  different loan from 16% over a year. A loan from a person is interest-free.
- **Instalment loans.** Weekly, fortnightly or monthly schedules. Link a loan to a section and the
  section reports how far it stretches: `Covers 12/14 · ₱67.55 more covers all 14`.
- **Credit cards.** Drawn as an actual card in the issuer's colour, with your own logo if you
  add one. Log purchases against a limit. Statements are derived from the purchases and a
  statement/due day pair, so a purchase made after the cut-off correctly rolls to the next cycle.
  Partial payments carry the remainder forward.
- **Fund the envelopes.** Given a window, it computes the per-envelope top-up needed, ordered by
  which loan bites first. Move each one in your bank app, then tap **Moved** (or "Moved them
  all"): the envelope gains it and Myself, then the main wallet, loses it.
- **How much of a card is yours.** Each card splits what is still to pay, and everything
  ever spent on it, into your part and everyone else's, using the debts linked to its
  purchases. Carried-forward remainders are left out of the all-time figure, since they are a
  balance moved between statements rather than new spending.
- **Owed to you.** Debts other people owe you, grouped under a profile per person so several
  debts from the same person stay together. A debt can be linked to the purchase you paid for,
  on a card or not, in which case its amount and description come from that purchase and follow
  any edit to it. If you only covered part of a shared bill, set their share — half, a third,
  a quarter, or an amount you type — and the share follows the purchase too. Because a card-backed debt is already counted as a liability, the section
  never moves the headline number until the money is actually in a wallet. Each person has a
  bar filling toward everything they have owed you, and debts that have been paid back fold
  away into a history — with who paid what back — rather than disappearing.
- **Other purchases.** Things you paid for outside a card — cash, e-wallet, a transfer. A record
  only, it never changes a wallet; it exists so a debt can link to it and take its amount,
  description and split from it, exactly as card purchases work. It shows how much of what you
  spent was yours and how much was others'.
- **Send someone what they owe.** "Send" on a person makes an image of their open debts — each
  with its split and where it was paid — the total, and your payment QR, then hands it to your
  phone's share sheet. Upload a screenshot of your receive-money QR once under "Your QR": the
  code is read out of the image and kept as a few hundred bytes of text in your own synced
  data, never in this repository, and redrawn cleanly on every image. It is drawn dark on a
  white tile with a full quiet zone, because a code a banking app cannot read is worse than
  one that does not match the theme. The QR reader and writer are loaded from jsDelivr (pinned
  versions) only when you use this, so an ordinary page load never fetches them.
- **Assume settled.** A switch in the header recomputes every stock of money in the app as if
  the debts owed to you had been paid. Cash someone owes you becomes spendable; something you
  fronted on a card does not, because that repayment goes straight back out to the card — it
  is cancelled against the exact statement it will cover, so the projection neither inflates
  beforehand nor dips on the due date. Off by default, because a figure counting money you
  have not been given yet is a figure that lies. Rates are never touched: a repayment is a
  one-off, not income that arrives every week.
- **Wishlist.** Things you are saving for, each with a progress ring and a date you can
  afford it by. Progress is measured against the total across every wallet. If somebody else
  is putting in part of the price, set the percentage they cover and only the rest counts as
  yours to find — the ring, the date and the list total all follow that figure, not the
  sticker price. The date is found
  by walking the projection week by week until the money is actually there, rather than
  dividing by an average — obligations are lumpy, and an average assumes you save the worst
  week's surplus every week. The headline rate excludes the overdue backlog, which is a
  one-off debt rather than a weekly cost.
- **Catching up.** Anything past its due date is treated as one backlog to clear rather than
  part of any week: it comes off the weekly projection's opening balance and gets its own
  section, grouped per loan and ordered oldest first, with how long it takes to clear at
  everything you can spare. Before this, twelve late payments buried the ongoing rhythm
  underneath them in week one.
- **Payment timeline.** A month calendar with per-loan colour dots and per-day totals. Tap a day
  for its breakdown.
- **Projection chart.** Eight weeks of closing balance as a column chart above the weekly rows.
- **Safe to spend.** Allowance left after every envelope is topped up before the next allowance lands.
- **Weekly outlook.** Eight rolling weeks, each expandable into the payments that make up its
  cost. Week one carries everything already overdue, and an allowance is only counted as
  incoming income while it has not been claimed — a claimed one already sits in the balance.

## Invest (`invest/`)

A companion page for a Gotrade (US stocks) account, linked from Ledger's top bar. It reads
Ledger's data on the same device (and, with sync on, Ledger's cloud copy) but never writes it.

- **Your plan.** Pick a starting mix (or your own), drag the weekly amount, deposit cadence,
  assumed return and horizon, and the compounding chart, milestone tiles and year-by-year table
  follow live.
- **Wishlist.** Each Ledger wish is timed two ways: investing on the plan and withdrawing, vs
  saving the same pesos in the bank. Short goals usually come out ahead in the bank.
- **Where your money is.** Bank → Gotrade cash → funds, with each arrow (deposit, buy, dividend,
  sell, withdraw) explained and tappable to log it. A glossary covers every term on the page.
- **What to do now.** Overdue payments and "cash minus 30 days of dues minus a buffer" from
  Ledger come first; then uninvested Gotrade cash; then the next scheduled deposit.
- **Deposits & fees.** The ₱45 flat fee against the return lost while cash waits, per cadence,
  plus a calculator for one deposit at Gotrade's rate vs the ECB mid-market rate.
- **What to buy.** Splits cash toward the plan's weights (e.g. `VOO 90, NVDA 10`), buying only.
  Optional dip tilt: a fund some % under its 52-week high gets double weight that round.
- **Holdings, market watch, compounding projection, activity log.** Everything is derived from
  the logged deposits, buys, sells, dividends and withdrawals.
- Prices come from `/api/chart` in `worker.js`, a Cloudflare Worker proxying Yahoo (it blocks
  browser calls), cached for 10 minutes. Locally, `npx wrangler dev` serves the site and runs it;
  `npx serve` serves the site without prices.
- Sync: the Invest row's code is derived from Ledger's sync code, so a linked device gets it
  with no extra setup, in its own row.
- Self-check: `invest/?test`.

## Layout

Plain classic scripts loaded in order — no modules, no build step, so it still opens
straight from disk:

| File | What lives there |
|---|---|
| `index.html` | Markup and the whole stylesheet |
| `data.js` | Money and date model, migration, storage, sync, selectors |
| `render.js` | Everything that computes a view and draws it |
| `whatif.js`, `camera.js`, `cash.js` | The Camera tab: what-ifs, the BillEase plan, cash and loans |
| `app.js` | Dialogs, event wiring, boot, self-check |
| `ux.js` | Search, toasts with Undo, confirm sheets, sums in fields, swipe, drag, Move money |
| `motion.js` | Sounds, entrance motion, the Glance rail |
| `worker.js` | Cloudflare Worker: serves the files and `/api/chart` |

## Running it

Open `index.html`. That is all — there is no toolchain.

Hosted on Cloudflare Workers at https://ledger.arch-coverage.workers.dev: `npx wrangler deploy`
from this folder. `.assetsignore` keeps the repo internals and every `.json` off the site.
The older Vercel address still serves the same files from GitHub pushes, and `vercel.json`
sends its `/api/chart` to Cloudflare.

It works offline and installs to a home screen (service worker + web manifest). On iOS:
Share → Add to Home Screen. Bump `CACHE` in `sw.js` on each release.

## Data

- **Export backup** writes a `ledger-<date>.json` file.
- **Import** reads one back, on any device.
- **Sync** (optional): a random code mirrors the ledger to one row in Supabase; enter the same
  code on another device to link it. Each device checks the cloud when it opens, when it comes
  back on screen and when it reconnects, and sends nothing it has not checked against. Edits are
  sent when the app is hidden. If both a device and the cloud changed, the newer cloud copy is
  shown and the device's own copy is kept aside, one tap away. Other tabs pick up each other's
  saves. Reset clears this browser only and unlinks its sync code.
- `*.json` is gitignored so a backup can never be committed by accident.

## Tests

The money and date logic has assertions built in. Open `index.html?test` and read the console —
every line should start with `ok:`. It covers month-end clamping, statement-cycle boundaries,
envelope coverage, rounding, schema migration, sync decisions, reordering, moving money,
top-ups and sums in money fields.
