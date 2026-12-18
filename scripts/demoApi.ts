import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import * as schema from '../shared/schema.js';
import { seedDemo } from './demoData.js';

// Only the local demo launcher supplies this environment and IPC channel.
if (!process.send || process.env.SUPABASE_POOLER_URL ||
  !/^postgresql:\/\/planner:[a-f0-9]{64}@127\.0\.0\.1:\d+\/postgres$/.test(process.env.DATABASE_URL ?? '')) {
  throw new Error('Start with npm run demo');
}
process.on('disconnect', () => process.exit(0));

const { db, pool } = await import('../server/db.js');
const { initDatabase } = await import('../server/init-db.js');
const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
await pool.query(statements.join('\n'));
await initDatabase();
const { accounts, password } = await seedDemo(db);
const { app } = await import('../server/app.js');
app.listen(Number(process.env.PORT), '127.0.0.1', () => {
  const logins = accounts.map(person => `${person.name}    ${person.email}`).join('\n');
  process.send!(`${logins}\nPassword for all four demo accounts    ${password}`);
});
