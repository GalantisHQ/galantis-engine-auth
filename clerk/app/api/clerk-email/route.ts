import { verifyWebhook } from '@clerk/nextjs/webhooks'
import type { NextRequest } from 'next/server'

const API = 'https://api.engine.galantis.com/api/v1/messages'
const TIMEOUT = 12_000

// Galantis Engine recognizes a repeat for 24 hours. Clerk tries for longer than that, and you can replay
// an event for 30 days. An older email isn't sent, so nobody gets it twice.
const OLDEST = 23 * 60 * 60 * 1000

/**
 * Sends the emails that Clerk leaves to you, those with "Delivered by Clerk" off, through
 * Galantis Engine.
 *
 * Clerk tries again after every answer that isn't a 2xx. So 2xx here means: done, or sending it again
 * changes nothing. No part of the email goes into a log, because it contains a code or a link.
 */
export async function POST(request: NextRequest) {
  const { CLERK_WEBHOOK_SIGNING_SECRET, GALANTIS_FROM } = process.env
  const secret = process.env.GALANTIS_API_KEY?.trim()
  if (!CLERK_WEBHOOK_SIGNING_SECRET || !secret) {
    return say(500, 'Set CLERK_WEBHOOK_SIGNING_SECRET and GALANTIS_API_KEY.')
  }

  let event
  try {
    event = await verifyWebhook(request)
  } catch {
    return say(400, 'This call is not signed with your CLERK_WEBHOOK_SIGNING_SECRET.')
  }

  if (event.type !== 'email.created') return Response.json({ status: 'ignored', reason: event.type })

  const email = event.data
  if (email.delivered_by_clerk) return Response.json({ status: 'ignored', reason: 'delivered by Clerk' })
  if (!email.to_email_address) return say(200, `Clerk email ${email.id} has no address.`)
  if (Date.now() - event.timestamp > OLDEST) {
    return say(200, `Clerk email ${email.id} is too old, so it was not sent.`)
  }

  const body = JSON.stringify({
    channel: 'email',
    // Only the key that sent an `authentication` email can read its text back.
    category: 'authentication',
    from: GALANTIS_FROM || undefined,
    to: email.to_email_address,
    subject: email.subject || undefined,
    // These links sign somebody in, so they stay as Clerk wrote them.
    html: email.body?.replace(/<a(?=\s)/gi, '<a data-galantis-plain') || undefined,
    text: email.body_plain || undefined,
    tags: /^[\w-]{1,64}$/.test(email.slug ?? '') ? [{ name: 'clerk', value: email.slug }] : undefined,
  })

  let response: Response | undefined
  let answer
  try {
    response = await fetch(API, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
        'Galantis-Client': 'clerk/1.0.0',
        // The same for every attempt Clerk makes for this email.
        'Idempotency-Key': `clerk-${request.headers.get('svix-id')}`,
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT),
    })
    answer = await response.json()
  } catch (error) {
    // No readable answer came back, so the email may already be on its way. With the same key, another
    // attempt is safe. The text of this error isn't used: it can contain a header, and so your key.
    const why = response ? response.status : (error as Error).name
    return say(503, `Clerk email ${email.id}: Galantis Engine gave no answer (${why}).`)
  }

  if (response.ok) {
    const { id, status, decision } = answer
    if (status !== 'refused') return Response.json({ status: 'sent', id })
    return say(200, `Clerk email ${email.id} was refused: ${decision.reason}. ${decision.fix ?? ''} Message ${id}.`)
  }

  const error = answer.error ?? {}
  const detail = error.details?.[0] ?? {}
  const reason = [
    `Clerk email ${email.id}: Galantis Engine answered ${response.status}, ${detail.rule ?? error.code}.`,
    detail.message ?? error.message,
    detail.fix ?? error.fix,
  ]
    .filter(Boolean)
    .join(' ')

  // `retryable` is also true while our first answer to this same email is still being made.
  if (response.status === 429 || response.status >= 500 || error.retryable) return say(503, reason)
  // A key that doesn't work says nothing about the email. Clerk keeps trying while you fix it.
  if (response.status === 401 || response.status === 403) return say(500, reason)
  return say(200, reason)
}

/** The same text in your log and in Clerk, under Message Attempts of the endpoint. */
function say(status: number, reason: string) {
  console.error(reason)
  return Response.json({ status: status === 200 ? 'not sent' : 'failed', reason }, { status })
}
