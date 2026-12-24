/**
 * The usage scanner reads the host's session transcripts. These fixtures use
 * plain .jsonl logs so the parsing is testable on any Node; the zstd path is the
 * same code with a decompression stream in front of it.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { listSessionLogs, scanLogFile, scanStep, aggregateUsage } from '../lib/usage-scan.js'

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'smc-usagescan-')) }

function writeLog(dir, rel, lines) {
  const full = path.join(dir, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n')
  return full
}

function skillCall(name, time) {
  return { type: 'tool/call', seq: time, time, data: { name: 'skill', arguments: JSON.stringify({ name }) } }
}

test('scanLogFile counts skill calls and ignores every other tool', async () => {
  const dir = tmpdir()
  const file = writeLog(dir, 'proj/sess/session.v4.jsonl', [
    { type: 'session', id: 's', cwd: dir },
    skillCall('tdd', 1000),
    { type: 'tool/call', seq: 2, time: 1100, data: { name: 'bash', arguments: '{"command":"ls"}' } },
    skillCall('tdd', 2000),
    skillCall('how', 1500),
    // A skill call whose arguments are not JSON must not break the scan.
    { type: 'tool/call', time: 3000, data: { name: 'skill', arguments: 'not json' } },
    // A long line (a tool result blob) is skipped without being parsed.
    JSON.stringify({ type: 'tool/result', time: 4000, data: { output: 'x'.repeat(10) } }),
  ])
  const { counts, last } = await scanLogFile(file)
  assert.deepEqual({ ...counts }, { tdd: 2, how: 1 })
  assert.equal(last.tdd, 2000, '最近一次时间取最大值')
  assert.equal(last.how, 1500)
})

test('listSessionLogs takes one generation per session, the highest', async () => {
  const dir = tmpdir()
  writeLog(dir, 'p1/s1/session.v2.jsonl', [skillCall('a', 1)])
  writeLog(dir, 'p1/s1/session.v4.jsonl', [skillCall('a', 1)])
  writeLog(dir, 'p1/s2/session.jsonl', [skillCall('a', 1)])
  writeLog(dir, 'p2/s3/session.v4.jsonl.zstd', [])
  // Junk that must not be mistaken for a transcript.
  writeLog(dir, 'p2/s3/notes.jsonl', [])
  fs.mkdirSync(path.join(dir, 'p3'), { recursive: true })
  const files = await listSessionLogs(dir)
  const names = files.map((f) => path.basename(f)).sort()
  assert.deepEqual(names, ['session.jsonl', 'session.v4.jsonl', 'session.v4.jsonl.zstd'])
})

test('scanStep reuses unchanged files and reports what is left', async () => {
  const dir = tmpdir()
  const a = writeLog(dir, 'p/s/session.v4.jsonl', [skillCall('tdd', 10)])
  const b = writeLog(dir, 'p/s2/session.v4.jsonl', [skillCall('how', 20)])
  const cache = {}

  const first = await scanStep([a, b], cache, { maxFiles: 1 })
  assert.equal(first.scanned, 1)
  assert.equal(first.remaining, 1, '还剩一个文件')
  assert.deepEqual(Object.keys(cache), [a])

  const second = await scanStep([a, b], cache, { maxFiles: 1 })
  assert.equal(second.scanned, 1)
  assert.equal(second.remaining, 0)

  const third = await scanStep([a, b], cache, {})
  assert.equal(third.scanned, 0)
  assert.equal(third.reused, 2, '文件没变就不重读')
})

test('scanStep records the session directory so a call can be attributed to a project', async () => {
  const dir = tmpdir()
  const a = writeLog(dir, 'p/s/session.v4.jsonl', [
    { type: 'session', id: 's', cwd: '/proj/x' },
    skillCall('tdd', 10),
  ])
  const cache = {}
  await scanStep([a], cache, {})
  assert.equal(cache[a].cwd, '/proj/x', '首行的工作目录要记下来，否则调用归不到项目')

  const again = await scanStep([a], cache, {})
  assert.equal(again.scanned, 0)
  assert.equal(again.reused, 1, '记录完整时正常命中缓存')
})

test('aggregateUsage sums across files and keeps the newest time', () => {
  const usage = aggregateUsage({
    '/a': { counts: { tdd: 2, how: 1 }, last: { tdd: 100, how: 50 } },
    '/b': { counts: { tdd: 3 }, last: { tdd: 900 } },
    '/evil': { counts: { tdd: 0, '': 5, bad: -1 }, last: {} },
    '/junk': null,
  })
  assert.deepEqual({ ...usage }, { tdd: { count: 5, lastUsedAt: 900 }, how: { count: 1, lastUsedAt: 50 } })
})
