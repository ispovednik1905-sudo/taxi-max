import fs from 'node:fs/promises'
import path from 'node:path'
import pg from 'pg'
import { config } from './config.js'

const { Pool } = pg
const pool = new Pool({ connectionString: config.databaseUrl })

const migration = await fs.readFile(
  path.resolve(process.cwd(), 'migrations/001_orders.sql'),
  'utf8',
)
await pool.query(migration)
await pool.end()
console.log('Database migration completed')
