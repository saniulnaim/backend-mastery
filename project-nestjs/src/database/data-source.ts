import { DataSource } from 'typeorm';
import { entities } from './database.config.js';

const url = process.env.DATABASE_URL ?? 'file:./dev.db';

export default new DataSource({ // configure database connection and metadata configuration for TypeORM
  type: 'better-sqlite3',
  database: url.replace(/^file:/, ''),
  entities,
  migrations: ['dist/database/migrations/*.js'],
  synchronize: false, // to stop auto synchronization of the database schema, we will use migrations instead
});


// PowerShell
/*
  Generate the migration
  $env:DATABASE_URL = "file:./empty.db"
  npm run migration:generate -- src/database/migrations/InitialSchema

  Check it works on a fresh database (PowerShell)
  $env:DATABASE_URL = "file:./verify.db"
  npm run migration:run
  npm run migration:generate -- --dryrun src/database/migrations/Check

  Clean up (PowerShell)
  Remove-Item empty.db, verify.db
  Remove-Item Env:DATABASE_URL
*/