# AI tools

## Development tools

| Tool | Purpose | Engineering contribution |
|---|---|---|
| ChatGPT | Architecture discussion, feature planning, debugging, test design, documentation | Helped reason about transactions, inventory, coupons, pricing and integration tests; drafted documentation and implementation suggestions reviewed by the developer |
| Claude (Anthropic) | AI-assisted development and code review | Used during development as confirmed by the project owner. Specific task-by-task attribution and model/version are not recorded in the supplied archive. |

The developers retain responsibility for business rules, source review, testing and merge decisions. AI assistance is not evidence that a feature is correct or tested.

## Runtime AI (separate from development tools)

The website assistant uses **Gemini API** (`src/modules/assistant/gemini.client.ts`) for bounded function calling. Its backend resolves approved tools, checks user authorization, uses Redis-backed temporary drafts and requires customer confirmation before creating an order. The model is configurable (`GEMINI_MODEL`); the default is `gemini-flash-latest`. Gemini is optional configuration, and the API can boot without an API key. Live provider availability and model quality were not tested in this review.

No Telegram bot or local LLM is part of this source snapshot. No other AI development tool is attributed without confirmation.

## Responsible use

- Review generated code against the real project, migrations and authorization boundaries.
- Run build, lint and tests before merging; distinguish suggestions from verified results.
- Never share credentials, production customer data or API secrets. Keep keys in environment configuration.
- Keep the runtime model away from unrestricted SQL and privileged actions; use allow-listed tools and confirmation.
