// The pages: the words we don't use, and the code in them that has to stay the same.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('..', import.meta.url)
const pages = globSync('**/*.md', { cwd: root, exclude: (name) => name === 'node_modules' })
const read = (name) => readFileSync(new URL(name, root), 'utf8')
const NEVER = /[—·!]|\b(seamless|effortless|robust|powerful|leverage|simply|just|uptime|certified|SSO|partner of|per day|a day|we are new|not yet|encrypted at rest)/i

// The head that all our repositories share: a picture, a badge and one line of links. `![` is how Markdown writes a picture, and the dots stand between the links. The words in it are judged like all others.
const words = (text) => text.replaceAll('![', '[').replace(/^\[[^\]]+\]\([^)]+\)(?: · \[[^\]]+\]\([^)]+\))+$/m, (line) => line.replaceAll(') · [', ') ['))

test('no page has a word we do not use', () => {
  assert.ok(pages.length >= 3)
  for (const page of pages) assert.doesNotMatch(words(read(page)), NEVER, page)
})

test('the check still finds a word, a dot and an exclamation mark, in the head too', () => {
  const head = '[![Cover](https://example.com/a.png)](https://example.com)\n\n[Guide](https://example.com) · [Documentation](https://example.com)\n'
  assert.doesNotMatch(words(head), NEVER)
  for (const wrong of ['It works!', 'Email · WhatsApp', '[A seamless guide](https://example.com) · [Documentation](https://example.com)', '![A powerful picture](https://example.com/a.png)']) assert.match(words(`${head}\n${wrong}\n`), NEVER, wrong)
})

test('each link to a file of this repository leads somewhere', () => {
  for (const page of pages) {
    for (const [, link] of read(page).matchAll(/\]\((?!https?:)([^)]+)\)/g)) read(new URL(link, new URL(page, root)))
  }
})
