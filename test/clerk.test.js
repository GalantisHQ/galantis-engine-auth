// The route with Clerk's own `verifyWebhook`, against events in the shape of its published types.
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { attempt, SECRET, sign } from './clerk.js'
import { api, failed, KEY, lost, MESSAGE, queued, refused } from './world.js'

const CODE = '482051'
const event = (data = {}, more = {}) => ({
  data: {
    object: 'email',
    id: 'ema_2Zx8sYkq1',
    slug: 'verification_code',
    from_email_name: 'noreply',
    to_email_address: 'ada@example.com',
    email_address_id: 'idn_2Zx8sYkq1',
    user_id: null,
    subject: `${CODE} is your verification code`,
    body: `<p>Your code is <b>${CODE}</b></p><a href="https://accounts.example.com/verify?token=link-secret">Sign in</a>`,
    body_plain: `Your code is ${CODE}`,
    status: 'queued',
    data: { otp_code: CODE },
    delivered_by_clerk: false,
    ...data,
  },
  event_attributes: { http_request: { client_ip: '192.0.2.1', user_agent: 'browser' } },
  instance_id: 'ins_123',
  object: 'event',
  timestamp: Date.now(),
  type: 'email.created',
  ...more,
})

let log
beforeEach((t) => {
  Object.assign(process.env, { CLERK_WEBHOOK_SIGNING_SECRET: SECRET, GALANTIS_API_KEY: KEY, GALANTIS_FROM: 'Your Shop <login@news.yourshop.com>' })
  log = []
  for (const name of ['log', 'info', 'warn', 'error']) t.mock.method(console, name, (...words) => log.push(words.map(String).join(' ')))
})

const deliver = (payload = event(), options) => attempt(payload, { id: 'msg_2Zx8sYkq1', ...options })

test('our signature is that of the example of Svix', () => {
  assert.equal(sign('msg_loFOjxBNrRLzqYUf', '1731705121', '{"event_type":"ping","data":{"success":true}}'), 'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=')
})

test('an email of Clerk goes out from your sender, with the words of Clerk', async (t) => {
  const { calls } = await api(t, queued)
  assert.deepEqual(await deliver(), [200, { status: 'sent', id: MESSAGE }])
  assert.deepEqual(calls, [{
    key: 'clerk-msg_2Zx8sYkq1',
    body: {
      channel: 'email',
      category: 'authentication',
      from: 'Your Shop <login@news.yourshop.com>',
      to: 'ada@example.com',
      subject: `${CODE} is your verification code`,
      html: `<p>Your code is <b>${CODE}</b></p><a data-galantis-plain href="https://accounts.example.com/verify?token=link-secret">Sign in</a>`,
      text: `Your code is ${CODE}`,
      tags: [{ name: 'clerk', value: 'verification_code' }],
    },
  }])
})

test('without GALANTIS_FROM, a slug and a plain text the email goes out too', async (t) => {
  const { calls } = await api(t, queued)
  delete process.env.GALANTIS_FROM
  assert.equal((await deliver(event({ slug: null, body_plain: null })))[0], 200)
  assert.deepEqual(Object.keys(calls[0].body), ['channel', 'category', 'to', 'subject', 'html'])
})

test('an email that Clerk sends itself is not sent again', async (t) => {
  const { calls } = await api(t, queued)
  assert.deepEqual(await deliver(event({ delivered_by_clerk: true })), [200, { status: 'ignored', reason: 'delivered by Clerk' }])
  assert.equal(calls.length, 0)
})

test('another event, and an email without an address, send nothing and end the attempts', async (t) => {
  const { calls } = await api(t, queued)
  assert.deepEqual(await deliver(event({}, { type: 'user.created' })), [200, { status: 'ignored', reason: 'user.created' }])
  assert.equal((await deliver(event({ to_email_address: undefined })))[0], 200)
  assert.equal(calls.length, 0)
})

test('a call that Clerk did not sign sends nothing', async (t) => {
  const { calls } = await api(t, queued)
  assert.equal((await deliver(event(), { secret: 'whsec_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }))[0], 400)
  assert.equal((await deliver(event(), { bare: true }))[0], 400)
  assert.equal(calls.length, 0)
})

for (const [name, answer] of [
  ['too many requests', failed(429, 'too_many_requests')],
  ['a service that is away', failed(503, 'service_unavailable')],
  ['a page of a proxy', { status: 502, body: '<html>Bad gateway</html>' }],
  ['a first request that still runs', failed(409, 'conflict', 'idempotency_in_flight', true)],
  ['an answer that is lost', lost(queued)],
]) {
  test(`${name}: Clerk tries again, and the email goes once`, async (t) => {
    const { calls, sent } = await api(t, answer, queued)
    const payload = event()
    assert.equal((await deliver(payload))[0], 503)
    assert.deepEqual(await deliver(payload), [200, { status: 'sent', id: MESSAGE }])
    assert.equal(calls[0].key, calls[1].key)
    assert.equal(sent.length, 1)
  })
}

test('a replay after the 24 hours of the key sends nothing', async (t) => {
  const { calls } = await api(t, queued)
  const hours = (count) => event({}, { timestamp: Date.now() - count * 3_600_000 })
  assert.match((await deliver(hours(23.1)))[1].reason, /too old/)
  assert.equal(calls.length, 0)
  assert.equal((await deliver(hours(22.9)))[1].status, 'sent')
})

test('a refused email ends the attempts, and says why in the log and to Clerk', async (t) => {
  await api(t, refused)
  const reason = `Clerk email ema_2Zx8sYkq1 was refused: recipient_suppressed. Do not write to this address again. Message ${MESSAGE}.`
  assert.deepEqual(await deliver(), [200, { status: 'not sent', reason }])
  assert.deepEqual(log, [reason])
})

test('a fault in the email ends the attempts, and one in the set-up does not', async (t) => {
  await api(t, failed(422, 'validation_failed', 'sending_domain_unverified'), failed(403, 'forbidden'))
  const [status, { reason }] = await deliver(event(), { id: 'msg_1' })
  assert.equal(status, 200)
  assert.match(reason, /422, sending_domain_unverified\. The words of sending_domain_unverified\. The cure/)
  assert.equal((await deliver(event(), { id: 'msg_2' }))[0], 500)
  process.env.GALANTIS_API_KEY = 'another-key'
  assert.equal((await deliver(event(), { id: 'msg_3' }))[0], 500)
  for (const name of ['GALANTIS_API_KEY', 'CLERK_WEBHOOK_SIGNING_SECRET']) {
    const kept = process.env[name]
    delete process.env[name]
    assert.equal((await deliver())[0], 500)
    process.env[name] = kept
  }
})

test('no log and no answer holds a key, the code, the link or the address', async (t) => {
  await api(t, failed(503, 'service_unavailable'), refused)
  const answers = [await deliver(event(), { id: 'msg_1' }), await deliver(event(), { id: 'msg_2' }), await deliver(event(), { secret: 'whsec_AAAA' })]
  process.env.GALANTIS_API_KEY = `${KEY}\nmore`
  answers.push(await deliver(event(), { id: 'msg_4' }))
  assert.equal(log.length, 4)
  assert.doesNotMatch(JSON.stringify([log, answers]), new RegExp([KEY, SECRET.slice(6), CODE, 'link-secret', 'ada@'].join('|')))
})
