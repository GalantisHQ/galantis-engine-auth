// Calls the route as Clerk does, signed the way Svix describes:
// https://docs.svix.com/receiving/verifying-payloads/how-manual
import { createHmac } from 'node:crypto'
import { createRequire, registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'

// Next.js bundles this package. Node alone reads its CommonJS half.
const webhooks = pathToFileURL(createRequire(import.meta.url).resolve('@clerk/nextjs/webhooks')).href
registerHooks({
  resolve: (name, context, next) =>
    name === '@clerk/nextjs/webhooks' ? { url: webhooks, format: 'commonjs', shortCircuit: true } : next(name, context),
})
const { POST } = await import('../clerk/app/api/clerk-email/route.ts')

/** The secret of the example of Svix. */
export const SECRET = 'whsec_plJ3nmyCDGBKInavdOK15jsl'

export const sign = (id, time, body, secret = SECRET) =>
  `v1,${createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`${id}.${time}.${body}`).digest('base64')}`

/** One attempt of Clerk. Each has a time and a signature of its own, and the `svix-id` of the event. */
export const attempt = async (event, { id, secret, bare }) => {
  const body = JSON.stringify(event)
  const time = String(Math.floor(Date.now() / 1000))
  const headers = bare ? {} : { 'svix-id': id, 'svix-timestamp': time, 'svix-signature': sign(id, time, body, secret) }
  const response = await POST(new Request('https://yourshop.com/api/clerk-email', { method: 'POST', headers, body }))
  return [response.status, await response.json()]
}
