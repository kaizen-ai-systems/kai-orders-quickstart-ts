# Kai Orders Sample · 60-second text-to-SQL quickstart in TypeScript

Ask **“What is the total for completed orders?”** and see the SQL, result rows and source tables. Kai hosts the read-only Orders Sample, so you can start without setting up a database.

## Ask your first question

Use Node.js 22.9+ and a dashboard API key from [Kaizen AI Systems](https://www.kaizenaisystems.com).

```sh
npm ci
cp .env.example .env
```

Set `KAIZEN_API_KEY` in `.env`. Keep this file private. Leave `KAIZEN_API_BASE_URL` commented out unless you use a trusted alternative Kaizen endpoint.

```sh
npm start
```

The CLI creates or reopens the sample and uses its source ID for the query. If Kai asks a follow-up, enter the number beside your choice.

| Response | What happens |
| --- | --- |
| `completed` | Prints SQL and rows, then table provenance when available. `full` comes from parsing the executed SQL. `limited` uses generation metadata. |
| `needs_clarification` | Waits for you. A network failure or timeout triggers one retry with the same selection and idempotency key. |
| `abstained` | Withholds the answer and SQL when Kai cannot prove the result. |
| `rejected` | Suggests rephrasing the question. |

To ask something else, change `prompt` in [src/orders-sample.ts](src/orders-sample.ts). If input ends early, run again in an interactive terminal. For 403 or 404, check your key and sample access. A 503 means the sample is unavailable.

## Test offline

After installation, run `npm run typecheck` and `npm test`. The [E2E suite](tests/e2e.mjs) runs the CLI against a local HTTP server with a fake key, including a dropped clarification response. No account or database is required.

[MIT license](LICENSE) · [Kaizen TypeScript SDK 0.25.0](https://www.npmjs.com/package/@kaizen-ai-systems/sdk/v/0.25.0)
