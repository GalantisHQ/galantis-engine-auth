// The pages: the words we don't use, and the code in them that has to stay the same.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('..', import.meta.url)
const pages = globSync('**/*.md', { cwd: root, exclude: (name) => name === 'node_modules' })
const read = (name) => readFileSync(new URL(name, root), 'utf8')
const NEVER = /[—·!]|\b(seamless|effortless|robust|powerful|leverage|simply|just|uptime|certified|SSO|partner of|per day|a day|we are new|not yet|encrypted at rest)/i

test('no page has a word we do not use', () => {
  assert.ok(pages.length >= 3)
  for (const page of pages) assert.doesNotMatch(read(page), NEVER, page)
})

test('each link to a file of this repository leads somewhere', () => {
  for (const page of pages) {
    for (const [, link] of read(page).matchAll(/\]\((?!https?:)([^)]+)\)/g)) read(new URL(link, new URL(page, root)))
  }
})
