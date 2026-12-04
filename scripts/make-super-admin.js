/**
 * Promotes an existing user account to SUPER_ADMIN.
 *
 * Safe by default (dry run): reports current account details and changes nothing
 * unless --apply is passed.
 *
 * Usage:
 *   cd maaza-printwala-api
 *   node scripts/make-super-admin.js <email>         # report only
 *   node scripts/make-super-admin.js <email> --apply # promote to SUPER_ADMIN
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const { default: User } = await import('../src/models/User.js');
const { ROLES } = await import('../src/constants/roles.constants.js');

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const emailArg = args.find((arg) => !arg.startsWith('-'));

async function run() {
  if (!emailArg) {
    console.error('Usage: node scripts/make-super-admin.js <email> [--apply]');
    process.exit(1);
  }

  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is not set in maaza-printwala-api/.env');
    process.exit(1);
  }

  const email = emailArg.trim().toLowerCase();
  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Connected to DB: ${mongoose.connection.name}`);

  const user = await User.findOne({ email }).select('name email role createdAt');
  if (!user) {
    console.error(`No account found for email: ${email}`);
    await mongoose.disconnect();
    process.exit(1);
  }

  console.log(`Account: ${user.name} <${user.email}>`);
  console.log(`Current role: ${user.role}`);

  if (user.role === ROLES.SUPER_ADMIN) {
    console.log('Already SUPER_ADMIN. No changes needed.');
    await mongoose.disconnect();
    process.exit(0);
  }

  if (!APPLY) {
    console.log(`Dry run: would update role from ${user.role} to ${ROLES.SUPER_ADMIN}.`);
    console.log('Re-run with --apply to save.');
    await mongoose.disconnect();
    process.exit(0);
  }

  user.role = ROLES.SUPER_ADMIN;
  await user.save();
  console.log(`Promoted ${user.email} to ${ROLES.SUPER_ADMIN}.`);
  console.log('Log out of Admin and log back in to apply the new permissions.');

  await mongoose.disconnect();
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
