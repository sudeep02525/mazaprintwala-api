import DeliveryRule from '../models/DeliveryRule.js';

/**
 * Default delivery rules for the Maza Printwala store (Kurla, Mumbai).
 *
 * The shop ships all over India, so the storefront must never show
 * "delivery estimate not available" to every visitor just because nobody has
 * opened Admin -> Delivery Rules yet.
 *
 * `ensureDeliveryRules()` runs once at boot: if the collection is completely
 * empty it inserts these three rules and says so in the log. If even one rule
 * exists - including rules the owner created or edited - it does nothing, so
 * an admin who deliberately removes a rule is never overruled.
 */
export const DEFAULT_DELIVERY_RULES = [
  // Standard: one all-India service. Every valid PIN matches the wildcard.
  {
    name: 'Standard Delivery (All India)',
    pinCodePrefixes: ['*'],
    deliveryMethod: 'STANDARD',
    charge: 99,
    freeDeliveryThreshold: 1500,
    estimatedDaysMin: 5,
    estimatedDaysMax: 7,
    isActive: true,
    isDemoData: false,
  },
  // Express is ONE service whose speed depends on how far the customer is from
  // the Kurla hub. The most specific matching prefix wins (see the sort in
  // checkout.controller.js), so 400 beats 4 beats *.
  {
    name: 'Express - Same Day (Mumbai)',
    pinCodePrefixes: ['400'],
    deliveryMethod: 'EXPRESS',
    charge: 299,
    freeDeliveryThreshold: 5000,
    estimatedDaysMin: 0,
    estimatedDaysMax: 1,
    isActive: true,
    isDemoData: false,
  },
  {
    name: 'Express - 1-2 Days (Maharashtra & neighbours)',
    pinCodePrefixes: ['4', '39', '58'],
    deliveryMethod: 'EXPRESS',
    charge: 199,
    freeDeliveryThreshold: 3000,
    estimatedDaysMin: 1,
    estimatedDaysMax: 2,
    isActive: true,
    isDemoData: false,
  },
  {
    name: 'Express - 2-3 Days (Metro cities)',
    pinCodePrefixes: ['1', '2', '3', '5', '6'],
    deliveryMethod: 'EXPRESS',
    charge: 249,
    freeDeliveryThreshold: 4000,
    estimatedDaysMin: 2,
    estimatedDaysMax: 3,
    isActive: true,
    isDemoData: false,
  },
  {
    name: 'Express - 3-5 Days (Rest of India)',
    pinCodePrefixes: ['7', '8'],
    deliveryMethod: 'EXPRESS',
    charge: 249,
    freeDeliveryThreshold: 4000,
    estimatedDaysMin: 3,
    estimatedDaysMax: 5,
    isActive: true,
    isDemoData: false,
  },
];

export const ensureDeliveryRules = async () => {
  try {
    const existing = await DeliveryRule.countDocuments({});
    if (existing > 0) return { created: 0, existing };

    await DeliveryRule.insertMany(DEFAULT_DELIVERY_RULES);
    console.log(
      `[delivery] Seeded ${DEFAULT_DELIVERY_RULES.length} default delivery rules (standard pan-India, express metro, same-day Mumbai).`
    );
    return { created: DEFAULT_DELIVERY_RULES.length, existing: 0 };
  } catch (error) {
    // Never block boot on this: the API must still start, and the admin can
    // create the rules by hand from the panel.
    console.error('[delivery] Could not seed default delivery rules:', error.message);
    return { created: 0, existing: 0, error: error.message };
  }
};

export default ensureDeliveryRules;
