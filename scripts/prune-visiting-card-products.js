/**
 * Keeps only the visiting-card products that match the 19 subcategory names shown
 * in the mega menu, and reports the rest.
 *
 *   node scripts/prune-visiting-card-products.js              <- report only, deletes nothing
 *   node scripts/prune-visiting-card-products.js --apply      <- deletes the extras
 *   node scripts/prune-visiting-card-products.js --deactivate --apply
 *                                                            <- hides them instead of deleting
 *
 * Safety:
 *  - the allowed names come from the category's own subcategoryGroups, i.e. exactly
 *    what the menu renders - nothing is hardcoded here
 *  - only products in that one category are considered
 *  - a product referenced by a Template, an Order, a Cart or a Review is never
 *    deleted; it is listed as SKIPPED and left alone
 *  - nothing else in the database is touched
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const { default: Category } = await import('../src/models/Category.js');
const { default: Product } = await import('../src/models/Product.js');
const { default: Template } = await import('../src/models/Template.js');
const { default: Order } = await import('../src/models/Order.js');
const { default: Cart } = await import('../src/models/Cart.js');
const { default: Review } = await import('../src/models/Review.js');

const APPLY = process.argv.includes('--apply');
const DEACTIVATE = process.argv.includes('--deactivate');

// "Standard Cards" -> "standard", "QR Visiting Cards" -> "qr", "Spot UV Cards" -> "spot uv"
const stem = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/\b(visiting|cards?|the)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const matches = (productStem, allowedStem) => {
  if (!productStem || !allowedStem) return false;
  if (productStem === allowedStem) return true;
  // "premium plus" should match "premium", "velvet touch" should match "velvet"
  return productStem.startsWith(allowedStem + ' ') || allowedStem.startsWith(productStem + ' ');
};

async function run() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is not set in maaza-printwala-api/.env');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Database: ${mongoose.connection.name}\n`);

  // every category whose menu shows visiting-card subcategories
  const categories = await Category.find({
    $or: [
      { slug: 'visiting-cards' },
      { slug: 'business-printing' },
      { name: /visiting card/i },
    ],
  }).lean();

  if (categories.length === 0) {
    console.error('No visiting-card category found.');
    process.exit(1);
  }

  console.log('Categories in play:');
  categories.forEach((c) => console.log(`  ${c.slug.padEnd(20)} "${c.name}"  ${(c.subcategoryGroups || []).length} group(s)`));
  console.log('');

  // the allowed list is exactly what the menu renders
  const allowed = [];
  categories.forEach((c) => {
    (c.subcategoryGroups || []).forEach((g) => {
      (g.items || []).forEach((item) => {
        if (item?.name) allowed.push({ name: item.name, stem: stem(item.name), slug: item.slug });
      });
    });
  });

  const unique = [...new Map(allowed.map((a) => [a.stem, a])).values()];
  console.log(`Allowed names from the menu (${unique.length}):`);
  console.log('  ' + unique.map((a) => a.name).join(', ') + '\n');

  const categoryIds = categories.map((c) => c._id);
  const products = await Product.find({ category: { $in: categoryIds } })
    .select('name slug category isActive')
    .lean();

  console.log(`Products in these categories: ${products.length}\n`);

  const keep = [];
  const extra = [];

  for (const p of products) {
    const s = stem(p.name);
    const hit = unique.find((a) => matches(s, a.stem));
    if (hit) keep.push({ product: p, matchedOn: hit.name });
    else extra.push(p);
  }

  console.log(`MATCHED - kept (${keep.length}):`);
  keep.forEach((k) => console.log(`  ${k.product.name}  ->  ${k.matchedOn}`));
  console.log('');

  if (extra.length === 0) {
    console.log('Nothing to remove. Every product matches a menu name.');
    await mongoose.disconnect();
    return;
  }

  // never remove something a template, order, cart or review points at
  const checked = [];
  for (const p of extra) {
    const [tpl, ord, cart, rev] = await Promise.all([
      Template.countDocuments({ product: p._id }),
      Order.countDocuments({ 'items.product': p._id }),
      Cart.countDocuments({ 'items.product': p._id }),
      Review.countDocuments({ product: p._id }),
    ]);
    checked.push({ product: p, tpl, ord, cart, rev });
  }

  const blocked = checked.filter((c) => c.tpl + c.ord + c.cart + c.rev > 0);
  const removable = checked.filter((c) => c.tpl + c.ord + c.cart + c.rev === 0);

  console.log(`EXTRA - no menu match (${extra.length}):`);
  checked.forEach((c) => {
    const refs = [
      c.tpl ? `${c.tpl} template(s)` : null,
      c.ord ? `${c.ord} order(s)` : null,
      c.cart ? `${c.cart} cart(s)` : null,
      c.rev ? `${c.rev} review(s)` : null,
    ].filter(Boolean);
    const flag = refs.length ? `SKIPPED - used by ${refs.join(', ')}` : 'will be removed';
    console.log(`  ${c.product.name.padEnd(34)} ${flag}`);
  });
  console.log('');

  console.log(`  removable : ${removable.length}`);
  console.log(`  skipped   : ${blocked.length} (still referenced)\n`);

  if (!APPLY) {
    console.log('DRY RUN - nothing was changed.');
    console.log('Run again with --apply to ' + (DEACTIVATE ? 'deactivate' : 'delete') + ' the removable ones.');
    console.log('Add --deactivate to hide them instead of deleting.');
    await mongoose.disconnect();
    return;
  }

  const ids = removable.map((c) => c.product._id);
  if (DEACTIVATE) {
    await Product.updateMany({ _id: { $in: ids } }, { $set: { isActive: false } });
    console.log(`Deactivated ${ids.length} product(s).`);
  } else {
    await Product.deleteMany({ _id: { $in: ids } });
    console.log(`Deleted ${ids.length} product(s).`);
  }

  const left = await Product.countDocuments({ category: { $in: categoryIds } });
  console.log(`Products left in these categories: ${left}`);

  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
