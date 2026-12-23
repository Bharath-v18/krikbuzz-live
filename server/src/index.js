import { config } from './config.js';
import { createApp } from './app.js';

const app = await createApp(config);
app.server.listen(config.port, () => {
  console.log(`Krikbuzz Live on http://localhost:${config.port}`);
  app.match.start();
});
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close().finally(() => process.exit(0)));
