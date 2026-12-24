\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_database WHERE datname='deadlockbot') OR
     EXISTS (SELECT FROM pg_roles WHERE rolname='deadlockbot') THEN
    RAISE EXCEPTION 'deadlockbot database or role already exists. No change made.';
  END IF;
END $$;
CREATE ROLE deadlockbot LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
SET LOCAL password_encryption = 'scram-sha-256';
\echo Choose a NEW password for deadlockbot. Enter it twice.
\password deadlockbot
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_authid WHERE rolname='deadlockbot' AND rolpassword IS NOT NULL) THEN
    RAISE EXCEPTION 'Password not set. Rolling back.';
  END IF;
END $$;
COMMIT;
CREATE DATABASE deadlockbot OWNER deadlockbot ENCODING 'UTF8' TEMPLATE template0;
REVOKE CONNECT ON DATABASE deadlockbot FROM PUBLIC;
GRANT CONNECT ON DATABASE deadlockbot TO deadlockbot;
