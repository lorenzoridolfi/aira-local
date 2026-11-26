import pino from 'pino';

/**
 * Instância pino de bootstrap — usada onde o Nest/LoggerModule ainda não está
 * disponível (carregamento de secret, factory de providers do DI). Mantém a
 * MESMA config base do LoggerModule (`app.module.ts`) para que os logs já saiam
 * em JSON estruturado e sejam capturados corretamente pelo Fluent Bit → CloudWatch.
 */
export function createBootstrapLogger() {
  return pino({
    level: process.env.LOG_LEVEL ?? 'info',
    base: { service: 'api-auth' },
    formatters: { level: (label) => ({ level: label }) },
    timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
  });
}

export type BootstrapLogger = ReturnType<typeof createBootstrapLogger>;
