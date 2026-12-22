import { MigrationInterface, QueryRunner } from "typeorm";

export class AuthTokens1796719441872 implements MigrationInterface {
    name = 'AuthTokens1796719441872'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "refresh_tokens" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "userId" integer NOT NULL, "tokenHash" varchar NOT NULL, "expiresAt" datetime NOT NULL, "revokedAt" datetime, "createdAt" datetime NOT NULL DEFAULT (datetime('now')), CONSTRAINT "UQ_c25bc63d248ca90e8dcc1d92d06" UNIQUE ("tokenHash"))`);
        await queryRunner.query(`CREATE INDEX "IDX_610102b60fea1455310ccd299d" ON "refresh_tokens" ("userId") `);
        await queryRunner.query(`CREATE TABLE "verification_tokens" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "userId" integer NOT NULL, "type" varchar CHECK( "type" IN ('EMAIL_VERIFY','PASSWORD_RESET') ) NOT NULL, "tokenHash" varchar NOT NULL, "expiresAt" datetime NOT NULL, "usedAt" datetime, "createdAt" datetime NOT NULL DEFAULT (datetime('now')), CONSTRAINT "UQ_95dc856379282e84bc4de3c790f" UNIQUE ("tokenHash"))`);
        await queryRunner.query(`CREATE INDEX "IDX_cfb09b69a48de5ebbb68404ab7" ON "verification_tokens" ("userId", "type") `);
        await queryRunner.query(`CREATE TABLE "temporary_users" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "email" varchar NOT NULL, "passwordHash" varchar NOT NULL, "name" varchar NOT NULL, "role" varchar CHECK( "role" IN ('CUSTOMER','ADMIN') ) NOT NULL DEFAULT ('CUSTOMER'), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')), "emailVerifiedAt" datetime, "googleId" varchar, CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "UQ_93124f92af3bd84a60e424644bb" UNIQUE ("googleId"))`);
        await queryRunner.query(`INSERT INTO "temporary_users"("id", "email", "passwordHash", "name", "role", "createdAt", "updatedAt") SELECT "id", "email", "passwordHash", "name", "role", "createdAt", "updatedAt" FROM "users"`);
        await queryRunner.query(`DROP TABLE "users"`);
        await queryRunner.query(`ALTER TABLE "temporary_users" RENAME TO "users"`);
        await queryRunner.query(`CREATE TABLE "temporary_users" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "email" varchar NOT NULL, "passwordHash" varchar, "name" varchar NOT NULL, "role" varchar CHECK( "role" IN ('CUSTOMER','ADMIN') ) NOT NULL DEFAULT ('CUSTOMER'), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')), "emailVerifiedAt" datetime, "googleId" varchar, CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "UQ_93124f92af3bd84a60e424644bb" UNIQUE ("googleId"))`);
        await queryRunner.query(`INSERT INTO "temporary_users"("id", "email", "passwordHash", "name", "role", "createdAt", "updatedAt", "emailVerifiedAt", "googleId") SELECT "id", "email", "passwordHash", "name", "role", "createdAt", "updatedAt", "emailVerifiedAt", "googleId" FROM "users"`);
        await queryRunner.query(`DROP TABLE "users"`);
        await queryRunner.query(`ALTER TABLE "temporary_users" RENAME TO "users"`);
        await queryRunner.query(`DROP INDEX "IDX_610102b60fea1455310ccd299d"`);
        await queryRunner.query(`CREATE TABLE "temporary_refresh_tokens" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "userId" integer NOT NULL, "tokenHash" varchar NOT NULL, "expiresAt" datetime NOT NULL, "revokedAt" datetime, "createdAt" datetime NOT NULL DEFAULT (datetime('now')), CONSTRAINT "UQ_c25bc63d248ca90e8dcc1d92d06" UNIQUE ("tokenHash"), CONSTRAINT "FK_610102b60fea1455310ccd299de" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION)`);
        await queryRunner.query(`INSERT INTO "temporary_refresh_tokens"("id", "userId", "tokenHash", "expiresAt", "revokedAt", "createdAt") SELECT "id", "userId", "tokenHash", "expiresAt", "revokedAt", "createdAt" FROM "refresh_tokens"`);
        await queryRunner.query(`DROP TABLE "refresh_tokens"`);
        await queryRunner.query(`ALTER TABLE "temporary_refresh_tokens" RENAME TO "refresh_tokens"`);
        await queryRunner.query(`CREATE INDEX "IDX_610102b60fea1455310ccd299d" ON "refresh_tokens" ("userId") `);
        await queryRunner.query(`DROP INDEX "IDX_cfb09b69a48de5ebbb68404ab7"`);
        await queryRunner.query(`CREATE TABLE "temporary_verification_tokens" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "userId" integer NOT NULL, "type" varchar CHECK( "type" IN ('EMAIL_VERIFY','PASSWORD_RESET') ) NOT NULL, "tokenHash" varchar NOT NULL, "expiresAt" datetime NOT NULL, "usedAt" datetime, "createdAt" datetime NOT NULL DEFAULT (datetime('now')), CONSTRAINT "UQ_95dc856379282e84bc4de3c790f" UNIQUE ("tokenHash"), CONSTRAINT "FK_8eb720a87e85b20fdfc69c38269" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION)`);
        await queryRunner.query(`INSERT INTO "temporary_verification_tokens"("id", "userId", "type", "tokenHash", "expiresAt", "usedAt", "createdAt") SELECT "id", "userId", "type", "tokenHash", "expiresAt", "usedAt", "createdAt" FROM "verification_tokens"`);
        await queryRunner.query(`DROP TABLE "verification_tokens"`);
        await queryRunner.query(`ALTER TABLE "temporary_verification_tokens" RENAME TO "verification_tokens"`);
        await queryRunner.query(`CREATE INDEX "IDX_cfb09b69a48de5ebbb68404ab7" ON "verification_tokens" ("userId", "type") `);
    }

    // Hand-written, for two reasons.
    //
    // 1. The generated down() renames "users" to "temporary_users", and SQLite then
    //    rewrites the foreign keys of reviews, carts and orders to point at
    //    "temporary_users", which is dropped afterwards (same problem as
    //    InitialSchema). Here the OLD shape is built under another name and renamed
    //    to "users" last, so the other tables keep pointing at "users".
    //
    // 2. Rebuilding "users" means DROP TABLE users. With foreign keys ON that
    //    deletes the user's reviews, carts and orders through ON DELETE CASCADE.
    //    TypeORM opens a transaction BEFORE calling down() (unlike up()), and
    //    PRAGMA foreign_keys is ignored inside a transaction, so it must be switched
    //    off here: end the transaction, switch off, rebuild in our own transaction,
    //    switch on, and open a transaction again for TypeORM to finish with.
    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.commitTransaction();
        await queryRunner.query(`PRAGMA foreign_keys = OFF`);
        await queryRunner.startTransaction();

        try {
            await queryRunner.query(`DROP TABLE "verification_tokens"`);
            await queryRunner.query(`DROP TABLE "refresh_tokens"`);

            await queryRunner.query(`CREATE TABLE "users_old" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "email" varchar NOT NULL, "passwordHash" varchar NOT NULL, "name" varchar NOT NULL, "role" varchar CHECK( "role" IN ('CUSTOMER','ADMIN') ) NOT NULL DEFAULT ('CUSTOMER'), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')), CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"))`);
            // Google-only users have no password; the old column is NOT NULL, so they
            // get an empty hash, which no password can match (they just cannot log in).
            await queryRunner.query(`INSERT INTO "users_old"("id", "email", "passwordHash", "name", "role", "createdAt", "updatedAt") SELECT "id", "email", COALESCE("passwordHash", ''), "name", "role", "createdAt", "updatedAt" FROM "users"`);
            await queryRunner.query(`DROP TABLE "users"`);
            await queryRunner.query(`ALTER TABLE "users_old" RENAME TO "users"`);

            await queryRunner.commitTransaction();
        } catch (error) {
            await queryRunner.rollbackTransaction();
            throw error;
        } finally {
            await queryRunner.query(`PRAGMA foreign_keys = ON`);
            // TypeORM expects its transaction to still be open: it commits it
            // (or rolls it back after an error) once down() returns.
            await queryRunner.startTransaction();
        }
    }

}
