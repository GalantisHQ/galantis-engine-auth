const crypto = require('crypto');

const API = 'https://api.engine.galantis.com/api/v1/messages';

// Auth0 ends an Action after 20 seconds. We stop earlier, so there is time left to ask for a retry.
const TIMEOUT = 12_000;

/**
 * Sends each email of your Auth0 tenant through Galantis Engine.
 *
 * It needs one secret, GALANTIS_API_KEY. The sender is the From address you set in Auth0, on a
 * domain that is verified in Galantis Engine.
 *
 * @param {import('@auth0/actions/custom-email-provider/v1').Event} event
 * @param {import('@auth0/actions/custom-email-provider/v1').CustomEmailProviderAPI} api
 */
exports.onExecuteCustomEmailProvider = async (event, api) => {
  const { from, to, subject, html, text, message_type: type } = event.notification;

  const secret = (event.secrets.GALANTIS_API_KEY || '').trim();
  if (!/^[\x21-\x7e]+$/.test(secret)) {
    api.notification.drop('Galantis Engine: add your API key to this Action, as the secret GALANTIS_API_KEY.');
    return;
  }

  const body = JSON.stringify({
    channel: 'email',
    // Only the key that sent an `authentication` email can read its text back.
    category: type === 'welcome_email' ? 'transactional' : 'authentication',
    from: from || undefined,
    to,
    subject,
    // These links sign somebody in, so they stay as Auth0 wrote them.
    html: html ? html.replace(/<a(?=\s)/gi, '<a data-galantis-plain') : undefined,
    text: text || undefined,
    tags: [{ name: 'auth0', value: type }],
  });

  // Auth0 gives a notification no ID. Its content is the same for every retry, and a new code or link
  // changes the content, so the content is the key. A click on Send Test Email always sends.
  const key =
    type === 'try_provider_configuration_email'
      ? crypto.randomUUID()
      : crypto.createHash('sha256').update(body).digest('hex');

  let response;
  let answer;
  try {
    response = await fetch(API, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
        'Galantis-Client': 'auth0/1.0.0',
        'Idempotency-Key': `auth0-${key}`,
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT),
    });
    answer = await response.json();
  } catch (error) {
    // No readable answer came back, so the email may already be on its way. With the same key, a retry
    // is safe. The text of this error isn't used: it can contain a header, and so your API key.
    const why = response ? response.status : error.name;
    api.notification.retry(`Galantis Engine gave no answer (${why}).`);
    return;
  }

  if (response.ok) {
    const { id, status, decision } = answer;
    if (status === 'refused') {
      api.notification.drop(
        `Galantis Engine refused the email: ${decision.reason}. ${decision.fix || ''} Message ${id}.`,
      );
    }
    return;
  }

  const error = answer.error || {};
  const detail = (error.details && error.details[0]) || {};
  const reason = [
    `Galantis Engine answered ${response.status}: ${detail.rule || error.code}.`,
    detail.message || error.message,
    detail.fix || error.fix,
  ]
    .filter(Boolean)
    .join(' ');

  // `retryable` is also true while our first answer to this same email is still being made.
  if (response.status === 429 || response.status >= 500 || error.retryable) {
    api.notification.retry(reason);
  } else {
    api.notification.drop(reason);
  }
};
