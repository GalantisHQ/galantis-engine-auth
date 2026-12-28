// The Action as Auth0 runs it: loaded by Auth0's own test tool, with Auth0's own sample event.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { getDefaultArguments, loadAction } from '@auth0/actions/custom-email-provider/v1/test'
import { api, failed, KEY, lost, MESSAGE, queued, refused } from './world.js'

const action = await loadAction(fileURLToPath(new URL('../auth0/action.js', import.meta.url)))

/** One run. It gives what the Action asked of Auth0: `[]` is sent, else `['retry' | 'drop', reason]`. */
const run = async (notification = {}, secrets = { GALANTIS_API_KEY: KEY }) => {
  const [event] = getDefaultArguments()
  Object.assign(event.notification, notification)
  event.secrets = secrets
  const asked = []
  const say = (what) => (reason) => asked.push(what, reason)
  await action.execute('onExecuteCustomEmailProvider', event, { notification: { drop: say('drop'), retry: say('retry') } })
  return asked
}

test('an email of Auth0 goes out with its own sender, person, subject and words', async (t) => {
  const { calls } = await api(t, queued)
  assert.deepEqual(await run(), [])
  const [{ body }] = calls
  assert.deepEqual(body, {
    channel: 'email',
    category: 'authentication',
    from: 'example@example.com',
    to: 'email@email.com',
    subject: 'Email sent from Custom Email Provider',
    html: '<p>This is the HTML you should send</p>',
    text: 'This is the text you should send',
    tags: [{ name: 'auth0', value: 'verify_email' }],
  })
})

test('each email that holds a code or a link is authentication, and the welcome is not', async (t) => {
  const { calls } = await api(t, queued)
  const types = ['verify_email', 'verify_email_by_code', 'reset_email', 'reset_email_by_code', 'verification_code', 'mfa_oob_code',
    'enrollment_email', 'blocked_account', 'stolen_credentials', 'organization_invitation', 'welcome_email']
  for (const message_type of types) assert.deepEqual(await run({ message_type }), [])
  const other = calls.filter(({ body }) => body.category !== 'authentication').map(({ body }) => [body.tags[0].value, body.category])
  assert.equal(calls.length, types.length)
  assert.deepEqual(other, [['welcome_email', 'transactional']])
})

test('a sign-in link keeps its address where clicks are tracked', async (t) => {
  const { calls } = await api(t, queued)
  await run({ html: '<abbr>x</abbr><a href="https://a.example/1">Sign in</a><A\nhref="https://a.example/2">Or here</A>' })
  assert.equal(calls[0].body.html, '<abbr>x</abbr><a data-galantis-plain href="https://a.example/1">Sign in</a><a data-galantis-plain\nhref="https://a.example/2">Or here</A>')
})

test('an empty html or text is left out', async (t) => {
  const { calls } = await api(t, queued)
  await run({ html: '' })
  await run({ text: '' })
  assert.deepEqual(calls.map(({ body }) => ['html' in body, 'text' in body]), [[false, true], [true, false]])
})

for (const [name, answer] of [
  ['too many requests', failed(429, 'too_many_requests')],
  ['a service that is away', failed(503, 'service_unavailable')],
  ['a page of a proxy', { status: 502, body: '<html>Bad gateway</html>' }],
  ['a first request that still runs', failed(409, 'conflict', 'idempotency_in_flight', true)],
]) {
  test(`${name}: Auth0 tries again, and the email goes once`, async (t) => {
    const { calls, sent } = await api(t, answer, queued)
    const [what, reason] = await run()
    assert.equal(what, 'retry')
    assert.match(reason, /^Galantis Engine/)
    assert.deepEqual(await run(), [])
    assert.equal(calls[0].key, calls[1].key)
    assert.equal(sent.length, 1)
  })
}

test('the answer is lost after the email was taken: the retry sends no second one', async (t) => {
  const { calls, sent } = await api(t, lost(queued))
  assert.deepEqual(await run(), ['retry', 'Galantis Engine gave no answer (TypeError).'])
  assert.deepEqual(await run(), [])
  assert.equal(calls.length, 2)
  assert.equal(sent.length, 1)
})

test('no answer in time: a retry is asked before Auth0 ends the Action', async (t) => {
  const waits = []
  t.mock.method(AbortSignal, 'timeout', (time) => {
    waits.push(time)
    return AbortSignal.abort(new DOMException('late', 'TimeoutError'))
  })
  await api(t, queued)
  assert.deepEqual(await run(), ['retry', 'Galantis Engine gave no answer (TimeoutError).'])
  assert.ok(waits[0] <= 15_000, `${waits[0]} is too close to the 20 seconds of Auth0`)
})

test('a new code is a new email, also to the same person', async (t) => {
  const { sent } = await api(t, queued)
  await run({ message_type: 'verification_code', text: 'Your code is 482051' })
  await run({ message_type: 'verification_code', text: 'Your code is 118230' })
  assert.equal(sent.length, 2)
})

test('a press on Send Test Email always sends', async (t) => {
  const { sent } = await api(t, queued)
  await run({ message_type: 'try_provider_configuration_email' })
  await run({ message_type: 'try_provider_configuration_email' })
  assert.equal(sent.length, 2)
})

test('a refused email is dropped with the reason, the cure and its ID', async (t) => {
  const { calls } = await api(t, refused)
  assert.deepEqual(await run(), ['drop', `Galantis Engine refused the email: recipient_suppressed. Do not write to this address again. Message ${MESSAGE}.`])
  assert.equal(calls.length, 1)
})

test('a fault in the email or the key is dropped with the reason', async (t) => {
  await api(t, failed(422, 'validation_failed', 'sending_domain_unverified'), failed(403, 'forbidden'))
  assert.deepEqual(await run(), ['drop', 'Galantis Engine answered 422: sending_domain_unverified. The words of sending_domain_unverified. The cure of sending_domain_unverified.'])
  assert.deepEqual(await run({ text: 'x' }), ['drop', 'Galantis Engine answered 403: forbidden. The words of forbidden. The cure of forbidden.'])
  const [what, reason] = await run({}, { GALANTIS_API_KEY: 'another-key' })
  assert.equal(what, 'drop')
  assert.match(reason, /401: unauthenticated/)
})

test('without a key, or with one that a header can not hold, nothing is sent and the key is not named', async (t) => {
  const { calls } = await api(t, queued)
  for (const secret of [undefined, ' ', 'ge_secret\nmore']) {
    const [what, reason] = await run({}, { GALANTIS_API_KEY: secret })
    assert.equal(what, 'drop')
    assert.doesNotMatch(reason, /ge_secret/)
  }
  assert.equal(calls.length, 0)
})
