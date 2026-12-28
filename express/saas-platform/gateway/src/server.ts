import 'dotenv/config';
import { createApp } from './app.js';
import { loadConfig } from './lib/config.js';

const config = loadConfig(process.env);

createApp(config).listen(config.PORT, (error) => {
  // Express 5 reports a failed listen (port already in use) here.
  if (error) throw error;
  console.log(`gateway running at http://localhost:${config.PORT}`);
});
