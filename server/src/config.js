import 'dotenv/config';
const env = process.env;
const production = env.NODE_ENV === 'production';
if (production && !env.JWT_SECRET) throw new Error('JWT_SECRET is required in production');

export const config = {
  port: Number(env.PORT || 3000),
  jwtSecret: env.JWT_SECRET || 'dev-only-secret',
  databaseUrl: env.DATABASE_URL || '',        // empty = embedded Postgres (PGlite)
  dataDir: env.DATA_DIR || './.data',         // where PGlite stores files; 'memory' for tests
  redisUrl: env.REDIS_URL || '',              // set this to run more than one instance
  adminEmail: env.ADMIN_EMAIL || (production ? '' : 'admin@krikbuzz.test'),
  adminPassword: env.ADMIN_PASSWORD || (production ? '' : 'admin12345'),
  ballIntervalMs: Number(env.BALL_INTERVAL_MS || 2500), // must stay under 3000
  simulator: env.SIMULATOR !== 'off',
  retainGames: Number(env.RETAIN_GAMES || 10),
  llm: {
    apiKey: env.LLM_API_KEY || '',
    baseUrl: (env.LLM_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai').replace(/\/+$/, ''),
    model: env.LLM_MODEL || 'gemini-3.5-flash-lite',
    reasoningEffort: env.LLM_REASONING_EFFORT ?? 'low', // empty string = do not send
    commentaryPerMinute: Number(env.LLM_COMMENTARY_RPM || 8),
    commentaryPerDay: Number(env.LLM_COMMENTARY_RPD || 350), // leaves quota for chat and Ask
  },
};
