# Auth0: send your emails through Galantis Engine

One Action sends each email of your Auth0 tenant from your own domain: codes, links, new passwords and invitations. It uses no npm package.

1. Verify your domain in [Galantis Engine](https://www.galantis.com/engine), and make an [API key](https://console.engine.galantis.com/api-keys) that can only send.
2. In Auth0, open Branding > Email Provider. Turn on **Use my own email provider** and choose **Custom Provider**.
3. In **From**, fill in an address on that domain, such as `login@news.yourshop.com`.
4. Replace the code in the editor with [`action.js`](action.js).
5. Press the key icon and add the secret `GALANTIS_API_KEY`.
6. Press **Save**, then **Send Test Email**.

## What Auth0 does with our answer

| What happened | What the Action does |
| --- | --- |
| We took the email | nothing more |
| We are busy or away, or no answer came within 12 seconds | `api.notification.retry()`: Auth0 tries up to 5 times in the next minutes |
| We refused the email, for example because the person reported you as spam | `api.notification.drop()`, with the reason, the cure and the message ID in your Auth0 log |
| The key or the sender isn't right | `api.notification.drop()`, with what to correct |

**A retry never sends twice.** Auth0 gives a notification no ID. `event.transaction.correlation_id` is not always there, and its page doesn't say that a retry keeps it. So the `Idempotency-Key` is a hash of the email itself. A new code or link makes a new email. The same words to the same person go once in 24 hours. The test email of Auth0 always goes, so after a lost answer that one can arrive twice.

**The words stay private.** The category is `authentication`: only the key that sent an email can read its words back. The welcome email is `transactional`. Everybody in your project who may read messages sees the subject, so keep the code out of it.
