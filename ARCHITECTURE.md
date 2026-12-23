# Architecture

```mermaid
flowchart LR
  Web[Mobile web app / PWA] -- REST --> API
  Web <-- WebSocket --> Hub
  subgraph Node process, one or more
    API[Express API]
    Hub[WebSocket hub]
    Sim[Simulator, leader only]
  end
  Sim -- 1. insert ball --> DB[(Postgres)]
  Sim -- 2. publish --> Bus{{In memory or Redis pub/sub}}
  Bus --> Hub
  Sim -- 3. after fan-out --> AI[Commentary, summary, push]
  AI --> LLM[LLM API]
  API --> DB
  API --> LLM
```

## Data model

| Table | Key | Holds |
| --- | --- | --- |
| users | id (email unique) | name, bcrypt hash, role |
| balls | (match_id, seq) | game, innings, over, full delivery as JSON, commentary |
| predictions | (match_id, game, innings, over_no, user_id) | bucket, points |
| chat | id | user, text |
| summaries | (match_id, game, innings) | text and highlights |
| push_subs, settings | | push subscriptions, VAPID keys |

`seq` increases forever. The demo loops, so `game` counts matches and keeps them apart.
Balls from the last 10 games are kept (`RETAIN_GAMES`).

The primary keys do real work: one prediction per fan per over, and no two balls with one `seq`.

## How a reconnecting fan gets missed balls

1. The client remembers the last `seq` it saw and reconnects with `since=<seq>`, with
   exponential backoff and jitter.
2. The hub adds the socket to the fan-out set **first**, and buffers anything published.
3. It reads balls after `since` from the database and sends them.
4. It flushes the buffer, skipping any `seq` already sent, then goes live.

A ball is stored before it is published, so it is in the query result, the buffer, or both.

## How the AI is stopped from inventing stats

- **Ask the match:** the model never writes the answer. Rules (or the model, for odd phrasing)
  pick one intent from a fixed list; code computes the figure from stored balls and words it.
  Anything else is refused. The cost: it handles fewer kinds of question than free-form chat.
- **Commentary and summaries:** the model sees only that ball (or those innings facts). A line is
  kept only if every number in it appears in the source and it claims no wicket or boundary that
  did not happen. This cannot catch every false adjective, so the prompt also forbids invented detail.

## Prediction locking

The server's in-memory state changes before the first `await` of each delivery, so an over is
locked from its first ball, whatever the client's clock says.

## Trade-offs

| Choice | Why | Cost |
| --- | --- | --- |
| One service for API, sockets and web app | One deployment, no CORS | They scale together |
| Postgres only; Redis optional | Fewer free-tier parts | Rate limits are per instance without Redis |
| Simulator behind a Redis lock | Exactly one bowler with many instances | Short pause on failover |
| Store, then publish | Replay can never miss a published ball | A slow database delays the feed |
| Template line first, AI line later | Feed never waits for the model | Text changes a few seconds after the ball |
| JWT, role re-read from database | Simple; role changes apply at once | One query per authenticated request |
| Token in localStorage | Simple bearer auth, as the contract asks | Readable by script if there were an XSS hole |

## What breaks first at 100,000 fans

1. **Socket fan-out in one Node process.** A ball of roughly 500 bytes to 100,000 sockets is about
   50 MB of writes per ball. Run many instances behind a load balancer with Redis (already
   supported), and load test to find the number per instance. None has been measured beyond 50 here.
2. **Reconnect storms.** Each reconnect queries the database. Keep the last few hundred balls in
   memory per instance and serve replay from there.
3. **Client refetches.** The Predict tab fetches match state after every ball. Push `openOver`
   inside the ball message instead.
4. **Leaderboard.** It aggregates every prediction each over. Keep totals in a Redis sorted set.
5. **Push notifications** are sent from the simulator process. Move them to a queue and workers.
6. **REST reads** such as the scorecard (already computed once per ball) belong behind a CDN.
