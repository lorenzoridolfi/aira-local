import { Pool } from 'pg';
import { env } from '../../config/env';
import { pgPoolOptions } from '../prisma/pg-pool-options';
import { PG_POOL } from './pgvector.repository';

export const pgPoolProvider = {
  provide: PG_POOL,
  useFactory: () => new Pool(pgPoolOptions(env.DATABASE_URL)),
};
