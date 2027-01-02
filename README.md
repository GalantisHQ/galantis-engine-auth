[![Galantis Engine for Auth0 and Clerk](https://raw.githubusercontent.com/GalantisHQ/galantis-engine-auth/main/.github/cover.png)](https://www.galantis.com/engine/auth0)

# Galantis Engine for Auth0 and Clerk

[![License: MIT](https://img.shields.io/badge/license-MIT-143cff)](LICENSE)

[Guide for Auth0](https://www.galantis.com/engine/auth0) · [Guide for Clerk](https://www.galantis.com/engine/clerk) · [Documentation](https://www.galantis.com/engine/docs) · [Get an API key](https://console.engine.galantis.com/sign-up)

The emails with codes, links and new passwords of your sign-in service, sent from your own domain through [Galantis Engine](https://www.galantis.com/engine), one API for email and WhatsApp.

| Your sign-in service | What you need |
| --- | --- |
| [Auth0](auth0/README.md) | one Action to paste |
| [Clerk](clerk/README.md) | one route in your Next.js app |

Both do the same three things. When we are busy or away, the service tries again. A repeat never sends twice. When we refuse an email, the reason stands in your log.

## Test it on your own machine

```bash
npx mocksend run -- npm run dev
```

The route for Clerk then hands its emails to [Mocksend by Galantis Engine](https://github.com/GalantisHQ/galantis-engine-mocksend), and nobody gets them. You read each one at http://127.0.0.1:4800, with its code. You need no key of ours. Set `CLERK_WEBHOOK_SIGNING_SECRET` as always. Clerk reaches the route on your machine through a tunnel.

The Action for Auth0 runs at Auth0, not on your machine, so this is not for that one.

An app in a container, or in Bun or Deno, doesn't take part in this. It sends for real until you [set its address](https://github.com/GalantisHQ/galantis-engine-mocksend/blob/main/docs/connect-your-app.md).

## Work on it

Node 22.18 or higher.

```bash
npm ci --ignore-scripts
npm test         # both files, against a stand-in for the API
npm run types    # against the types of Auth0 and Clerk
npm run live     # against a test environment: GALANTIS_TEST_API and a sandbox key in GALANTIS_TEST_KEY
```

The tests run the Action in Auth0's own test tool, with its own sample event, and the route with Clerk's own check of the signature. `test/contract.json` is a cut of the API contract. The stand-in holds each request and each answer against it.

## Documentation and help

- [Galantis Engine for Auth0](https://www.galantis.com/engine/auth0): how it works, with examples
- [Galantis Engine for Clerk](https://www.galantis.com/engine/clerk): how it works, with examples
- [Documentation](https://www.galantis.com/engine/docs) and [every error with its fix](https://www.galantis.com/engine/messaging/errors)
- For AI assistants and coding agents: [llms.txt](https://www.galantis.com/engine/llms.txt). Every page of the documentation is also there as Markdown: add `.md` to its address
- Questions: support@galantis.com, or [an issue on GitHub](https://github.com/GalantisHQ/galantis-engine-auth/issues)

## License

[MIT](LICENSE). Galantis is a trade name of DigiFist BV, Antwerp, Belgium. Auth0 and Clerk are trademarks of their owners. This code is made by Galantis.
