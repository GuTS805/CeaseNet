// Typechecks every file tsconfig.json includes, wherever the repository lives.
//
// tsc skips entries that look like links while it lists folders, and on Windows OneDrive makes every synced file look
// like one. In such a folder `tsc -p tsconfig.json` checks only what it reaches through imports, and reports success.
// This lists the files itself, following links, and hands tsc each one by name.
//
//   node scripts/typecheck.mjs [extra tsc options]
import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const TS_FILE = /\.(?:[cm]?ts|tsx)$/
const SKIPPED_DIRS = new Set(["node_modules", "bower_components", "jspm_packages"])

const config = JSON.parse(readFileSync(join(root, "tsconfig.json"), "utf8"))
if (!Array.isArray(config.include) || config.include.length === 0) throw new Error("tsconfig.json has no include list")
if (config.files || config.exclude) throw new Error("tsconfig.json uses files or exclude, which this script does not apply")

/** Expands a pattern whose only wildcard is a whole `*` folder segment, which is all tsconfig.json uses. */
function expand(pattern) {
  let dirs = [root]
  for (const part of pattern.split("/")) {
    if (/[*?[\]{}]/.test(part) && part !== "*") throw new Error(`tsconfig.json include "${pattern}": only a whole * segment is supported`)
    dirs = dirs.flatMap((dir) => (part === "*" ? subfolders(dir) : [join(dir, part)]))
  }
  return dirs
}

const kindOf = (path, entry) => {
  if (entry.isDirectory()) return "dir"
  if (entry.isFile()) return "file"
  // A link, or a OneDrive file that looks like one: ask what it points at.
  try {
    const s = statSync(path)
    return s.isDirectory() ? "dir" : s.isFile() ? "file" : undefined
  } catch {
    return undefined
  }
}

function subfolders(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => !SKIPPED_DIRS.has(e.name) && kindOf(join(dir, e.name), e) === "dir")
      .map((e) => join(dir, e.name))
  } catch (e) {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return []
    throw e
  }
}

function collect(path, out) {
  let entries
  try {
    entries = readdirSync(path, { withFileTypes: true })
  } catch (e) {
    if (e.code === "ENOENT") return
    if (e.code !== "ENOTDIR") throw e
    if (TS_FILE.test(path)) out.add(path)
    return
  }
  for (const entry of entries) {
    if (SKIPPED_DIRS.has(entry.name)) continue
    const child = join(path, entry.name)
    const isTs = TS_FILE.test(entry.name)
    if (entry.isFile()) {
      if (isTs) out.add(child)
      continue
    }
    const kind = kindOf(child, entry)
    if (kind === "dir") collect(child, out)
    else if (kind === "file" && isTs) out.add(child)
  }
}

const files = new Set()
for (const pattern of config.include) for (const path of expand(pattern)) collect(path, files)
if (files.size === 0) throw new Error("tsconfig.json includes no TypeScript files")

// Inside node_modules, so it is never committed, and @types is found by walking up from here as usual.
const dir = join(root, "node_modules", ".cache", "ceasenet-typecheck")
mkdirSync(dir, { recursive: true })
const project = join(dir, "tsconfig.json")
writeFileSync(project, JSON.stringify({ extends: join(root, "tsconfig.json"), include: [], files: [...files].sort() }))

console.log(`typechecking ${files.size} files`)
const tsc = join(root, "node_modules", "typescript", "bin", "tsc")
const run = spawnSync(process.execPath, [tsc, "--noEmit", "-p", project, ...process.argv.slice(2)], { stdio: "inherit" })
if (run.error) throw run.error
process.exit(run.status ?? 1)
