-- Add icon, color, and context columns to workspaces
ALTER TABLE "workspaces" ADD COLUMN "icon" text;
ALTER TABLE "workspaces" ADD COLUMN "color" text;
ALTER TABLE "workspaces" ADD COLUMN "context" text;
