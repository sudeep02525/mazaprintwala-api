/**
 * Replaces the old three delivery rules with the distance-based set.
 *
 * Old set (seeded earlier):  Standard + Express metro + Same-Day Mumbai
 * New set:                   Standard + four Express tiers by distance from Kurla
 *
 * Only rules whose name matches the old defaults are removed. Any rule you
 * created yourself in Admin -> Delivery Rules is left alone.
 *
 * Usage:
 *   MONGO_URI="<uri>" node scripts/apply-delivery-rules.js
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const { default: DeliveryRule } = await import('../src/models/DeliveryRule.js');
const { DEFAULT_DELIVERY_RULES } = await import('../src/services/deliveryDefaults.service.js');

const OLD_DEFAULT_NAMES = [
  'Standard Pan-India Delivery (5-7 Business Days)',
  'Express Metro Delivery (2-3 Business Days)',
  'Same-Day Priority Print Express (Mumbai Zone)',
];

async function run() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is not set.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Connected: ${mongoose.connection.name}`);

  const removed = await DeliveryRule.deleteMany({ name: { $in: OLD_DEFAULT_NAMES } });
  console.log(`Removed ${removed.deletedCount} old rule(s)`);

  for (const rule of DEFAULT_DELIVERY_RULES) {
    await DeliveryRule.findOneAndUpdate(
      { name: rule.name },
      { $set: rule },
      { upsert: true, new: true, runValidators: true }
    );
    console.log(
      `  ${rule.deliveryMethod.padEnd(9)} ${rule.pinCodePrefixes.join(', ').padEnd(20)} ${rule.estimatedDaysMin}-${rule.estimatedDaysMax} days  ₹${rule.charge}`
    );
  }

  const total = await DeliveryRule.countDocuments({ isActive: true });
  console.log(`Active rules now: ${total}`);
  console.log('Done. Restart the API, then check: /api/checkout/delivery-methods?pinCode=400070');

  await mongoose.disconnect();
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
