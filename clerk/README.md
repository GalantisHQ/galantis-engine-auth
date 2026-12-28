# Clerk: send your emails through Galantis Engine

One route of your Next.js app sends the emails that Clerk leaves to you, from your own domain.

1. Verify your domain in [Galantis Engine](https://www.galantis.com/engine), and make an [API key](https://console.engine.galantis.com/api-keys) that can only send.
2. Copy [`route.ts`](app/api/clerk-email/route.ts) to `app/api/clerk-email/route.ts`. It uses `@clerk/nextjs`, which you have. Does `clerkMiddleware()` protect your routes? Leave this one open: the signature is its lock.
3. In the Clerk Dashboard, open Webhooks and add the endpoint `https://yourshop.com/api/clerk-email` with the event `email.created`.
4. Set three variables where your app runs:

   ```ini
   CLERK_WEBHOOK_SIGNING_SECRET=whsec_...
   GALANTIS_API_KEY=your-api-key
   GALANTIS_FROM=Your Shop <login@news.yourshop.com>
   ```

5. Turn off **Delivered by Clerk** for each email template. The emails that keep it on, Clerk sends itself, and the route leaves those alone.

## What Clerk does with our answer

| What happened | The route answers | Clerk |
| --- | --- | --- |
| We took the email | `200`, with the message ID | stops |
| We are busy or away, or no answer came within 12 seconds | `503` | tries again |
| We refused the email | `200`, with the reason and the message ID | stops |
| The key isn't right, or a variable is missing | `500`, with what to correct | tries again |

You read the reason in your own log, and in Clerk under Message Attempts of the endpoint. No code, link, address or key goes into a log.

**An attempt never sends twice.** Each attempt of Clerk for one event has the same `svix-id`, and that is the `Idempotency-Key`. We know it for 24 hours, and Clerk goes on for longer. So an email older than 23 hours isn't sent.

**The subject.** Everybody in your project who may read messages sees it. The words of an email with the category `authentication` only its own key can read back. So keep the code out of the subject of your Clerk templates.

**The name of the event.** The types that Clerk publishes in `@clerk/backend` 3.41.0 say `email.created`. Its page on templates writes `emails.created`.

**The sender and the reply address.** The event names only the part before the `@`, so the sender is `GALANTIS_FROM`. Without it we take your default sender. The Reply-To of a Clerk template isn't in the event: set it at your sender in Galantis Engine.
