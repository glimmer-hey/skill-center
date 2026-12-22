/**
 * skill-center — host half.
 * Registers the /api/skill-center (and legacy /api/skill-management-center)
 * route family that backs the Skill Center page in the client half.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createStateStore } from './lib/state.js'
import { createRoutes } from './lib/routes.js'
import { createMarket } from './lib/market.js'
import { createPackStore, installBundledSkillsIfMissing } from './lib/openpstack.js'
import { createLocalProvider } from './lib/local-skills.js'

export const name = 'skill-center'
export const inject = ['skills', 'webServer']

const pluginDir = path.dirname(fileURLToPath(import.meta.url))

function harnessHomeDir() {
  const fromEnv = process.env['DSH_HOME']
  if (fromEnv && String(fromEnv).trim() !== '') return fromEnv
  return path.join(os.homedir(), '.dsh')
}

export function apply(ctx) {
  const harnessHome = harnessHomeDir()
  const dataDir = path.join(harnessHome, 'skill-center')
  migrateLegacyDataDir(harnessHome, dataDir)
  // The plugin ships its own localized open-pstack skill pack. On a fresh
  // installation the pack is copied once into the shared user skills root so
  // other tools and the model can use it; existing user skills are untouched.
  try { installBundledSkillsIfMissing(pluginDir) } catch {}
  const store = createStateStore(dataDir)
  const market = createMarket({ dataDir, harnessHome, userSkillsRoot: path.join(os.homedir(), '.agents', 'skills') })
  const packs = createPackStore(dataDir, { pluginDir })
  const runtime = { revision: 0 }
  // Some host upgrades (or learning presets) narrow skill-filesystem's
  // default roots so ~/.agents/skills is no longer discovered. The center
  // still owns a complete view: register a lightweight local provider for
  // user-installed roots when the host catalog is missing them, or when the
  // plugin is explicitly configured with `skillRoots`.
  const localProvider = createLocalProvider(ctx, { runtime, roots: packSkillRoots(ctx) })

  try {
    ctx.on('skills/change', () => { runtime.revision += 1 })
  } catch {}

  const routes = createRoutes({
    ctx, store, runtime, market, harnessHome, packs, pluginDir,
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
