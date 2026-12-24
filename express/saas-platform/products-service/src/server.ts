import 'dotenv/config';
import app from './app.js';

const port = Number(process.env.PORT) || 3012;

app.listen(port, () => {
  console.log(`products-service running at http://localhost:${port}`);
});
