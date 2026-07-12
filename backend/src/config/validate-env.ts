const PLACEHOLDER_SECRETS = new Set([
  'postgres',
  'password',
  'change-me',
  'change-me-to-a-long-random-string',
  'agv-personal-local-only-change-me',
]);

export function validateEnvironment(config: Record<string, unknown>) {
  const env = { ...config } as Record<string, string>;
  const production = env.NODE_ENV === 'production';

  if (!env.AUTH_MODE) env.AUTH_MODE = 'local';
  if (!env.DB_SYNCHRONIZE) env.DB_SYNCHRONIZE = production ? 'false' : 'true';

  if (production) {
    const jwt = env.JWT_SECRET || '';
    const dbPassword = env.DB_PASSWORD || '';
    const errors: string[] = [];

    if (env.AUTH_MODE !== 'local') errors.push('AUTH_MODE must be local');
    if (
      jwt.length < 32 ||
      PLACEHOLDER_SECRETS.has(jwt) ||
      jwt.startsWith('replace-with-')
    ) {
      errors.push(
        'JWT_SECRET must be a non-placeholder value with at least 32 characters',
      );
    }
    if (
      dbPassword.length < 12 ||
      PLACEHOLDER_SECRETS.has(dbPassword) ||
      dbPassword.startsWith('replace-with-')
    ) {
      errors.push(
        'DB_PASSWORD must be a non-placeholder value with at least 12 characters',
      );
    }
    if (!env.DB_HOST || !env.DB_NAME || !env.DB_USERNAME) {
      errors.push('DB_HOST, DB_NAME and DB_USERNAME are required');
    }

    if (errors.length) {
      throw new Error(
        `Invalid production configuration:\n- ${errors.join('\n- ')}`,
      );
    }
  }

  return env;
}
