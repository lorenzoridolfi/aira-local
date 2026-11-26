-- Avatar do usuário vindo do Google SSO (claim `picture` do ID token).
-- Nulo para quem só entra por e-mail/senha; o front cai no avatar gerado.

-- AlterTable
ALTER TABLE "users" ADD COLUMN "avatar_url" TEXT;
