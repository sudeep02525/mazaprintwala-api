import mongoose from 'mongoose';

const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'store', unique: true }, // single-doc settings
    storeName: { type: String, default: 'Maza Printwala' },
    tagline: { type: String, default: 'Enterprise Commercial Printing & Merchandising' },
    supportEmail: { type: String, default: 'imagemazaprintwala@gmail.com' },
    supportPhone: { type: String, default: '+91 7700054984' },
    dispatchCity: { type: String, default: 'Mumbai, Maharashtra' },
    // Where every order physically leaves from. Delivery estimates and any
    // courier serviceability call use this as the origin.
    dispatchPincode: { type: String, default: '400070' },
    dispatchAddress: { type: String, default: 'Kurla West, Mumbai, Maharashtra 400070' },
    gstRate: { type: Number, default: 18 },
    freeShippingThreshold: { type: Number, default: 999 },
    standardShippingFee: { type: Number, default: 99 },
    minOrderValue: { type: Number, default: 199 },
    defaultDpiCheck: { type: Number, default: 300 },
    autoApproveProof: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export default mongoose.model('Settings', settingsSchema);
