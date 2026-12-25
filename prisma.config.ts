import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed-genovaai.ts' },
  // Not env(): `prisma generate` also runs where no database is configured.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
