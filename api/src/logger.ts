import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: undefined,
  redact: ['req.headers.authorization', 'paymentToken', 'password', 'passwordHash'],
});

export function getLogger(module?: string) {
  return module ? logger.child({ module }) : logger;
}
