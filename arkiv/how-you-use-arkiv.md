# How CeaseNet uses Arkiv

Arkiv is not a log here. The gate decides from what it reads, and every public page is read straight from Arkiv in the browser.

## Filters

| Query | Who runs it | What the user sees because of it |
|---|---|---|
| `ceasenet.recall` where `$creator` is any key on the owner's trust list | Each agent's gate, before every task and every 2 seconds in the demo | A tool turns from "Allowed" to "Blocked". A record from any other key is never even read, so a fake STOP changes nothing |
| `ceasenet.trust` where `$creator` is the owner, newest `seq` first | Each gate | An owner changes whom they obey, and it takes effect at the next check. In the demo, the Bandra Freight card keeps sending after a STOP until its owner follows the maker |
| `ceasenet.endorse` where `recall` is one of these warnings and `$creator` is the verifier | Each gate, and the recall page | "2 of 3 people confirmed" on the page. At 3, the tool moves to "Needs a human" |
| `ceasenet.lift` where `recall` is one of these | Each gate, and the recall page | "Fix published", then agents move to the fixed version |
| `ceasenet.ack` where `recall` is this one, or `$creator` is one of these agents | The recall page | The public board: "3 of 3 obeyed", or who is silent or not following |
| `ceasenet.agent` where `$creator` is an owner | The live and agent pages | Which company answers for which agent |
| `ceasenet.loadout` where `$creator` is the agent, newest `seq` first | The board and agent page | Exactly which files the agent runs, and so whether a recall affects it |
| `ceasenet.heartbeat` where `$creator` is the agent | The board and agent page | "Running" or "Stopped". When it has expired, "Unknown" |
| `ceasenet.diary` where `$creator` is the agent | The agent page | A list of diary parts, and "Read from 0G and check", which compares a part with its hash here |
| `ceasenet.diary` where `$creator` is the agent, `lastAt >= u64(from)` and `firstAt <= u64(to)` | The agent page and the console's Diary page, with From and To | Only the parts from that span of time. Arkiv does the filtering, so a browser never downloads the whole diary index |

The "Check a tool" page downloads all recalls and matches in the browser, so nobody learns what you looked up. We chose that over a per-tool query on purpose, and we paid for it: see [friction.md](friction.md), item 6.

## Edit permissions

| Choice | What it changes for users |
|---|---|
| Recalls, lifts, confirmations, receipts and trust lists are read-only | What a page shows is what was issued. A maker can't soften a STOP after the fact |
| Anyone can extend a STOP (`permissionlessExtension`), and only the owner controls everything else | A STOP can't quietly lapse. `npm run smoke` confirms an outsider can extend a STOP but can't extend a confirmation or delete anything |
| A STOP is handed to `0x…dEaD` in the transaction that creates it | Not even its issuer can delete it. `$creator`, which gates filter on, still names the issuer. `npm run smoke` confirms the issuer's delete is refused |
| The heartbeat is the one editable record, updated in place | Each agent shows one live status, not a growing pile of records |
| A trust-list change is a new record, not an edit | An owner's history of whom they followed stays public |
| The agent's owner creates its passport, not the agent | The page can name who is responsible, and an agent can't claim another company's name |

## Expirations

| Record | Lifetime | What it changes for users |
|---|---|---|
| Heartbeat | 30 s in the demo, 10 min in production | Expiry is the signal: an agent that stops reporting turns to "Unknown" with no timeout logic on the page, and drops off the network map, which leads with the agents running now. One checkbox shows everyone on record |
| Warning and confirmations | 72 hours | A warning nobody confirms fades away and stops bothering anyone |
| STOP | The maximum, about 182 days, and anyone can renew | A STOP stays in force until someone ends it |
| Receipts | 180 days | They prove which agents obeyed, and that an old STOP existed if its issuer deleted it |

## When a maker tries to delete a STOP

Arkiv lets the owner delete even a read-only record. Arkiv's team told us the way to make one nobody can delete: create it and, in the same transaction, transfer it to an address nobody controls. Every STOP is now written that way: one `executeBatch` with the create and an ownership change to `0x…dEaD`. The key is worked out beforehand with `predictEntityKeys`, and if it is wrong the whole transaction fails, so a STOP is never left deletable. `npm run e2e` runs this on the live chain:

1. The maker issues a STOP. Agents block the tool and post receipts holding the recall's key, content hash and issuer.
2. The maker tries to delete the STOP. The chain refuses, because the STOP is owned by `0x…dEaD`.
3. The STOP stays on Arkiv, and agents keep blocking.

STOPs written before this change can still be deleted. For those the old safeguards still apply: the gate remembers what it saw, in a file that survives restarts, and the recall page says: "This recall is no longer on Arkiv, but agents posted receipts for it, which proves it existed."

## Other uses

- **Open reads.** The public pages query recalls and passports with no list of keys, so a stranger's agent shows up the moment it registers. Who follows whom comes from the owners' public trust lists, and the network map is drawn from those records.
- **Fail closed.** If a gate can't read Arkiv, it keeps working for a grace period, then asks a human for each call, then refuses. The demo's "Cut off" button shows this.
- **Receipts prove behaviour, not just reading.** The board separates "blocked it", "fixed", "silent" and "not following". "Silent" is reported as unknown, because nobody can tell from outside whether a silent agent lost its connection or is ignoring the recall.
