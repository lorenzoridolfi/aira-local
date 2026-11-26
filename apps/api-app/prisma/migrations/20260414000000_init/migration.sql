-- Extensões
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- tenants
CREATE TABLE "tenants" (
  "id"         uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "name"       text NOT NULL,
  "slug"       text NOT NULL UNIQUE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- users
CREATE TABLE "users" (
  "id"          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenant_id"   uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "keycloak_id" text NOT NULL UNIQUE,
  "email"       text NOT NULL,
  "name"        text NOT NULL,
  "app_role"    text NOT NULL,
  "created_at"  timestamptz NOT NULL DEFAULT now(),
  "updated_at"  timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("tenant_id", "email")
);
CREATE INDEX "users_tenant_id_idx" ON "users"("tenant_id");

-- workspaces
CREATE TABLE "workspaces" (
  "id"         uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenant_id"  uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "name"       text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "workspaces_tenant_id_idx" ON "workspaces"("tenant_id");

-- workspace_members
CREATE TABLE "workspace_members" (
  "id"           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  "tenant_id"    uuid NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "user_id"      uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role"         text NOT NULL,
  "created_at"   timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("workspace_id", "user_id")
);
CREATE INDEX "workspace_members_tenant_id_idx" ON "workspace_members"("tenant_id");

-- Row-Level Security
-- Policy pattern: linhas com tenant_id = current_setting('app.tenant_id').
-- O middleware Prisma executa SET LOCAL app.tenant_id = '<uuid>' antes de cada query.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "workspaces" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "workspace_members" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "users"
  USING (tenant_id::text = current_setting('app.tenant_id', true));

CREATE POLICY "tenant_isolation" ON "workspaces"
  USING (tenant_id::text = current_setting('app.tenant_id', true));

CREATE POLICY "tenant_isolation" ON "workspace_members"
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- A tabela `tenants` não tem RLS: ela é o ponto de entrada (lookup por slug/email).
