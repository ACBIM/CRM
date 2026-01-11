import * as Joi from 'joi';

export const validationSchema = Joi.object({
  API_PORT: Joi.number().default(4000),
  API_CORS_ORIGINS: Joi.string().allow(''),
  DATABASE_URL: Joi.string().required(),
  JWT_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_SECRET: Joi.string().min(32).required(),
  JWT_EXPIRES_IN: Joi.string().default('12h'),
  JWT_ACCESS_TTL: Joi.string().default('43200'),
  STORAGE_ENDPOINT: Joi.string().required(),
  STORAGE_BUCKET: Joi.string().required(),
  STORAGE_ACCESS_KEY: Joi.string().required(),
  STORAGE_SECRET_KEY: Joi.string().required(),
  PDF_BASE_URL: Joi.string().uri().required(),
});
