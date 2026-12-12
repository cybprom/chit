# Tally — screen flows

Frames live on two boards in `tally-design.pen` (same folder as this file): "Tally — Kitchen Table, final · part 1" and "… part 2".
Each frame is named `NN-screen-state` and exports as `<frame name>.png`.
A hollow ring on a frame marks the element tapped to reach the **next** frame in the same flow. In the `.pen` file, each ring is a node named "Tap" placed on the element it marks.
Frames with a step number (`-1-`, `-2-` …) are one flow, in order. Frames without one are standalone states.

## Rules the frames follow
- Terracotta marks your next money move and nothing else. Every row where you owe someone directly is your move, even when you are owed more overall, until a payment through the settlement plan settles it.
- The dark card marks something contested or something that could be lost, and nothing else.
- On your own phone you are "You". On everyone else's phone you are "Ade".
- Tally never asks "are you sure". Actions happen at once and can be undone.
- Leftover cents go one per person and rotate between expenses. The copy names everyone who gets one, and each of their shares shows the extra cent (8 sharing 42.50: 5.31 each, Maya and Sam 5.32).
- A main button repeats the words of the row it acts on: "Settle 5 debts 22.20" under a "Settle 5 debts" row, "Settle 2 debts 82.20" under two "You owe" rows, "I’ve sent Nkem 22.20" under "Pay Nkem A.".
- Never more than three terracotta rows on a screen. When "4 groups need you" is expanded, only the summary row keeps terracotta.
- Nothing is smaller than 12px. Header initials circles are 30px with 12px initials; "+N" is 12px.
- No clock times anywhere; history is told by cause ("while you were away").
- The When value always matches what the date sheet offers: Today, Yesterday, or a date.
- Placeholder and inactive text, calendar future days and empty amounts all use the colour variable `$placeholder` (#738177).

## 01 First run
- 01-first-run-name-empty
- 01-first-run-name-filled → "Continue as Ade" leads to 02-groups-empty
- Both first-run frames offer "I have an invite link" under the name field (for a move link or an invite from a friend)

## 02 Groups
- 02-groups-list-default
- 02-groups-empty
- Flow: four groups need you
  1. 02-groups-four-need-you-1-collapsed — tap the "4 groups need you" row
  2. 02-groups-four-need-you-2-expanded — only the summary row stays terracotta; the four group rows are plain. Tap the "Ski house, Jan" row
  3. 02-groups-four-need-you-3-opens-ski-house

## 03 Create group (states of one form)
- 03-create-group-empty → 03-create-group-missing-people → 03-create-group-adding-people → 03-create-group-editing-name → 03-create-group-ready
- 03-create-group-currency (sheet opened from the Currency row)

## 04 Invite, edit name, join
- Flow: invite
  1. 04-invite-1-balance-tap-people — tap the header circles
  2. 04-invite-2-people-list — tap Theo B.
  3. 04-invite-3-person-sheet — tap "Invite Theo"
  4. 04-invite-4-share-link — tap Messages
  5. 04-invite-5-message-compose — tap Send (system messaging app)
  6. 04-invite-6-people-list-theo-invited
- Flow: edit name
  1. 04-edit-name-1-person-sheet — tap "Edit Theo’s name"
  2. 04-edit-name-2-editing — tap "Save name"
  3. 04-edit-name-3-result
- Flow: join (Theo’s phone)
  1. 04-join-1-link-opened — tap "Use a different name"
  2. 04-join-2-different-name — tap "Use this name"
  3. 04-join-3-renamed — tap "Join as Theo Brandt"
  4. 04-join-4-joined (online)
  5. 04-join-5-waiting-for-signal (the same tap with no signal)
  6. 04-join-6-link-expired (opening an expired link instead of step 1)
  7. 04-join-7-others-see-new-phone-joined (Ade’s phone afterwards: "A new phone joined as Theo Brandt · was Theo B. · joined from Priya’s invite while you were away")

## 05 Balance
- 05-balance-four-people, 05-balance-four-people-conflict
- 05-balance-nine-people-settle-5-debts (default once there are 4+ debts; button "Settle 5 debts 22.20"), 05-balance-nine-people-expanded (button "Settle 2 debts 82.20")
- 05-balance-no-expenses
- Flow: history — 05-history-1-balance-tap-see-all (tap "See all") → 05-history-2-history
- Flow: settle — 05-settle-1-balance-tap-settle-up (tap "Settle 5 debts 22.20") → 05-settle-2-plan (same screen as 09-settle-1-action-view)

## 06 Add expense
- States of the form: 06-add-expense-empty → -typing → -pick-who-shared → -ready; -extra-cents-several; -several-payers; -other-currency
- Sheets: 06-add-expense-split-equally, -exact-left-to-assign, -percentage, -sheet-currency, -sheet-when, -sheet-paid-by, -sheet-several-payers
- Flow: saved offline — 06-add-expense-saved-1-tap-add (tap "Add 42.50") → 06-add-expense-saved-2-back-on-balance
  - On that balance: owed to you 15.58 overall. "You owe" shows Priya 59.48 and Theo 13.28 as terracotta rows (your moves). The six who owe you (Inés 39.72, Maya 19.73, Jonas 14.72, Sam 4.73, Nkem 4.72, Hanna 4.72; 88.34 in all) are a compact quiet list. The main button is terracotta "Settle 2 debts 72.76"; Add is plain. 07-expense-1 is the same screen.
- Fondue night, 42.50 split nine ways: 4.72 each; the extra 0.02 goes on Maya’s and Sam’s shares, one cent each. Other currency, CHF 45.02: 5.00 each; the extra 0.02 goes on Jonas’s and Hanna’s shares.

## 07 Expense detail
1. 07-expense-1-balance-tap-expense — tap the "Fondue night" row
2. 07-expense-2-detail — tap Edit
3. 07-expense-3-edit — tap "Save 46.00"
4. 07-expense-4-edited — tap Remove (removes at once; Tally never asks "are you sure")
5. 07-expense-5-removed — tap "Put it back"
6. 07-expense-6-restored

## 08 Conflict
1. 08-conflict-1-balance-tap-choose — tap "Choose a version"
2. 08-conflict-2-decision — tap "Keep Maya’s 150.00"
3. 08-conflict-3-resolved
- Standalone: 08-merged-no-clash, 08-not-counted-unknown-person (an expense is never saved without a rate, so there is no foreign-currency case)

## 09 Settle
- Flow: claim and confirm
  1. 09-settle-1-action-view — tap "I’ve sent Nkem 22.20"
  2. 09-settle-2-claim-payer (Ade’s phone)
  3. 09-settle-3-claim-payee (Nkem’s phone) — tap "Yes, it arrived"
  4. 09-settle-4-confirmed-history (Ade’s phone)
- Flow: audit — 09-settle-audit-1-tap-every-position (tap "See every position") → 09-settle-audit-2-every-position
- Standalone: 09-settle-nothing-to-simplify (Flat 4B)
- Flow: money that never arrived (branches from step 3 above)
  1. 09-never-arrived-1-payee-taps-not-yet — tap "Not yet" (Nkem)
  2. 09-never-arrived-2-payee-waiting (Nkem)
  3. 09-never-arrived-3-payer-sees — tap "Put it back" (Ade)
  4. 09-never-arrived-4-put-back (Ade)
- Flow: reopening a settlement
  1. 09-reopen-1-history-tap-settlement — tap the settlement line (Ade)
  2. 09-reopen-2-settlement-sheet — tap "Ask Nkem to reopen it"
  3. 09-reopen-3-ask — tap "Ask Nkem"
  4. 09-reopen-4-pending (Ade)
  5. 09-reopen-5-payee-asked (Nkem) — "Reopen it" leads to 6a, "Leave it closed" to 6b
  6. 09-reopen-6a-reopened / 09-reopen-6b-left-closed (Ade)

## 10 Sync footer in context
- 10-sync-1-saved-on-this-phone, -2-held-offline, -3-catching-up, -4-up-to-date
- 10-sync-5-storage-risk — tap "Not now" → 10-sync-6-storage-risk-folded
- 10-sync-7-ines-adding

## 11–13 Reference
- 11-interaction-states, 11-long-text (how long names, labels and totals behave), 12-wide-balance-laptop, 13-tokens (the specification)

## 14 Install guide
Why: a phone is much less likely to wipe the storage of an app on the Home Screen than a browser tab's, so installing protects entries. The guide is always quiet: a white card or a plain row, never terracotta, never a money move, never full screen.
On iPhone, in any browser, the Home Screen app shares no storage with the browser. Installed Tally starts empty, like a new phone, so your groups move across with one move link. The iPhone guide says "your browser", never a browser's name. The browser frames are drawn in Safari as an example. On Android, Chrome installs in place and keeps everything.
- The card appears on the balance after the first expense is saved, above Add / Settle, and only when Tally is not installed. It says "Add Tally to your Home Screen", then "So this phone keeps your entries safe. It opens like any other app.", with "Show me how" (or "Install Tally" on Android) and "Not now". There is no ×.
- Flow: iPhone, no groups yet
  1. 14-install-ios-new-1-first-run — a quiet card under the name field: "On iPhone? Add Tally to your Home Screen first" / "The Home Screen app starts empty, so do it before you add anything." Tap it
  2. 14-install-ios-new-2-groups-empty — the same card above "Start a group". Tap it
  3. 14-install-ios-new-3-steps-sheet — both open this sheet: "Three taps in your browser", then tap Share, tap "Add to Home Screen", tap "Add", each with a small drawing of the control. Tap "Got it", then the Share steps (14-install-ios-4 and -5)
  4. 14-install-ios-new-4-opened-from-home-screen — the installed app opens on first run
- Flow: iPhone with groups. Part 1, add to Home Screen
  1. 14-install-1-card — tap "Show me how"
  2. 14-install-ios-2-move-sheet — "The Home Screen app starts fresh": it shares nothing with your browser and opens empty, like a new phone; one link brings all your groups across. Four steps: wait until it says "Up to date"; tap Share, then "Add to Home Screen", then "Add"; here, copy your move link (your own sheet, "Move to another phone"); in the Home Screen app, "I have an invite link", paste, and all your groups join. It also says to keep using Tally in the browser until the Home Screen app has your groups. Tap "Start"
  3. 14-install-ios-3-up-to-date-tap-share — the sync footer reads "Up to date"; tap Share
  4. 14-install-ios-4-add-to-home-screen — the browser's share sheet; tap "Add to Home Screen"
  5. 14-install-ios-5-tap-add — the system "Add to Home Screen" screen; tap "Add"
  6. 14-install-ios-6-home-screen-back-to-browser — Tally is on the Home Screen, empty for now; go back to the browser
- Flow: iPhone with groups. Part 2, move with one link
  7. 14-install-ios-7-your-sheet-tap-move — in the browser's Tally, your own person sheet (header circles, then You). Rows: "Edit your name", "Move to another phone" (smartphone icon), "Add to Home Screen". Tap "Move to another phone"
  8. 14-install-ios-8-move-link-copy — one link for all 9 of your groups, "Only for your own phones: whoever opens it joins every group as you, Ade." Only "Copy" and the phone's Share button. Tap Copy
  9. 14-install-ios-9-home-screen-app-tap-invite-link — the installed app's first run; tap "I have an invite link"
  10. 14-install-ios-10-paste-join-all — the pasted link, "You're moving 9 groups to this phone as Ade" with the groups named and "Everything that reached the others comes across."; tap "Join all 9 as Ade"
  11. 14-install-ios-11-home-screen-app-group-list — lands on the group list with every group, up to date
- Flow: Android (Chrome), unchanged
  1. 14-install-android-1-card — tap "Install Tally"
  2. 14-install-android-2-browser-prompt — Chrome's own install prompt; tap Install
  3. 14-install-android-3-installed — opens as an app with no card; the footer is the normal sync footer ("Saved on this phone" etc.)
- Flow: not now
  1. 14-install-not-now-1-tap-not-now — tap "Not now"
  2. 14-install-not-now-2-card-gone — the card is gone and doesn't come back on the balance. Tap the header circles, then You
  3. 14-install-not-now-3-your-person-sheet — your own person sheet (no invite button, no body text) has three rows: "Edit your name", "Move to another phone", and a quiet "Add to Home Screen". It opens the same guide (the move sheet on iPhone, the browser prompt on Android). The row is hidden once Tally is installed.
- Storage risk: the dark storage-risk card (10-sync-5) gains one line when Tally isn't installed
  - 14-install-storage-risk-android-not-installed — "Adding Tally to your Home Screen helps this phone keep them." with "Show me how", which opens the guide
  - 14-install-storage-risk-iphone — only "Get signal to send them.", with no link and no divider (installing wouldn't help: the Home Screen app starts empty)
- Standalone: 14-install-already-installed — already installed: nothing shows (the footer is the normal sync footer)
- Once Tally is installed, nothing about installing shows anywhere: no card, no footer wording, no row in your person sheet, no line on the storage-risk card.
