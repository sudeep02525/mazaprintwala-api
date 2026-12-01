/**
 * Visiting Cards clean-up script (idempotent, dry-run by default):
 *   1. Renames the 17 primary visiting-card products to match the mega-menu names
 *      exactly (slug, basePrice, images, and relations remain untouched).
 *   2. Hides the 19 duplicate/extra products (isActive: false) without deleting
 *      so existing orders and templates stay intact.
 *   3. Removes the empty menu entries (`card-holder`, `bulk-orders`) from the
 *      `visiting-cards` category's `subcategoryGroups` (and drops empty groups).
 *
 * Usage:
 *   node scripts/cleanup-visiting-cards.js           # dry run (no writes)
 *   node scripts/cleanup-visiting-cards.js --apply   # apply changes to DB
 */
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const { default: Category } = await import('../src/models/Category.js');
const { default: Product } = await import('../src/models/Product.js');

const APPLY = process.argv.includes('--apply');

const RENAMES = [
  { slug: 'standard-card', from: 'Standard Card', to: 'Standard Cards' },
  { slug: 'premium-card', from: 'Premium Card', to: 'Premium Cards' },
  { slug: 'matte-card', from: 'Matte Card', to: 'Matte Cards' },
  { slug: 'glossy-card', from: 'Glossy Card', to: 'Glossy Cards' },
  { slug: 'velvet-card', from: 'Velvet Card', to: 'Velvet Cards' },
  { slug: 'kraft-visiting-card', from: 'Kraft Visiting Card', to: 'Kraft Cards' },
  { slug: 'pearl-visiting-cards', from: 'Pearl Visiting Cards', to: 'Pearl Cards' },
  { slug: 'spot-uv-card', from: 'Spot Uv Card', to: 'Spot UV Cards' },
  { slug: 'raised-foil-visiting-cards', from: 'Raised Foil Visiting Cards', to: 'Raised Foil Cards' },
  { slug: 'rounded-visiting-card', from: 'Rounded Visiting Card', to: 'Rounded Corner Cards' },
  { slug: 'square-visiting-card', from: 'Square Visiting Card', to: 'Square Cards' },
  { slug: 'circle-visiting-cards', from: 'Circle Visiting Cards', to: 'Circle Cards' },
  { slug: 'oval-visiting-cards', from: 'Oval Visiting Cards', to: 'Oval Cards' },
  { slug: 'custom-shape-visiting-cards', from: 'Custom Shape Visiting Cards', to: 'Custom Shape Cards' },
  { slug: 'transparent-visiting-card', from: 'Transparent Visiting Card', to: 'Transparent Cards' },
  { slug: 'magnetic-visiting-card', from: 'Magnetic Visiting Card', to: 'Magnetic Cards' },
  { slug: 'qr-code-visiting-cards', from: 'QR Code Visiting Cards', to: 'QR Visiting Cards' },
];

const HIDE_SLUGS = [
  'bulk-visiting-cards',
  'classic-visiting-cards',
  'diamond-visiting-card',
  'premium-plus-visiting-cards',
  'qrcode-card',
  'rounded-card',
  'diamond-visiting-cards',
  'glossy-visiting-cards',
  'kraft-visiting-cards',
  'leaf-visiting-cards',
  'magnetic-visiting-cards',
  'matte-visiting-cards',
  'non-tearable-visiting-cards',
  'rounded-corner-visiting-cards',
  'spot-uv-visiting-cards',
  'square-visiting-cards',
  'standard-visiting-cards',
  'transparent-visiting-cards',
  'velvet-touch-visiting-cards',
];

const REMOVE_SUB_SLUGS = new Set(['card-holder', 'bulk-orders']);

async function run() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is not set in maaza-printwala-api/.env');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Database: ${mongoose.connection.name} (mode: ${APPLY ? 'APPLY' : 'DRY RUN'})\n`);

  const category = await Category.findOne({ slug: 'visiting-cards' });
  if (!category) {
    console.error('Category visiting-cards not found.');
    process.exit(1);
  }

  // Step 1: Rename 17 kept products
  console.log('Step 1 — Renames:');
  let renameCount = 0;
  for (const r of RENAMES) {
    const prod = await Product.findOne({ slug: r.slug, category: category._id });
    if (!prod) {
      console.log(`  [MISSING] ${r.slug}`);
      continue;
    }
    if (prod.name === r.to && prod.isActive) {
      console.log(`  [OK]      ${prod.slug.padEnd(30)} already "${r.to}"`);
      continue;
    }
    console.log(`  [RENAME]  ${prod.name} -> ${r.to} (slug=${prod.slug}, ₹${prod.basePrice})`);
    renameCount++;
    if (APPLY) {
      await Product.updateOne({ _id: prod._id }, { $set: { name: r.to, isActive: true } });
    }
  }

  // Step 2: Hide 19 duplicate/extra products
  console.log('\nStep 2 — Hide duplicates (isActive: false):');
  let hideCount = 0;
  for (const slug of HIDE_SLUGS) {
    const prod = await Product.findOne({ slug, category: category._id });
    if (!prod) {
      console.log(`  [MISSING] ${slug}`);
      continue;
    }
    if (!prod.isActive) {
      console.log(`  [OK]      ${prod.name.padEnd(32)} already hidden`);
      continue;
    }
    console.log(`  [HIDE]    ${prod.name.padEnd(32)} (slug=${prod.slug}, ₹${prod.basePrice})`);
    hideCount++;
    if (APPLY) {
      await Product.updateOne({ _id: prod._id }, { $set: { isActive: false } });
    }
  }

  // Step 3: Remove empty menu entries from category.subcategoryGroups
  console.log('\nStep 3 — Menu subcategoryGroups cleanup:');
  const removedItems = [];
  const nextGroups = (category.subcategoryGroups || [])
    .map((g) => {
      const kept = (g.items || []).filter((item) => {
        if (REMOVE_SUB_SLUGS.has(item.slug)) {
          removedItems.push(`${item.name} (${item.slug})`);
          return false;
        }
        return true;
      });
      return { ...g.toObject(), items: kept };
    })
    .filter((g) => g.items.length > 0);

  if (removedItems.length === 0) {
    console.log('  [OK]      card-holder and bulk-orders already removed');
  } else {
    console.log(`  [REMOVE]  ${removedItems.join(', ')}`);
    console.log(`  [GROUPS]  ${(category.subcategoryGroups || []).length} -> ${nextGroups.length} non-empty group(s)`);
    if (APPLY) {
      category.subcategoryGroups = nextGroups;
      await category.save();
    }
  }

  console.log(`\nSummary: ${renameCount} rename(s), ${hideCount} hide(s), ${removedItems.length} menu item removal(s).`);

  if (APPLY) {
    const activeCount = await Product.countDocuments({ category: category._id, isActive: true });
    const hiddenCount = await Product.countDocuments({ category: category._id, isActive: false });
    console.log(`Post-apply DB state (visiting-cards): ${activeCount} active, ${hiddenCount} hidden.`);
  } else {
    console.log('Dry run complete — run with --apply to commit changes.');
  }

  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
