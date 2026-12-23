
import express from 'express'; // for request handling and routing and run server
import helmet from 'helmet'; // set security headers to protect the app from well-known web vulnerabilities
import cors from 'cors'; // communication between different origins (fe and be)
import { apiReference } from '@scalar/express-api-reference'; // API docs UI

import { corsOptions } from './lib/cors.js';
import { openapiDocument } from './lib/openapi.js';

import routes from './routes/index.js';
import { errorHandler } from './middlewares/error-handler.js';

// app is the main entry point ot the application
const app = express(); // to create an instance of the express application
// Builder Pattern

// registering middleware (by app.use method) to the application (work like a middleman between the request and response)
// API docs (like Swagger in .NET): open /docs in the browser.
// Mounted before helmet() because helmet's default Content-Security-Policy
// blocks the Scalar script, which is loaded from a CDN.
app.get('/openapi.json', (_req, res) => {
  res.json(openapiDocument);
});
app.use('/docs', apiReference({ url: '/openapi.json' }));

app.use(helmet());
app.use(cors(corsOptions)); // only origins in CORS_ORIGIN (the Angular frontend) may call the API from a browser
app.use(express.json()); // JSON request body parse করে, যদি থাকে

app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    framework: 'Express.js',
    message: 'Backend is running',
  });
});

app.use(routes);

app.use((req, res) => {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
});

app.use(errorHandler);

export default app;
