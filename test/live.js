// The Action and the route against a real test environment. Not part of `npm test`.
//   GALANTIS_TEST_API=https://<host> GALANTIS_TEST_KEY=<sandbox key> npm run live
// It refuses production, writes only to the test addresses of the sandbox, which reach nobody, and
// never prints the key.
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { getDefaultArguments, loadAction } from '@auth0/actions/custom-email-provider/v1/test'
import { attempt, SECRET } from './clerk.js'

const PRODUCTION = 'https://api.engine.galantis.com'
const { GALANTIS_TEST_API, GALANTIS_TEST_KEY } = process.env
if (!GALANTIS_TEST_API || !GALANTIS_TEST_KEY) throw new Error('Set GALANTIS_TEST_API and GALANTIS_TEST_KEY.')
const base = new URL(GALANTIS_TEST_API).origin
if (/(^|\.)galantis\.com$/.test(new URL(base).hostname) && !/(^|-|\.)(dev|staging)\./.test(new URL(base).hostname)) throw new Error('This is the address of production. Name a test environment.')
const credential = await fetch(`${base}/api/v1/auth/credential`, { headers: { Authorization: `Bearer ${GALANTIS_TEST_KEY}` } })
const { environment } = await credential.json()
if (environment !== 'sandbox') throw new Error(`The key is no sandbox key (${credential.status}). This check sends with a sandbox key alone.`)

let replayed
const real = globalThis.fetch
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith(`${PRODUCTION}/`)) throw new Error('A call to another address.')
  const response = await real(String(url).replace(PRODUCTION, base), options)
  replayed = response.headers.get('idempotent-replayed') === 'true'
  return response
}
Object.assign(process.env, { CLERK_WEBHOOK_SIGNING_SECRET: SECRET, GALANTIS_API_KEY: GALANTIS_TEST_KEY, GALANTIS_FROM: 'Your Shop <login@news.yourshop.com>' })
console.error = () => {}

const code = randomUUID().slice(0, 8)
const action = await loadAction(fileURLToPath(new URL('../auth0/action.js', import.meta.url)))
const auth0 = async (to) => {
  const [event] = getDefaultArguments()
  Object.assign(event.notification, { to, text: `Your code is ${code}`, message_type: 'verification_code' })
  event.secrets = { GALANTIS_API_KEY: GALANTIS_TEST_KEY }
  let said = 'sent'
  const say = (what) => (reason) => (said = `${what}: ${reason}`)
  await action.execute('onExecuteCustomEmailProvider', event, { notification: { drop: say('drop'), retry: say('retry') } })
  return said
}
const clerk = async (to) => {
  const data = { object: 'email', id: `ema_${code}`, slug: 'verification_code', from_email_name: 'noreply', to_email_address: to,
    email_address_id: null, subject: 'Your login code', body: `<p>Your code is ${code}</p>`, body_plain: `Your code is ${code}`, delivered_by_clerk: false }
  const event = { type: 'email.created', object: 'event', timestamp: Date.now(), instance_id: 'ins_live', data }
  const [status, { status: said, reason = '' }] = await attempt(event, { id: `msg_${code}_${to.split('@')[0]}` })
  return `${said}${reason && `: ${reason}`}${status === 200 ? '' : ` (${status})`}`
}

const hold = (name, good, said) => {
  if (!good) process.exitCode = 1
  console.log(`${good ? 'green' : 'RED  '}  ${name}: ${said.replaceAll(GALANTIS_TEST_KEY, '(key)').slice(0, 300)}`)
}
for (const [name, send] of Object.entries({ auth0, clerk })) {
  let said = await send('delivered@test.galantisemail.com')
  hold(`${name}, a login code`, said === 'sent' && !replayed, said)
  said = await send('delivered@test.galantisemail.com')
  // The route of Clerk signs a new time, and the body and the key stay the same.
  hold(`${name}, the same email again sends no second one`, said === 'sent' && replayed, replayed ? 'the first answer again' : said)
  said = await send('suppressed@test.galantisemail.com')
  hold(`${name}, a blocked address, with the reason`, /recipient_suppressed/.test(said), said)
}
