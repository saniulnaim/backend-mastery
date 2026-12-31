-- One database per service, so no service reads another's tables.
--
-- Postgres runs this only when the pgdata volume is first created. After adding
-- a database here, either recreate the volume (docker compose down -v, which
-- deletes all data) or create it by hand:
--   docker compose exec postgres createdb -U postgres <name>

-- express/saas-platform
CREATE DATABASE express_saas_auth;
CREATE DATABASE express_saas_products;

-- nestjs/saas-platform
CREATE DATABASE nest_saas_auth;
CREATE DATABASE nest_saas_products;
