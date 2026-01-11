import { registerAs } from '@nestjs/config';

export default registerAs('app', () => ({
  port: parseInt(process.env.API_PORT ?? '4000', 10),
  corsOrigins: (process.env.API_CORS_ORIGINS ?? '').split(',').filter(Boolean),
  pdfBaseUrl: process.env.PDF_BASE_URL,
}));
