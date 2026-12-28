// A stand-in for the API of Galantis Engine. It holds each request, and each answer it gives,
// against `contract.json`, and it knows a repeat by its Idempotency-Key, as the API does.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { buffer } from 'node:stream/consumers'
import Ajv from 'ajv/dist/2020.js'

const contract = JSON.parse(readFileSync(new URL('contract.json', import.meta.url), 'utf8'))
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const ajv = new Ajv.default({ strict: false, validateFormats: false })
const fits = (what, schema, value) => {
  const check = ajv.compile({ ...schema, $defs: contract.$defs })
  if (!check(value)) throw new Error(`${what}: ${ajv.errorsText(check.errors)}`)
}

export const HOST = 'https://api.engine.galantis.com'
export const KEY = 'test-key'
export const MESSAGE = '0199a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5a'

const decided = (more) => ({
  status: 202,
  body: {
    id: MESSAGE,
    status: 'queued',
    channel: 'email',
    channel_account_id: null,
    channel_choice: { picked: 'email', reason: 'named', skipped: [] },
    decision: { admitted: true, gate: null, reason: null, fix: null, docs_url: null, plan_url: null, country: null },
    idempotency: { applied: true, honoured_until: '2026-12-27T10:00:00Z', fix: null },
    magic_recipient: null,
    content_item_version: null,
    ...more,
  },
})
export const queued = decided({})
export const refused = decided({
  status: 'refused',
  decision: {
    admitted: false,
    gate: 'suppression',
    reason: 'recipient_suppressed',
    fix: 'Do not write to this address again.',
    docs_url: 'https://www.galantis.com/engine/messaging/errors',
    plan_url: null,
    country: null,
  },
})
export const failed = (status, code, rule, retryable = status === 429 || status >= 500) => ({
  status,
  body: {
    error: {
      code,
      message: `The words of ${code}.`,
      retryable,
      documentation_key: `errors.${code}`,
      fix: `The cure of ${code}.`,
      docs_url: 'https://www.galantis.com/engine/messaging/errors',
      plan_url: null,
      details: rule ? [{ pointer: '/from', rule, message: `The words of ${rule}.`, fix: `The cure of ${rule}.` }] : [],
    },
  },
})
/** The API does its work, and the line breaks before the answer. */
export const lost = (answer) => ({ ...answer, lost: true })

/**
 * Leads `fetch` to the stand-in and lets no other call out. `answers` are given one by one, and the
 * last one stays. `sent` holds each email that was taken, `calls` each request.
 */
export const api = async (t, ...answers) => {
  const calls = []
  const sent = []
  const faults = []
  const kept = new Map()
  const server = createServer(async (request, response) => {
    const give = ({ status, body, headers }) =>
      response.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(typeof body === 'string' ? body : JSON.stringify(body))
    try {
      const { headers, method, url } = request
      const text = (await buffer(request)).toString()
      if (`${method} ${url}` !== 'POST /api/v1/messages') throw new Error(`No operation ${method} ${url}`)
      if (headers.authorization !== `Bearer ${KEY}`) return give(failed(401, 'unauthenticated'))
      if (!/^[\x21-\x7e]{8,128}$/.test(headers['idempotency-key'])) throw new Error(`Key: ${headers['idempotency-key']}`)
      const body = JSON.parse(text)
      const key = headers['idempotency-key']
      const name = key.startsWith('auth0-') ? 'auth0' : 'clerk'
      if (headers['galantis-client'] !== `${name}/${version}`) throw new Error(`Galantis-Client: ${headers['galantis-client']}`)
      fits('sendMessage', contract.sendMessage.body, body)
      calls.push({ key, body })

      const before = kept.get(key)
      if (before && before.text !== text) return give(failed(409, 'conflict', 'idempotency_key_reused'))
      if (before) return give({ ...before.answer, headers: { 'Idempotent-Replayed': 'true' } })

      const answer = answers.length > 1 ? answers.shift() : answers[0]
      if (answer.status < 400) fits('the answer', contract.sendMessage.responses[answer.status], answer.body)
      else if (typeof answer.body !== 'string') fits('the error', contract.$defs[contract.error], answer.body)
      // The API keeps no answer of a 429 or a 5xx, so the same key may do the work later.
      if (answer.status !== 429 && answer.status !== 409 && answer.status < 500) kept.set(key, { text, answer })
      if (answer.body.status === 'queued') sent.push(body)
      if (answer.lost) return request.socket.destroy()
      give(answer)
    } catch (error) {
      faults.push(error.message)
      give({ status: 500, body: {} })
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const real = globalThis.fetch
  globalThis.fetch = (url, options) => {
    if (!String(url).startsWith(`${HOST}/`)) throw new Error(`A call to another address: ${url}`)
    return real(String(url).replace(HOST, `http://127.0.0.1:${server.address().port}`), options)
  }
  t.after(() => {
    globalThis.fetch = real
    server.close()
    server.closeAllConnections()
    if (faults.length > 0) throw new Error(faults.join('\n'))
  })
  return { calls, sent }
}
