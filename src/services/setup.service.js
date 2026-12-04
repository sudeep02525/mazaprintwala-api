import CMSContent from '../models/CMSContent.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import DeliveryRule from '../models/DeliveryRule.js';
import { ROLES } from '../constants/roles.constants.js';
import { ensureDeliveryRules } from './deliveryDefaults.service.js';

export const DEFAULT_HERO_SLIDES = [
  {
    image: 'https://res.cloudinary.com/kz2pddnr/image/upload/v1795262687/maaza-printwala/images/hero_banner_main.jpg',
    title: '',
    subtitle: '',
    ctaText: '',
    ctaLink: '/products',
  },
  {
    image: 'https://res.cloudinary.com/kz2pddnr/image/upload/v1795262681/maaza-printwala/images/corp_gifting_banner.jpg',
    title: '',
    subtitle: '',
    ctaText: '',
    ctaLink: '/products?search=corporate',
  },
  {
    image: 'https://res.cloudinary.com/kz2pddnr/image/upload/v1795262734/maaza-printwala/images/visiting_cards_banner.jpg',
    title: '',
    subtitle: '',
    ctaText: '',
    ctaLink: '/visiting-cards',
  },
];

// Word transliteration table: [Hindi, Marathi]
const HINDI_MARATHI_WORDS = {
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

const translateProductName = (englishName, langIndex) =>
  String(englishName || '')
    .trim()
    .split(/\s+/)
    .map((token) => HINDI_MARATHI_WORDS[token.toLowerCase()]?.[langIndex] || token)
    .join(' ');

export async function getSetupStatus() {
  const [heroDoc, totalProducts, missingLocalized, superAdmins, activeDeliveryRules] = await Promise.all([
    CMSContent.findOne({ key: 'homepage_hero' }).lean(),
    Product.countDocuments({}),
    Product.countDocuments({
      $or: [
        { name_hi: { $exists: false } },
        { name_hi: '' },
        { name_mr: { $exists: false } },
        { name_mr: '' },
      ],
    }),
    User.find({ role: ROLES.SUPER_ADMIN }).select('name email').lean(),
    DeliveryRule.countDocuments({ isActive: true }),
  ]);

  const slides = Array.isArray(heroDoc?.content?.slides) ? heroDoc.content.slides : [];
  const populatedSlides = [0, 1, 2].filter((idx) => Boolean(slides[idx]?.image?.trim())).length;

  return {
    heroSlides: {
      populatedCount: populatedSlides,
      totalSlots: 3,
      ready: populatedSlides === 3,
    },
    hindiNames: {
      totalProducts,
      missingCount: missingLocalized,
      ready: totalProducts > 0 && missingLocalized === 0,
    },
    superAdmins: {
      count: superAdmins.length,
      accounts: superAdmins,
      ready: superAdmins.length > 0,
    },
    deliveryRules: {
      activeCount: activeDeliveryRules,
      ready: activeDeliveryRules > 0,
    },
  };
}

export async function seedHeroSlidesSetup({ overwrite = false } = {}) {
  const existing = await CMSContent.findOne({ key: 'homepage_hero' }).lean();
  const existingSlides = Array.isArray(existing?.content?.slides) ? existing.content.slides : [];

  let filledCount = 0;
  const slidesPayload = DEFAULT_HERO_SLIDES.map((fallbackSlide, idx) => {
    const prev = existingSlides[idx];
    const hasCustomData =
      prev &&
      (prev.image?.trim() || prev.title?.trim() || prev.subtitle?.trim() || prev.ctaText?.trim() || prev.ctaLink?.trim());
    if (!overwrite && hasCustomData) {
      return {
        image: prev.image || '',
        title: prev.title || '',
        subtitle: prev.subtitle || '',
        ctaText: prev.ctaText || '',
        ctaLink: prev.ctaLink || '',
      };
    }
    filledCount += 1;
    return { ...fallbackSlide };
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

  return { filledCount, totalSlots: slidesPayload.length };
}

export async function fillHindiProductNamesSetup({ overwrite = false } = {}) {
  const products = await Product.find({}).sort({ name: 1 });
  let updatedCount = 0;

  for (const product of products) {
    const patch = {};
    if (overwrite || !product.name_hi) patch.name_hi = translateProductName(product.name, 0);
    if (overwrite || !product.name_mr) patch.name_mr = translateProductName(product.name, 1);

    if (Object.keys(patch).length > 0) {
      await Product.updateOne({ _id: product._id }, { $set: patch });
      updatedCount += 1;
    }
  }

  return { totalProducts: products.length, updatedCount };
}

export async function promoteSuperAdminSetup(rawEmail) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email) {
    const err = new Error('Please enter an email address.');
    err.statusCode = 400;
    throw err;
  }

  const user = await User.findOne({ email }).select('name email role createdAt');
  if (!user) {
    const err = new Error(`No account found with email ${email}. Ask them to sign up on the website first.`);
    err.statusCode = 404;
    throw err;
  }

  const alreadySuperAdmin = user.role === ROLES.SUPER_ADMIN;
  if (!alreadySuperAdmin) {
    user.role = ROLES.SUPER_ADMIN;
    await user.save();
  }

  return {
    alreadySuperAdmin,
    user: {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
    },
  };
}

export async function ensureDeliveryRulesSetup() {
  await ensureDeliveryRules();
  const activeCount = await DeliveryRule.countDocuments({ isActive: true });
  return { activeCount };
}
