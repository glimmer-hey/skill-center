/**
 * skill-center — host half.
 * Registers the /api/skill-center (and legacy /api/skill-management-center)
 * route family that backs the Skill Center page in the client half.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createStateStore, tierOf, scopeOf } from './lib/state.js'
import { createRoutes } from './lib/routes.js'
import { createMarket } from './lib/market.js'
import { createPackStore } from './lib/openpstack.js'
import { createLocalProvider } from './lib/local-skills.js'
import { readWorkspacePaths } from './lib/workspaces.js'

export const name = 'skill-center'
export const inject = ['skills', 'webServer']

const pluginDir = path.dirname(fileURLToPath(import.meta.url))
let indexWorkspaceCache = null

function harnessHomeDir() {
  const fromEnv = process.env['DSH_HOME']
  if (fromEnv && String(fromEnv).trim() !== '') return fromEnv
  return path.join(os.homedir(), '.dsh')
}

export function apply(ctx) {
  const harnessHome = harnessHomeDir()
  const dataDir = path.join(harnessHome, 'skill-center')
  migrateLegacyDataDir(harnessHome, dataDir)
  const store = createStateStore(dataDir)
  // Skills this plugin owns but did not ship: installed, created or moved here.
  // Deliberately NOT a directory the host's own scanner reads — a copy under
  // `~/.agents/skills` or `~/.DSH/skills` is served by the agent
  // preset's provider in a nearer layer, which no flag or rank of ours can
  // shadow, so a skill living there can never be isolated.
  const managedSkillsRoot = path.join(harnessHome, 'skill-center-skills')
  const market = createMarket({ dataDir, harnessHome, userSkillsRoot: managedSkillsRoot })
  const packs = createPackStore(dataDir, { pluginDir })
  const runtime = { revision: 0 }

  // Two jobs share one provider:
  // 1) the localized open-pstack pack shipped inside this package is served
  //    in place, so the 69 skills exist exactly once on disk (no copy into
  //    ~/.agents/skills, no second copy to drift);
  // 2) some host upgrades (or learning presets) narrow skill-filesystem's
  //    default roots so ~/.agents/skills is no longer discovered. The center
  //    still owns a complete view, so user-installed roots stay covered too.
  const localProvider = createLocalProvider(ctx, {
    runtime,
    roots: packSkillRoots(ctx),
    extraRoots: [path.join(pluginDir, 'bundled', 'open-pstack', 'skills'), managedSkillsRoot],
    // The plugin owns each skill's availability; read it live so a switch
    // takes effect on the next listing instead of needing a rescan.
    tierOf: (name) => tierOf(store.load(), name),
    // Isolation is a provider decision: a scoped skill is not listed outside
    // the workspaces it was assigned to.
    scopeOf: (name) => scopeOf(store.load(), name),
    // Which directories count as workspaces; a caller outside all of them is not
    // a workspace session and sees the whole catalog.
    workspaceRoots: () => {
      try {
        if (!indexWorkspaceCache || Date.now() - indexWorkspaceCache.at > 60_000) {
          indexWorkspaceCache = { at: Date.now(), roots: readWorkspacePaths(harnessHome).map((w) => w.path) }
        }
        return indexWorkspaceCache.roots
      } catch {
        return []
      }
    },
  })

  try {
    ctx.on('skills/change', () => { runtime.revision += 1 })
  } catch {}

  const routes = createRoutes({
    ctx, store, runtime, market, harnessHome, packs, pluginDir,
    userSkillsRoot: managedSkillsRoot,
    onRescan: () => { try { localProvider.rescan() } catch {} },
  })
  ctx.effect(() => () => localProvider.dispose(), 'skill-center: local provider')
  ctx.effect(() => {
    const disposers = routes.map((route) => ctx.webServer.register(route))
    return () => {
      for (const dispose of disposers) {
        try { dispose() } catch {}
      }
    }
  }, 'skill-center: routes')
}

function migrateLegacyDataDir(harnessHome, dataDir) {
  const legacy = path.join(harnessHome, 'skill-management-center')
  try {
    if (fs.existsSync(dataDir) || !fs.existsSync(legacy)) return
    fs.mkdirSync(harnessHome, { recursive: true })
    fs.renameSync(legacy, dataDir)
  } catch {}
}

function packSkillRoots(ctx) {
  try {
    const config = ctx.get('config', false)
    const entry = ctx.fiber?.entry
    const cfg = entry?.config ?? {}
    if (Array.isArray(cfg.skillRoots) && cfg.skillRoots.length > 0) return cfg.skillRoots.map(String)
  } catch {}
  return null
}

/** Convenience for tests / diagnostics; not a contract. */
export { harnessHomeDir }
