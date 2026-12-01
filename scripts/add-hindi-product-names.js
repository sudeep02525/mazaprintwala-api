/**
 * Populates `name_hi` (Hindi) and `name_mr` (Marathi) on Product documents
 * using a word-by-word transliteration table so bilingual header & catalog
 * search can match Hindi/Marathi queries as well as English.
 *
 *   node scripts/add-hindi-product-names.js            # dry run (prints proposed names)
 *   node scripts/add-hindi-product-names.js --apply    # saves missing name_hi / name_mr
 *   node scripts/add-hindi-product-names.js --apply --overwrite
 *                                                      # overwrites existing values too
 */
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const { default: Product } = await import('../src/models/Product.js');

const APPLY = process.argv.includes('--apply');
const OVERWRITE = process.argv.includes('--overwrite');

// Word table: [hindi, marathi]
const WORDS = {
  visiting: ['विजिटिंग', 'व्हिजिटिंग'],
  card: ['कार्ड', 'कार्ड'],
  cards: ['कार्ड्स', 'कार्ड्स'],
  standard: ['स्टैंडर्ड', 'स्टँडर्ड'],
  premium: ['प्रीमियम', 'प्रीमियम'],
  plus: ['प्लस', 'प्लस'],
  matte: ['मैट', 'मॅट'],
  glossy: ['ग्लॉसी', 'ग्लॉसी'],
  velvet: ['वेल्वेट', 'वेल्वेट'],
  touch: ['टच', 'टच'],
  kraft: ['क्राफ्ट', 'क्राफ्ट'],
  pearl: ['पर्ल', 'पर्ल'],
  spot: ['स्पॉट', 'स्पॉट'],
  uv: ['यूवी', 'यूव्ही'],
  raised: ['रेज़्ड', 'रेझ्ड'],
  foil: ['फॉइल', 'फॉइल'],
  rounded: ['राउंडेड', 'राउंडेड'],
  corner: ['कॉर्नर', 'कॉर्नर'],
  square: ['स्क्वायर', 'स्क्वेअर'],
  circle: ['सर्कल', 'सर्कल'],
  oval: ['ओवल', 'ओव्हल'],
  custom: ['कस्टम', 'कस्टम'],
  shape: ['शेप', 'शेप'],
  transparent: ['ट्रांसपेरेंट', 'ट्रान्सपरंट'],
  magnetic: ['मैग्नेटिक', 'मॅग्नेटिक'],
  qr: ['क्यूआर', 'क्यूआर'],
  qrcode: ['क्यूआर कोड', 'क्यूआर कोड'],
  code: ['कोड', 'कोड'],
  bulk: ['बल्क', 'बल्क'],
  classic: ['क्लासिक', 'क्लासिक'],
  diamond: ['डायमंड', 'डायमंड'],
  leaf: ['लीफ', 'लीफ'],
  'non-tearable': ['नॉन-टियरेबल', 'नॉन-टियरेबल'],
  aluminum: ['एल्युमिनियम', 'अॅल्युमिनियम'],
  'roll-up': ['रोल-अप', 'रोल-अप'],
  exhibition: ['एग्जिबिशन', 'एक्झिबिशन'],
  standee: ['स्टैंडी', 'स्टँडी'],
  corporate: ['कॉर्पोरेट', 'कॉर्पोरेट'],
  welcome: ['वेलकम', 'वेलकम'],
  kit: ['किट', 'किट'],
  'die-cut': ['डाई-कट', 'डाय-कट'],
  sheet: ['शीट', 'शीट'],
  stickers: ['स्टिकर्स', 'स्टिकर्स'],
  sticker: ['स्टिकर', 'स्टिकर'],
  outdoor: ['आउटडोर', 'आउटडोअर'],
  flex: ['फ्लेक्स', 'फ्लेक्स'],
  banners: ['बैनर्स', 'बॅनर्स'],
  banner: ['बैनर', 'बॅनर'],
  printed: ['प्रिंटेड', 'प्रिंटेड'],
  cotton: ['कॉटन', 'कॉटन'],
  't-shirt': ['टी-शर्ट', 'टी-शर्ट'],
  't-shirts': ['टी-शर्ट्स', 'टी-शर्ट्स'],
  'eco-friendly': ['इको-फ्रेंडली', 'इको-फ्रेंडली'],
  corrugated: ['कोरूगेटेड', 'कोरुगेटेड'],
  boxes: ['बॉक्स', 'बॉक्स'],
  box: ['बॉक्स', 'बॉक्स'],
  embroidered: ['एम्ब्रॉयडर्ड', 'एम्ब्रॉयडर्ड'],
  polo: ['पोलो', 'पोलो'],
  shirt: ['शर्ट', 'शर्ट'],
  executive: ['एग्जीक्यूटिव', 'एक्झिक्युटिव्ह'],
  letterhead: ['लेटरहेड', 'लेटरहेड'],
  letterheads: ['लेटरहेड्स', 'लेटरहेड्स'],
  pvc: ['पीवीसी', 'पीव्हीसी'],
  employee: ['एम्प्लॉयी', 'एम्प्लॉयी'],
  id: ['आईडी', 'आयडी'],
  personalized: ['पर्सनलाइज्ड', 'पर्सनलाइज्ड'],
  ceramic: ['सिरेमिक', 'सिरॅमिक'],
  coffee: ['कॉफी', 'कॉफी'],
  mug: ['मग', 'मग'],
  mugs: ['मग्स', 'मग्स'],
  promotional: ['प्रमोशनल', 'प्रमोशनल'],
  marketing: ['मार्केटिंग', 'मार्केटिंग'],
  flyers: ['फ्लायर्स', 'फ्लायर्स'],
  flyer: ['फ्लायर', 'फ्लायर'],
  brochure: ['ब्रोशर', 'ब्रोशर'],
  brochures: ['ब्रोशर्स', 'ब्रोशर्स'],
  poster: ['पोस्टर', 'पोस्टर'],
  posters: ['पोस्टर्स', 'पोस्टर्स'],
};

const translateName = (englishName, langIndex) => {
  return String(englishName || '')
    .trim()
    .split(/\s+/)
    .map((token) => {
      const key = token.toLowerCase();
      if (WORDS[key]) return WORDS[key][langIndex];
      return token;
    })
    .join(' ');
};

async function run() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is not set in maaza-printwala-api/.env');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Database: ${mongoose.connection.name} (mode: ${APPLY ? 'APPLY' : 'DRY RUN'}${OVERWRITE ? ', OVERWRITE' : ''})\n`);

  const products = await Product.find({}).sort({ name: 1 });
  let updated = 0;

  for (const p of products) {
    const nextHi = translateName(p.name, 0);
    const nextMr = translateName(p.name, 1);

    const patch = {};
    if (OVERWRITE || !p.name_hi) patch.name_hi = nextHi;
    if (OVERWRITE || !p.name_mr) patch.name_mr = nextMr;

    if (Object.keys(patch).length === 0) {
      console.log(`  [SKIP]   ${p.name} (already populated)`);
      continue;
    }

    updated++;
    console.log(`  [SET]    ${p.name}`);
    console.log(`           hi: ${patch.name_hi ?? p.name_hi}`);
    console.log(`           mr: ${patch.name_mr ?? p.name_mr}`);

    if (APPLY) {
      await Product.updateOne({ _id: p._id }, { $set: patch });
    }
  }

  console.log(`\nTotal products checked: ${products.length}, updated: ${updated}`);
  if (!APPLY) {
    console.log('Dry run complete — run with --apply to write to the database.');
  }

  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
