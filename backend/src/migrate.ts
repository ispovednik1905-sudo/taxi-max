import fs from 'node:fs/promises'
import path from 'node:path'
import pg from 'pg'
import { config } from './config.js'

const { Pool } = pg
const pool = new Pool({ connectionString: config.databaseUrl })

const migrationsDir = path.resolve(process.cwd(), 'migrations')

await pool.query(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
`)

const files = (await fs.readdir(migrationsDir))
  .filter((name) => name.endsWith('.sql'))
  .sort()

for (const file of files) {
  const applied = await pool.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file])
  if (applied.rowCount) {
    console.log(`Skipping ${file} (already applied)`)
    continue
  }

  const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8')
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(sql)
    await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file])
    await client.query('COMMIT')
    console.log(`Applied ${file}`)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

await pool.end()
console.log('Database migration completed')