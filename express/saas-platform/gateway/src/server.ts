import 'dotenv/config';
import { createApp } from './app.js';
import { loadConfig } from './lib/config.js';

const config = loadConfig(process.env);

createApp(config).listen(config.PORT, () => {
  console.log(`gateway running at http://localhost:${config.PORT}`);
});
