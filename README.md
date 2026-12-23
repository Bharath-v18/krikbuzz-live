# Krikbuzz Live

A real-time cricket match centre: live score and ball-by-ball feed over WebSockets, over-by-over
predictions with a leaderboard, moderated fan chat, AI commentary and "Ask the match".

Node 22, Express, `ws`, Postgres, React (Vite). Any OpenAI-compatible LLM (default: Gemini).

## Run locally

```bash
npm ci
cp .env.example .env      # optionally add LLM_API_KEY
npm run build
npm start                 # http://localhost:3000
```

No database to install: with `DATABASE_URL` empty an embedded Postgres (PGlite) stores data in `.data/`.

Development with hot reload: `npm run dev` in one terminal, `npm run dev:web` in another.

| Command | What it does |
| --- | --- |
| `npm test` | Unit and API/WebSocket contract tests |
| `npm run loadtest -- <url> 50 30` | 50 WebSocket clients for 30 s; fails on a missed ball or a spread over 1 s |
| `npm run check-llm` | Confirms the LLM key and model work |

## Test logins

| Role | Email | Password |
| --- | --- | --- |
| Admin (local) | admin@krikbuzz.test | the `ADMIN_PASSWORD` in `.env` |
| Fan | sign up in the app | |

**Before submitting:** add the live link and the live fan and admin test logins here.

## API

| Method and path | Auth | Notes |
| --- | --- | --- |
| `GET /api/health` | | `{"status":"ok"}` |
| `POST /api/auth/signup`, `/login` | | returns `{token, user}` |
| `GET /api/matches`, `/api/matches/demo` | | state includes `openOver` |
| `GET /api/matches/:id/balls?since=<seq>` | | every retained ball after `seq` |
| `GET /api/matches/:id/scorecard`, `/summaries`, `/recent` | | |
| `POST /api/matches/:id/predictions` | fan | `{innings, over, bucket}`; 409 if locked or repeated |
| `GET /api/matches/:id/leaderboard` | | |
| `GET`, `POST /api/matches/:id/chat` | post: fan | 422 abuse, 429 over 5 per 10 s |
| `POST /api/matches/:id/ask` | fan | `{question}` returns `{answer}` |
| `POST /api/matches/:id/simulate` | admin | `{action: "ball" \| "wicket" \| "restart"}` |
| `WS /ws?matchId=demo&since=<seq>` | | `ball`, `commentary`, `leaderboard`, `chat`, `summary` messages |

## Feature status

| Item | Status |
| --- | --- |
| M1 auth and roles | Done, tested |
| M2 sequenced balls and scorecard | Done, tested |
| M3 realtime and replay | Done, tested locally with 50 clients. Re-run the load test against the live link |
| M4 predictions and leaderboard | Done, tested |
| M5 chat, rate limit, moderation | Done. Word list tested; LLM layer tested with a stand-in model |
| M6 AI commentary and Ask | Done. Guards tested with a stand-in model. Verify with a real key |
| M7 responsive, states, accessibility | Done; checked at 390 px. Not yet audited with a screen reader |
| G1 two instances with Redis | Done, tested locally including leader failover |
| G2 innings summary | Done |
| Bonus: offline scorecard (PWA) | Done, checked in Chromium |
| Bonus: wicket push notifications | Built. Not yet tried on a real device |
| Bonus: voice Ask | Built (Web Speech API; not all browsers). Not yet tried on a real device |

## Known limits

- AI commentary is generated only while someone is connected, in batches, up to `LLM_COMMENTARY_RPD`
  calls a day. Otherwise the plain template line stays.
- If the LLM is unreachable, moderation falls back to the word list alone.
- "Ask the match" answers about the current match only, from a fixed set of question types.
- If the instance running the simulator dies, another takes over in about 8 to 10 seconds.

## AI usage log

| Date | Tool | What it did |
| --- | --- | --- |
| 23 Dec 2026 | Claude | Wrote the initial code, tests and documentation from the problem statement |

Add your own entries as you review and change the code.
