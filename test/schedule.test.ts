import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const deploy = readFileSync(join(import.meta.dirname, '..', 'scripts', 'deploy.sh'), 'utf8')
const schedule = deploy.split('\n').find((l) => l.includes('automations create'))!

it('the nightly schedule runs once a night, may take its two tries and its waits, and lets the Sprite sleep again', () => {
  expect(schedule).toContain("--cron '14 2 * * *'")
  expect(schedule).toContain('--timeout 40m')
  expect(schedule).toContain('--after sleep_if_woken')
  expect(schedule).toContain('keeper.mjs night --began scheduled')
})
it('is only switched on when asked for, because each night costs money', () => {
  expect(deploy.slice(0, deploy.indexOf(schedule))).toContain('if [ "${NIGHTLY:-}" = on ]; then')
})
