# Product

<!-- Keep this true: a change to what Finio does, who it is for or its limits updates this file too. See "Keep these docs current" in CLAUDE.md. -->

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Individuals in India tracking personal money day to day on their phone (the installed PWA or the native Android app), then reviewing it monthly. They log spends and income, watch budgets, and keep tabs on cards, loans/EMIs, FDs/RDs, investments, goals, and money lent or owed to people. Mobile is primary; tablets get a slim side rail and desktop a full sidebar.

## Product Purpose

Finio is a privacy-first personal finance app: a web app (PWA) and a native Android app with the same features, sharing one backup format. The web app is the reference, which is why the platform above is web. It lets someone record and understand their money without having to hand data to a server or link a bank. Success is a user who logs transactions habitually and trusts the numbers (balances, budgets, net worth, forecast) without friction.

## Positioning

- Offline-first: finance data lives on the device; the app works fully signed-out with no auth gate on any route.
- Self-hostable: the optional PHP/MySQL backend (cloud backup, optionally end-to-end encrypted, and always-encrypted sync between one person's devices) can be run by anyone on ordinary shared hosting.

## Operating Context

Used in short, frequent sessions (quick add of an expense, often via the FAB, share-target from SMS, or manifest shortcuts) and in longer monthly reviews (analytics, year in review, budgets). Both apps have reminders, an optional PIN/biometric screen lock, an optional PIN before hidden amounts are shown, and local auto-backups. Android adds a home-screen widget and a Quick Settings tile.

## Capabilities and Constraints

- Web: React 19 + TypeScript + Vite + Tailwind CSS 4 + shadcn/ui (base-nova, @base-ui/react); Zustand stores persisted to localStorage; hand-written service worker. Android: Kotlin + Jetpack Compose, data in JSON files on the device.
- INR only; financial months honour a user-set start day; transfers, splits, refunds, templates, recurring rules, loans, deposits, investments and property, goals, debts, merchants, bill calendar, net worth snapshots, forecast, insights, year in review. A transactions-only mode keeps no balances.
- No bank connection or aggregation. Entries are typed in, shared from a bank message, or imported from a statement file (CSV, .xls, .xlsx) read on the device. Finio does not read notifications or SMS: Play Protect blocks a downloaded APK that can (docs/payment-inbox.md).
- Investment values are entered by hand; there are no live prices.
- Sync is optional, per device, needs a cloud account and is always encrypted. It keeps one person's own devices the same; households and shared ledgers are not planned. There is no push: another device catches up when it next syncs, and the web app cannot sync while closed. Cloud backup is separate, a daily copy.
- Receipt photos and subcategories are not built (docs/sync-receipts-subcategories.md).
- Terminology: accounts, transactions, categories, labels, budgets, recurring, templates, goals, debts, loans, merchants, investments, bill calendar, refunds, statements.
- The lock is a screen gate, not encryption; the UI says so.

## Brand Commitments

Name: Finio. The visual world is **Mudra** (adopted 2026-10-04, replacing the earlier "Focus" ledger look): the app is printed the way a rupee note is, with guilloche linework, microprint, a windowed colour-shift thread, denomination tints, frosted glass and soft gradients. design.md is the authority on how it is built. Mudra is the default; Shunya, Bidri, Khilona, Dabba, Patang and Sphatik are optional looks the user can pick on either app.

- Chosen by the owner from three prototyped directions (Kaanch, Mudra, Gulal), in both light ("note paper in daylight") and dark ("the note under a UV lamp"); both modes are first-class.
- Familjen Grotesk (the banknote numeral) sets page titles, dialog titles and headline money; Instrument Sans sets everything people read or type.
- An account's note tint is decided by its account type, never by its user-chosen colour: savings ₹500 stone, card ₹2000 magenta, FD/RD ₹200 yellow, cash ₹10 chocolate, investment ₹50 blue.
- The add-transaction button is a single-hue ₹100-lavender coin, never multicolour.
- Ornament never outranks a figure: rosettes, sheen and microprint stay faint enough that every number reads first (Product Principle 2).

## Evidence on Hand

Real in-repo assets only: README.md, design.md, a deterministic sample dataset (`web/src/data/sampleData.ts`), `web/dummydata.json` and the app screenshots in `web/public/landing/`. No testimonials, customer logos, benchmarks, or store ratings exist; do not fabricate them.

## Product Principles

1. The user's data stays theirs: local by default, cloud strictly optional. Sync is always end-to-end encrypted, and the user can turn the same on for backups.
2. Numbers must be trustworthy and legible before they are attractive.
3. Logging a transaction should take seconds, one-handed on a phone.
4. Indian money reality (INR, UPI, EMIs, FD/RD, salary-cycle months) is native, not a localisation afterthought.
5. Honest about limits (e.g. the lock is not encryption).

## Accessibility & Inclusion

Charts that carry information are paired with a real data table; honour prefers-reduced-motion; icon-only controls carry labels. No formal WCAG target was specified.
