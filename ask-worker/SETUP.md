# Ask Ram with Claude: setup

This Worker lets the Ask Ram chat answer with Claude. The site sends each
question here, the Worker picks the few matching notes from
`assets/chat/kb.json`, and Claude writes a short answer from those notes only.
Your Anthropic API key lives only in the Worker as an encrypted secret. It is
never in the repo, in `config.js`, or in the browser.

Until `askApi` is set in `config.js`, the site keeps the keyword-only guide and
sends nothing anywhere.

## 1. Get the Worker running

From this folder:

```sh
npm ci
npx wrangler login
npx wrangler kv namespace create ASK_RATE
```

Paste the `id` it prints into `wrangler.toml` under `[[kv_namespaces]]`.
The rate limit fails closed, so the Worker answers nothing until this is set.

## 2. Add your API key as a secret

Pick one. Don't paste the key into a chat, an issue, or a file.

- Terminal: `npx wrangler secret put ANTHROPIC_API_KEY`, then paste the key at the prompt.
- Dashboard: Workers & Pages, open `ram-ask-worker`, Settings, Variables and Secrets,
  Add. Choose the **Secret** type and name it `ANTHROPIC_API_KEY`.

To rotate the key later, run the same command again with the new key, then
delete the old key in the Anthropic Console.

## 3. Deploy

```sh
npx wrangler deploy
```

Wrangler prints the Worker's address, for example
`https://ram-ask-worker.<your-subdomain>.workers.dev`. Check it with
`curl https://ram-ask-worker.<your-subdomain>.workers.dev/health`.

If vellamsetti.com is on Cloudflare DNS you can add a custom domain instead,
such as `ask.ram.vellamsetti.com`, under the Worker's Settings, Domains & Routes.

## 4. Turn it on in the site

In `config.js`, set `askApi` to the Worker's origin with no path:

```js
askApi: "https://ram-ask-worker.<your-subdomain>.workers.dev"
```

Commit and push. The chat then says its answers are written by Claude, and
falls back to the keyword guide whenever the Worker can't answer.

## Cost and limits

- Model: `claude-opus-5-5` at low effort (the `MODEL` var in `wrangler.toml`).
  Each question sends about 1,500 input tokens and gets a short answer, which
  comes to roughly 1 to 2 cents per question at $4 / $20 per million tokens.
  You can set `MODEL` to a cheaper model, such as `claude-haiku-5-5`, and redeploy.
- `RATE_LIMIT_MAX` questions per visitor per `RATE_LIMIT_WINDOW_SECONDS` (20 an hour).
- `DAILY_LIMIT` questions for the whole site per UTC day (300), which caps spend at a few dollars a day.
- Set a monthly spend limit in the Anthropic Console as a backstop.
- Refusal fallbacks are on: if a safety check declines on the main model, the
  API retries on a fallback model it picks, instead of returning nothing.

## What the Worker accepts

- `POST /ask` with `{ "question": "...", "history": [{ "question", "answer" }] }`
  from an origin in `CORS_ORIGINS` only. History is cut to the last 3 turns.
- Private questions (phone, address, pay, health, exams) get the standard
  privacy reply and never reach Claude.
- `GET /health` returns `{ "ok": true }`.

## Tests

```sh
npm test
npm run typecheck
```
