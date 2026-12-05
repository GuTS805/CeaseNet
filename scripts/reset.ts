import { existsSync, readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { asc, gt, startsWith } from "@arkiv-network/sdk/query"
import { key } from "@arkiv-network/sdk/schema"
import { arkivPublicClient, arkivWalletClient, ArkivWriter, type Hex, readLifts, readRecallsBy } from "@ceasenet/core"
import { STATE_DIR } from "../apps/demo/src/store"
import { accountFor, ROLES } from "./roles"

// Clears rehearsals: deletes every CeaseNet record these demo wallets own, and withdraws the STOPs they issued, which
// nobody can delete, so a demo starts with nothing in force.
// Run `npm run seed` afterwards. It touches only wallets from this project's .env.
const accessKey = process.env.ARKIV_ACCESS_KEY ?? ""
const client = arkivPublicClient(accessKey)
const BATCH = 25

let total = 0
for (const role of ROLES) {
  if (role === "treasury") continue
  const account = accountFor(role)
  const wallet = arkivWalletClient(account, accessKey)
  const keys: Hex[] = []
  let after: Hex | undefined
  for (;;) {
    const page: any = await client
      .select({ $key: true })
      .where(startsWith("arkiv.schema", "ceasenet."), ...(after ? [gt("$key", key(after))] : []))
      .ownedBy(account.address)
      .orderBy(asc("$key", "key" as never))
      .limit(100)
      .fetch()
    keys.push(...page.entities.map((e: any) => e.$key as Hex))
    if (page.entities.length < 100) break
    after = page.entities[page.entities.length - 1].$key
  }

  // A STOP is handed to an address nobody controls as it is written, so it cannot be deleted. Withdraw it instead,
  // and keep the withdrawal, or the STOP would be in force again.
  const owned = new Set(keys.map((k) => k.toLowerCase()))
  const locked = (await readRecallsBy(client, [account.address])).rows.filter((r) => r.level === "STOP" && !owned.has(r.key.toLowerCase()))
  const withdrawals = (await readLifts(client, locked.map((r) => r.key))).filter(
    (l) => l.kind === "WITHDRAWN" && l.creator.toLowerCase() === account.address.toLowerCase(),
  )
  const writer = new ArkivWriter(wallet)
  let withdrawn = 0
  for (const stop of locked) {
    if (withdrawals.some((l) => l.recall.toLowerCase() === stop.key.toLowerCase())) continue
    await writer.lift({ recall: stop.key, artifact: stop.artifact, kind: "WITHDRAWN", note: "cleared by reset" })
    withdrawn++
  }
  const keep = new Set(withdrawals.map((l) => l.key.toLowerCase()))
  const deletable = keys.filter((k) => !keep.has(k.toLowerCase()))
  if (locked.length) console.log(role.padEnd(13), `${locked.length} STOPs cannot be deleted: withdrew ${withdrawn}, ${locked.length - withdrawn} were already withdrawn`)

  let deleted = 0
  for (let i = 0; i < deletable.length; i += BATCH) {
    const deletes = deletable.slice(i, i + BATCH).map((entityKey) => ({ entityKey }))
    try {
      await wallet.executeBatch({ deletes })
      deleted += deletes.length
    } catch {
      // A record can expire between reading and deleting, which fails the batch. Go one at a time.
      for (const d of deletes) {
        await wallet.deleteEntity(d).then(
          () => deleted++,
          () => undefined,
        )
      }
    }
  }
  if (deletable.length) console.log(role.padEnd(13), `deleted ${deleted} of ${deletable.length}`)
  total += deleted
}
console.log(`deleted ${total} records in all`)

// Gate memory and the demo's sandbox folders go too, or a new run would remember the last one.
for (const name of existsSync(STATE_DIR) ? readdirSync(STATE_DIR) : []) {
  if (name.startsWith("gate-") || name === "sandbox" || name === "fixes" || name === "approvers.json") rmSync(join(STATE_DIR, name), { recursive: true, force: true })
}
console.log("cleared local demo state")
