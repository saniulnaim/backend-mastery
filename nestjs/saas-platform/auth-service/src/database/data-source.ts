import { DataSource } from 'typeorm';
import { databaseConfig } from './database.config.js';

// For the TypeORM CLI (the db:* scripts). The app itself uses TypeOrmModule.
export default new DataSource(databaseConfig());
