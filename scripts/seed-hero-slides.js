/**
 * Creates / initializes the three fixed homepage hero slides in CMSContent (`homepage_hero`).
 *
 * Writes only the image URL and CTA link for each slot. Title, subtitle, and CTA text
 * are intentionally left empty so the storefront continues using its multilingual (EN/HI/MR)
 * copy unless overridden in Admin -> CMS -> Hero Slider.
 *
 * Usage:
 *   cd maaza-printwala-api
 *   node scripts/seed-hero-slides.js         # dry run: shows the three slides, writes nothing
 *   node scripts/seed-hero-slides.js --apply # saves the three slides to MongoDB
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const { default: CMSContent } = await import('../src/models/CMSContent.js');

const APPLY = process.argv.includes('--apply');
const FORCE = process.argv.includes('--force');

const HERO_SLIDES = [
  {
    slot: 'Large left',
    slide: {
      image: 'https://res.cloudinary.com/kz2pddnr/image/upload/v1795262687/maaza-printwala/images/hero_banner_main.jpg',
      title: '',
      subtitle: '',
      ctaText: '',
      ctaLink: '/products',
    },
  },
  {
    slot: 'Top right',
    slide: {
      image: 'https://res.cloudinary.com/kz2pddnr/image/upload/v1795262681/maaza-printwala/images/corp_gifting_banner.jpg',
      title: '',
      subtitle: '',
      ctaText: '',
      ctaLink: '/products?search=corporate',
    },
  },
  {
    slot: 'Bottom right',
    slide: {
      image: 'https://res.cloudinary.com/kz2pddnr/image/upload/v1795262734/maaza-printwala/images/visiting_cards_banner.jpg',
      title: '',
      subtitle: '',
      ctaText: '',
      ctaLink: '/visiting-cards',
    },
  },
];

function printSlides(label, items) {
  console.log(label);
  items.forEach((entry, idx) => {
    const slotLabel = HERO_SLIDES[idx]?.slot || `Slot ${idx + 1}`;
    const s = entry.slide || entry;
    console.log(`  Slide ${idx + 1} (${slotLabel}):`);
    console.log(`    image:    ${s.image || '(empty)'}`);
    console.log(`    ctaLink:  ${s.ctaLink || '(empty)'}`);
    console.log(`    title:    ${s.title ? JSON.stringify(s.title) : '(empty -> uses EN/HI/MR copy)'}`);
    console.log(`    subtitle: ${s.subtitle ? JSON.stringify(s.subtitle) : '(empty -> uses EN/HI/MR copy)'}`);
    console.log(`    ctaText:  ${s.ctaText ? JSON.stringify(s.ctaText) : '(empty -> uses EN/HI/MR copy)'}`);
  });
}

async function run() {
  printSlides('Hero slides payload (key: "homepage_hero"):', HERO_SLIDES);

  if (!APPLY) {
    console.log('\nDry run complete (nothing written). Run with --apply to save.');
    process.exit(0);
  }

  if (!process.env.MONGO_URI) {
    console.error('\nMONGO_URI is not set in maaza-printwala-api/.env');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log(`\nConnected to DB: ${mongoose.connection.name}`);

  const existing = await CMSContent.findOne({ key: 'homepage_hero' }).lean();
  const existingSlides = Array.isArray(existing?.content?.slides) ? existing.content.slides : [];

  const slidesPayload = HERO_SLIDES.map((item, idx) => {
    const prev = existingSlides[idx];
    const hasCustomData =
      prev &&
      (prev.image?.trim() || prev.title?.trim() || prev.subtitle?.trim() || prev.ctaText?.trim() || prev.ctaLink?.trim());
    if (!FORCE && hasCustomData) {
      return {
        image: prev.image || '',
        title: prev.title || '',
        subtitle: prev.subtitle || '',
        ctaText: prev.ctaText || '',
        ctaLink: prev.ctaLink || '',
      };
    }
    return { ...item.slide };
  });

  await CMSContent.findOneAndUpdate(
    { key: 'homepage_hero' },
    {
      $set: {
        key: 'homepage_hero',
        section: 'HERO',
        title: 'Hero Slider',
        content: { slides: slidesPayload },
        isActive: true,
        sortOrder: 1,
        isDemoData: false,
      },
    },
    { upsert: true, new: true, runValidators: true }
  );

  printSlides('\nSaved homepage_hero slides:', slidesPayload);
  await mongoose.disconnect();
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
