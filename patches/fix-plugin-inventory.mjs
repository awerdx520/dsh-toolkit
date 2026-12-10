/**
 * Re-apply the two local fixes to the shipped plugin-inventory settings tab.
 *
 * DSH ships `@deepseek-ai/dsh-client-ui-settings-plugin-inventory` inside the
 * npm package, so the fix only ever lives in node_modules until it lands
 * upstream. A DSH upgrade replaces the file and drops it, so run this script
 * after every upgrade (it is idempotent and prints what it did).
 *
 *   node patches/fix-plugin-inventory.mjs
 *   DSH_ROOT=/path/to/dsh node patches/fix-plugin-inventory.mjs
 *
 * What it fixes:
 *  1. `moduleShortName()` crashed on a missing / empty module name.
 *  2. a card whose metadata had no title showed an empty identity; fall back to
 *     the entry id so the row can still be told apart.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.env.DSH_ROOT
  || join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), '@deepseek-ai', 'dsh')
const file = join(root, 'node_modules', '@deepseek-ai', 'dsh-client-ui-settings-plugin-inventory', 'lib', 'client.js')

const before1 = 'function moduleShortName(moduleName){return(moduleName.startsWith(`@`)?'
const after1 = 'function moduleShortName(moduleName){if(typeof moduleName!==`string`||moduleName===``)return ``;return(moduleName.startsWith(`@`)?'
const before2 = 'moduleShortName(title??row.moduleName),description:row.meta?.description'
const after2 = 'moduleShortName(title??row.moduleName)||row.entryId||``,description:row.meta?.description'

let source
try {
  source = readFileSync(file, 'utf8')
} catch (error) {
  console.error(`cannot read ${file}:`, error.message)
  process.exit(1)
}

let changed = false
if (source.includes(before1)) {
  source = source.replace(before1, after1)
  changed = true
} else if (!source.includes(after1)) {
  console.error('fix 1: anchor not found — the file changed upstream, review the patch')
  process.exit(2)
}
if (source.includes(before2)) {
  source = source.replace(before2, after2)
  changed = true
} else if (!source.includes(after2)) {
  console.error('fix 2: anchor not found — the file changed upstream, review the patch')
  process.exit(3)
}

if (changed) {
  writeFileSync(file, source)
  console.log(`patched ${file}`)
} else {
  console.log('already patched — nothing to do')
}
