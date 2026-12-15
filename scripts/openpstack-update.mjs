#!/usr/bin/env node
import os from 'node:os'
import path from 'node:path'
import { createPackStore, prepareUpdate, applyUpdate, readPlan } from '../lib/openpstack.js'

const home = os.homedir()
const harnessHome = process.env.DSH_HOME && String(process.env.DSH_HOME).trim() !== ''
  ? process.env.DSH_HOME
  : path.join(home, '.dsh')
const dataDir = path.join(harnessHome, 'skill-management-center')
const store = createPackStore(dataDir)
const command = process.argv[2] || 'status'

try {
  if (command === 'prepare') {
    const plan = await prepareUpdate(store)
    if (plan.noop) {
      console.log(JSON.stringify({ ok: true, noop: true, ...plan }, null, 2))
    } else {
      console.log(JSON.stringify({
        ok: true,
        noop: false,
        packageName: plan.packageName,
        previousVersion: plan.previousVersion,
        toVersion: plan.toVersion,
        added: plan.added,
        changed: plan.changed,
        removed: plan.removed,
        unchangedCount: plan.unchanged.length,
        conflicts: plan.conflicts,
        descriptionUpstreamChanged: plan.descriptionUpstreamChanged,
        stagingDir: plan.stagingDir,
        planPath: path.join(store.updateRoot, 'plan.json'),
        summary: plan.summary,
      }, null, 2))
    }
  } else if (command === 'plan') {
    const plan = readPlan(store)
    if (!plan) throw new Error('当前没有更新计划，请先运行 prepare')
    console.log(JSON.stringify(plan, null, 2))
  } else if (command === 'apply') {
    const result = applyUpdate(store)
    console.log(JSON.stringify({ ok: true, ...result }, null, 2))
  } else if (command === 'status') {
    console.log(JSON.stringify({ ok: true, packs: store.summaries() }, null, 2))
  } else {
    throw new Error('未知命令：' + command + '（可用：prepare / plan / apply / status）')
  }
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error?.message || String(error) }, null, 2))
  process.exitCode = 1
}

