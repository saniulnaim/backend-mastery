import 'dotenv/config';
import app from './app.js';
import { keys } from './lib/keys.js';

// Fail at startup, not on the first login, if the signing key is missing.
const { kid, accepted } = keys();
for (const other of accepted.keys()) {
  if (other !== kid) console.log(`Also accepting tokens signed with the previous key (${other})`);
}

const port = Number(process.env.PORT) || 3011;

app.listen(port, () => {
  console.log(`auth-service running at http://localhost:${port}`);
});
