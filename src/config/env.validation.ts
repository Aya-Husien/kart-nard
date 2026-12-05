import Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  DATABASE_URL: Joi.string().uri().required(),
  // Optional on purpose: the API must boot without the assistant configured.
  GEMINI_API_KEY: Joi.string().allow('').optional(),
  GEMINI_MODEL: Joi.string().default('gemini-flash-latest'),
  // Lower = faster. 'off' sends no thinking setting (use it for models without thinkingLevel, e.g. 2.5).
  GEMINI_THINKING_LEVEL: Joi.string().valid('minimal', 'low', 'medium', 'high', 'off').default('low'),
  SUBSCRIPTION_SELECTION_WINDOW_HOURS: Joi.number().integer().min(1).default(72),
});

