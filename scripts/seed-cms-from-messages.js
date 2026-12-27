/**
 * Seeds multilingual (EN / HI / MR) storefront copy from `maaza-printwala-web/src/messages/{en,hi,mr}.json`
 * into MongoDB CMSContent (`homepage_hero` and `homepage_trust`).
 *
 * Rules:
 * - Never overwrites existing non-empty admin values (images, links, titles, etc.) in DB.
 * - Replaces the old placeholder `DEFAULT_TRUST_ITEMS` ("Precision Colors", "Tracked Transit",
 *   "100% Compliant", "Expert Help") with the storefront's real EN/HI/MR `trustStrip` copy while
 *   preserving any uploaded `iconUrl` and `isActive` flag.
 *
 * Usage:
 *   cd maaza-printwala-api
 *   node scripts/seed-cms-from-messages.js         # dry run: prints planned payload
 *   node scripts/seed-cms-from-messages.js --apply # reads DB, merges safely, saves to MongoDB
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const { default: CMSContent } = await import('../src/models/CMSContent.js');

const APPLY = process.argv.includes('--apply');

const MESSAGES_DIR = path.resolve(__dirname, '../../maaza-printwala-web/src/messages');
const readMessages = (locale) =>
  JSON.parse(fs.readFileSync(path.join(MESSAGES_DIR, `${locale}.json`), 'utf8'));

const en = readMessages('en');
const hi = readMessages('hi');
const mr = readMessages('mr');

const pickNonEmpty = (existing, fallback) =>
  typeof existing === 'string' && existing.trim() ? existing : fallback || '';

const PLACEHOLDER_TRUST_TITLES = new Set([
  'Precision Colors',
  'Tracked Transit',
  '100% Compliant',
  'Expert Help',
]);

const SEED_HERO_SLIDES = [
  {
    slot: 'Large left',
    image: 'https://res.cloudinary.com/kz2pddnr/image/upload/v1795262687/maaza-printwala/images/hero_banner_main.jpg',
    ctaLink: '/products',
    title: en.hero?.heading1 || '',
    title_hi: hi.hero?.heading1 || '',
    title_mr: mr.hero?.heading1 || '',
    subtitle: en.hero?.subheading1 || '',
    subtitle_hi: hi.hero?.subheading1 || '',
    subtitle_mr: mr.hero?.subheading1 || '',
    ctaText: en.hero?.explore || '',
    ctaText_hi: hi.hero?.explore || '',
    ctaText_mr: mr.hero?.explore || '',
  },
  {
    slot: 'Top right',
    image: 'https://res.cloudinary.com/kz2pddnr/image/upload/v1795262681/maaza-printwala/images/corp_gifting_banner.jpg',
    ctaLink: '/products?search=corporate',
    title: en.hero?.corpGifting || '',
    title_hi: hi.hero?.corpGifting || '',
    title_mr: mr.hero?.corpGifting || '',
    subtitle: en.hero?.corpDiscount || '',
    subtitle_hi: hi.hero?.corpDiscount || '',
    subtitle_mr: mr.hero?.corpDiscount || '',
    ctaText: en.hero?.explore || '',
    ctaText_hi: hi.hero?.explore || '',
    ctaText_mr: mr.hero?.explore || '',
  },
  {
    slot: 'Bottom right',
    image: 'https://res.cloudinary.com/kz2pddnr/image/upload/v1795262734/maaza-printwala/images/visiting_cards_banner.jpg',
    ctaLink: '/visiting-cards',
    title: en.hero?.visitingCards || '',
    title_hi: hi.hero?.visitingCards || '',
    title_mr: mr.hero?.visitingCards || '',
    subtitle: en.hero?.cardsPrice || '',
    subtitle_hi: hi.hero?.cardsPrice || '',
    subtitle_mr: mr.hero?.cardsPrice || '',
    ctaText: en.hero?.explore || '',
    ctaText_hi: hi.hero?.explore || '',
    ctaText_mr: mr.hero?.explore || '',
  },
];

const SEED_TRUST_ITEMS = [
  {
    icon: 'ShieldCheck',
    title: en.trustStrip?.qualityTitle || '',
    title_hi: hi.trustStrip?.qualityTitle || '',
    title_mr: mr.trustStrip?.qualityTitle || '',
    description: en.trustStrip?.qualityDesc || '',
    description_hi: hi.trustStrip?.qualityDesc || '',
    description_mr: mr.trustStrip?.qualityDesc || '',
    isActive: true,
  },
  {
    icon: 'Zap',
    title: en.trustStrip?.fastTitle || '',
    title_hi: hi.trustStrip?.fastTitle || '',
    title_mr: mr.trustStrip?.fastTitle || '',
    description: en.trustStrip?.fastDesc || '',
    description_hi: hi.trustStrip?.fastDesc || '',
    description_mr: mr.trustStrip?.fastDesc || '',
    isActive: true,
  },
  {
    icon: 'Star',
    title: en.trustStrip?.satisfactionTitle || '',
    title_hi: hi.trustStrip?.satisfactionTitle || '',
    title_mr: mr.trustStrip?.satisfactionTitle || '',
    description: en.trustStrip?.satisfactionDesc || '',
    description_hi: hi.trustStrip?.satisfactionDesc || '',
    description_mr: mr.trustStrip?.satisfactionDesc || '',
    isActive: true,
  },
  {
    icon: 'CreditCard',
    title: en.trustStrip?.secureTitle || '',
    title_hi: hi.trustStrip?.secureTitle || '',
    title_mr: mr.trustStrip?.secureTitle || '',
    description: en.trustStrip?.secureDesc || '',
    description_hi: hi.trustStrip?.secureDesc || '',
    description_mr: mr.trustStrip?.secureDesc || '',
    isActive: true,
  },
];

function mergeHeroSlides(existingSlides = []) {
  return SEED_HERO_SLIDES.map(({ slot: _slot, ...seed }, idx) => {
    const prev = existingSlides[idx] || {};
    return {
      ...prev,
      image: pickNonEmpty(prev.image, seed.image),
      ctaLink: pickNonEmpty(prev.ctaLink, seed.ctaLink),
      title: pickNonEmpty(prev.title, seed.title),
      title_hi: pickNonEmpty(prev.title_hi, seed.title_hi),
      title_mr: pickNonEmpty(prev.title_mr, seed.title_mr),
      subtitle: pickNonEmpty(prev.subtitle, seed.subtitle),
      subtitle_hi: pickNonEmpty(prev.subtitle_hi, seed.subtitle_hi),
      subtitle_mr: pickNonEmpty(prev.subtitle_mr, seed.subtitle_mr),
      ctaText: pickNonEmpty(prev.ctaText, seed.ctaText),
      ctaText_hi: pickNonEmpty(prev.ctaText_hi, seed.ctaText_hi),
      ctaText_mr: pickNonEmpty(prev.ctaText_mr, seed.ctaText_mr),
    };
  });
}

function mergeTrustItems(existingItems = []) {
  if (!Array.isArray(existingItems) || existingItems.length === 0) {
    return SEED_TRUST_ITEMS.map((item) => ({ ...item }));
  }

  return existingItems.map((prev, idx) => {
    const seed = SEED_TRUST_ITEMS[idx];
    if (!seed) return prev;

    const isPlaceholder = !prev?.title?.trim() || PLACEHOLDER_TRUST_TITLES.has(prev.title.trim());

    if (isPlaceholder) {
      return {
        ...prev,
        icon: seed.icon,
        title: seed.title,
        title_hi: pickNonEmpty(prev.title_hi, seed.title_hi),
        title_mr: pickNonEmpty(prev.title_mr, seed.title_mr),
        description: seed.description,
        description_hi: pickNonEmpty(prev.description_hi, seed.description_hi),
        description_mr: pickNonEmpty(prev.description_mr, seed.description_mr),
        isActive: prev?.isActive !== false,
      };
    }

    // Custom admin trust item: keep existing EN text & icon, only fill missing localized fields
    return {
      ...prev,
      icon: pickNonEmpty(prev.icon, seed.icon),
      title_hi: pickNonEmpty(prev.title_hi, seed.title_hi),
      title_mr: pickNonEmpty(prev.title_mr, seed.title_mr),
      description: pickNonEmpty(prev.description, seed.description),
      description_hi: pickNonEmpty(prev.description_hi, seed.description_hi),
      description_mr: pickNonEmpty(prev.description_mr, seed.description_mr),
      isActive: prev?.isActive !== false,
    };
  });
}

function printSummary(slides, trustItems) {
  console.log('\n=== homepage_hero (slides[0..2]) ===');
  slides.forEach((s, i) => {
    console.log(`Slide ${i + 1} (${SEED_HERO_SLIDES[i]?.slot || `Slot ${i + 1}`}):`);
    console.log(`  image:       ${s.image}`);
    console.log(`  ctaLink:     ${s.ctaLink}`);
    console.log(`  title:       ${s.title} | hi: ${s.title_hi} | mr: ${s.title_mr}`);
    console.log(`  subtitle:    ${s.subtitle} | hi: ${s.subtitle_hi} | mr: ${s.subtitle_mr}`);
    console.log(`  ctaText:     ${s.ctaText} | hi: ${s.ctaText_hi} | mr: ${s.ctaText_mr}`);
  });

  console.log('\n=== homepage_trust (items) ===');
  trustItems.forEach((t, i) => {
    console.log(`Pillar ${i + 1} [${t.icon}]:`);
    console.log(`  title:       ${t.title} | hi: ${t.title_hi} | mr: ${t.title_mr}`);
    console.log(`  description: ${t.description} | hi: ${t.description_hi} | mr: ${t.description_mr}`);
  });
}

async function run() {
  if (!APPLY) {
    printSummary(mergeHeroSlides([]), mergeTrustItems([]));
    console.log('\nDry run complete (no DB connection made). Run with --apply to merge & save to MongoDB.');
    process.exit(0);
  }

  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is not set in maaza-printwala-api/.env');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Connected to DB: ${mongoose.connection.name}`);

  const [existingHero, existingTrust] = await Promise.all([
    CMSContent.findOne({ key: 'homepage_hero' }).lean(),
    CMSContent.findOne({ key: 'homepage_trust' }).lean(),
  ]);

  const mergedSlides = mergeHeroSlides(existingHero?.content?.slides || []);
  const mergedTrust = mergeTrustItems(existingTrust?.content?.items || []);

  await Promise.all([
    CMSContent.findOneAndUpdate(
      { key: 'homepage_hero' },
      {
        $set: {
          key: 'homepage_hero',
          section: 'HERO',
          title: existingHero?.title || 'Hero Slider',
          content: { ...(existingHero?.content || {}), slides: mergedSlides },
          isActive: existingHero?.isActive ?? true,
          sortOrder: existingHero?.sortOrder ?? 1,
          isDemoData: false,
        },
      },
      { upsert: true, new: true, runValidators: true }
    ),
    CMSContent.findOneAndUpdate(
      { key: 'homepage_trust' },
      {
        $set: {
          key: 'homepage_trust',
          section: 'HERO',
          title: existingTrust?.title || 'Homepage Trust Strip',
          content: { ...(existingTrust?.content || {}), items: mergedTrust },
          isActive: existingTrust?.isActive ?? true,
          sortOrder: existingTrust?.sortOrder ?? 5,
          isDemoData: false,
        },
      },
      { upsert: true, new: true, runValidators: true }
    ),
  ]);

  printSummary(mergedSlides, mergedTrust);
  console.log('\nSaved homepage_hero and homepage_trust to MongoDB cleanly.');
  await mongoose.disconnect();
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
