import CheckoutDraft from '../models/CheckoutDraft.js';
import Cart from '../models/Cart.js';
import Order from '../models/Order.js';
import DeliveryRule from '../models/DeliveryRule.js';
import { DEFAULT_DELIVERY_RULES } from '../services/deliveryDefaults.service.js';
import Settings from '../models/Settings.js';
import crypto from 'crypto';
import { resolveCoupon, computePayableTotal } from '../services/coupon.service.js';
import { generateOrderNumber } from '../services/orderNumber.service.js';
import { PAYMENT_STATUS, FULFILMENT_STATUS } from '../constants/order.constants.js';
import { emitToAdmins } from '../socket.js';
import emailService from '../services/email.service.js';
import { sendSuccess, sendError } from '../utils/response.util.js';
import { STATUS_CODES } from '../constants/error.constants.js';
import { resolveSession, validateAndPriceItem, recalculateCartTotal } from './cart.controller.js';

/**
 * Helper to revalidate cart items against server authoritative pricing and schema rules
 */
/**
 * The single free-delivery rule. selectDeliveryRule and revalidateCartAndDraft
 * each had their own copy and disagreed: one honoured the store-wide threshold,
 * the other did not, so a free delivery was re-charged at prepare-payment.
 */
const resolveDeliveryCharge = async (rule, subtotal) => {
  if (!rule) return 0;
  let threshold = rule.freeDeliveryThreshold;
  if (threshold === undefined || threshold === null) {
    const storeSettings = await Settings.findOne({ key: 'store' }).lean();
    threshold = storeSettings?.freeShippingThreshold;
  }
  if (threshold && subtotal >= threshold) return 0;
  return rule.charge || 0;
};

const revalidateCartAndDraft = async (cart, draft) => {
  let priceChanged = false;
  let invalidCart = false;
  let abortReason = null;
  const newItemsSnapshot = [];

  for (let item of cart.items) {
    try {
      const configObj = item.configurationSnapshot
        ? Object.fromEntries(
            item.configurationSnapshot instanceof Map
              ? item.configurationSnapshot.entries()
              : Object.entries(item.configurationSnapshot)
          )
        : {};

      const templateObj = item.template
        ? {
            templateId: item.template.templateId,
            customFields: item.template.customFields
              ? Object.fromEntries(
                  item.template.customFields instanceof Map
                    ? item.template.customFields.entries()
                    : Object.entries(item.template.customFields)
                )
              : {},
          }
        : undefined;

      const validated = await validateAndPriceItem(
        item.product._id || item.product,
        configObj,
        item.quantity,
        item.dimensions,
        item.designType,
        item.artwork,
        templateObj
      );

      // Check if price changed
      if (
        Math.abs(validated.authoritativeUnitPrice - item.authoritativeUnitPrice) > 0.01 ||
        Math.abs(validated.authoritativeLineTotal - item.authoritativeLineTotal) > 0.01
      ) {
        priceChanged = true;
        item.authoritativeUnitPrice = validated.authoritativeUnitPrice;
        item.authoritativeLineTotal = validated.authoritativeLineTotal;
      }

      const snapshotItem = {
        product: item.product._id || item.product,
        productNameSnapshot: validated.productNameSnapshot || item.productNameSnapshot,
        productImageSnapshot: validated.productImageSnapshot || item.productImageSnapshot,
        configurationSnapshot: configObj,
        dimensions: item.dimensions,
        quantity: item.quantity,
        designType: item.designType,
        authoritativeUnitPrice: validated.authoritativeUnitPrice,
        authoritativeLineTotal: validated.authoritativeLineTotal,
      };
      if (validated.artwork && validated.artwork.fileId) {
        snapshotItem.artwork = validated.artwork;
      }
      if (validated.template && validated.template.templateId) {
        snapshotItem.template = validated.template;
      }
      newItemsSnapshot.push(snapshotItem);
    } catch (err) {
      invalidCart = true;
      abortReason = err.message || 'Product configuration or artwork is no longer valid.';
      break;
    }
  }

  if (invalidCart) {
    draft.status = 'ABORTED_INVALID_CART';
    draft.productionBlockReason = abortReason;
    await draft.save();
    return { success: false, status: 'ABORTED_INVALID_CART', message: abortReason };
  }

  if (priceChanged) {
    recalculateCartTotal(cart);
    await cart.save();
    draft.priceChangeWarning = 'Prices in your cart have been updated according to latest catalog rules.';
    draft.status = 'ABORTED_PRICE_CHANGE';
  } else {
    if (draft.status === 'ABORTED_PRICE_CHANGE' || draft.status === 'ABORTED_INVALID_CART') {
      draft.status = 'IN_PROGRESS';
      draft.priceChangeWarning = null;
    }
  }

  draft.itemsSnapshot = newItemsSnapshot;
  draft.authoritativeSubtotal = cart.items.reduce(
    (acc, it) => acc + (Number(it.authoritativeLineTotal) || 0),
    0
  );
  draft.authoritativeSubtotal = Math.round(draft.authoritativeSubtotal * 100) / 100;

  // Recalculate delivery charge if rule selected
  if (draft.selectedDeliveryRule) {
    const rule = await DeliveryRule.findById(draft.selectedDeliveryRule);
    if (rule && rule.isActive) {
      draft.deliveryCharge = await resolveDeliveryCharge(rule, draft.authoritativeSubtotal);
      if (draft.deliveryMethodSnapshot) {
        draft.deliveryMethodSnapshot.charge = draft.deliveryCharge;
      }
    }
  }

  // Enforce tax pending status
  draft.taxCalculationStatus = 'NOT_CONFIGURED';
  draft.taxAmount = null;

  // Coupon: always resolved here, against the authoritative subtotal. A code that
  // no longer qualifies is dropped rather than silently applied.
  let discount = 0;
  if (draft.couponCode) {
    const resolved = await resolveCoupon(draft.couponCode, draft.authoritativeSubtotal);
    if (resolved.ok) {
      discount = resolved.discountAmount;
    } else {
      draft.couponCode = null;
    }
  }
  draft.discountAmount = discount;

  // Final total (Subtotal + Delivery Charge - Discount, since tax is not configured)
  draft.finalTotalAmount = computePayableTotal(draft.authoritativeSubtotal, draft.deliveryCharge, discount);

  // Enforce safety guards
  draft.isProductionPaymentReady = false;
  draft.productionBlockReason = 'Pending business configuration: Live online payments will be enabled once merchant onboarding and gateway credential verification are completed.';

  await draft.save();
  return { success: true, draft, priceChanged };
};

/**
 * Get or Initialize Checkout Draft
 */
export const getOrInitDraft = async (req, res, next) => {
  try {
    const { query, sessionId } = resolveSession(req, res);
    const cart = await Cart.findOne(query).populate('items.product', 'name slug isFeatured images');

    if (!cart || !cart.items || cart.items.length === 0) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Cart is empty. Please add products before checking out.');
    }

    let draftQuery = {};
    if (req.user && req.user._id) {
      draftQuery.user = req.user._id;
    } else {
      draftQuery.sessionId = sessionId;
    }

    let draft = await CheckoutDraft.findOne({
      ...draftQuery,
      cart: cart._id,
      status: { $nin: ['EXPIRED', 'CONSUMED', 'CONVERTED_TO_ORDER'] },
    });

    if (!draft) {
      const draftNumber = `CHK-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
      draft = new CheckoutDraft({
        draftNumber,
        sessionId: req.user ? undefined : sessionId,
        user: req.user ? req.user._id : undefined,
        cart: cart._id,
        authoritativeSubtotal: cart.cartTotal || 0,
        taxCalculationStatus: 'NOT_CONFIGURED',
        taxAmount: null,
        isProductionPaymentReady: false,
      });
      await draft.save();
    }

    const reval = await revalidateCartAndDraft(cart, draft);
    if (!reval.success) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, reval.message, { draft });
    }

    return sendSuccess(res, STATUS_CODES.OK, 'Checkout draft loaded successfully', {
      draft: reval.draft || draft,
      priceChanged: reval.priceChanged,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Available Delivery Methods (Demo Rules) for PIN code
 */
export const getDeliveryMethods = async (req, res, next) => {
  try {
    const { pinCode } = req.query;
    if (!pinCode || !/^[1-9][0-9]{5}$/.test(pinCode)) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Invalid Indian PIN code format.');
    }

    let allRules = await DeliveryRule.find({ isActive: true });

    // Safety net: if the collection is empty (fresh database, or the boot-time
    // seeding could not write), fall back to the built-in defaults so the
    // storefront never tells every visitor that delivery is unavailable.
    if (allRules.length === 0) {
      allRules = DEFAULT_DELIVERY_RULES;
    }

    // How specific is this rule for the given PIN? '400' beats '4' beats '*'.
    const matchScore = (rule) => {
      const prefixes = rule.pinCodePrefixes || [];
      if (prefixes.includes('*')) return 0;
      if (prefixes.length === 0) return 0;
      const best = prefixes
        .filter((pref) => pref && pinCode.startsWith(pref))
        .reduce((max, pref) => Math.max(max, pref.length), -1);
      return best;
    };

    const eligibleRules = allRules
      .map((rule) => ({ rule, score: matchScore(rule) }))
      .filter(({ rule, score }) => {
        const prefixes = rule.pinCodePrefixes || [];
        // An empty prefix list means "everywhere", which is what the admin form
        // promises when it says "leave empty for all pincodes".
        if (prefixes.length === 0) return true;
        return score >= 0;
      })
      // Most specific prefix first, so the same-day Mumbai rule is chosen over
      // the all-India wildcard for a 400xxx PIN.
      .sort((a, b) => b.score - a.score)
      .map(({ rule }) => rule);

    return sendSuccess(res, STATUS_CODES.OK, 'Delivery methods fetched successfully', {
      deliveryMethods: eligibleRules,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update Contact Details
 */
export const updateContact = async (req, res, next) => {
  try {
    const { draftId, fullName, email, phone } = req.body;
    if (!draftId) return sendError(res, STATUS_CODES.BAD_REQUEST, 'Draft ID is required.');
    if (!fullName || !fullName.trim()) return sendError(res, STATUS_CODES.BAD_REQUEST, 'Full Name is required.');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Valid email address is required.');
    }
    if (!phone || !/^[6-9]\d{9}$/.test(phone)) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Valid 10-digit Indian mobile number is required.');
    }

    const { query, sessionId } = resolveSession(req, res);
    let draftQuery = { _id: draftId };
    if (req.user && req.user._id) draftQuery.user = req.user._id;
    else draftQuery.sessionId = sessionId;

    const draft = await CheckoutDraft.findOne(draftQuery);
    if (!draft) return sendError(res, STATUS_CODES.NOT_FOUND, 'Checkout draft not found or unauthorized.');

    draft.contactDetails = {
      fullName: fullName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
    };
    await draft.save();

    return sendSuccess(res, STATUS_CODES.OK, 'Contact details updated successfully', { draft });
  } catch (error) {
    next(error);
  }
};

/**
 * Update Delivery Address (Structured Indian Address with manual City/State)
 */
export const updateAddress = async (req, res, next) => {
  try {
    const { draftId, fullName, phone, streetAddress, addressLine2, landmark, city, state, pinCode } = req.body;
    if (!draftId) return sendError(res, STATUS_CODES.BAD_REQUEST, 'Draft ID is required.');
    if (!fullName || !fullName.trim()) return sendError(res, STATUS_CODES.BAD_REQUEST, 'Full Name is required.');
    if (!phone || !/^[6-9]\d{9}$/.test(phone)) return sendError(res, STATUS_CODES.BAD_REQUEST, 'Valid 10-digit phone is required.');
    if (!streetAddress || !streetAddress.trim()) return sendError(res, STATUS_CODES.BAD_REQUEST, 'Street address is required.');
    if (!city || !city.trim()) return sendError(res, STATUS_CODES.BAD_REQUEST, 'City is required.');
    if (!state || !state.trim()) return sendError(res, STATUS_CODES.BAD_REQUEST, 'State is required.');
    if (!pinCode || !/^[1-9][0-9]{5}$/.test(pinCode)) return sendError(res, STATUS_CODES.BAD_REQUEST, 'Valid 6-digit Indian PIN code is required.');

    const { query, sessionId } = resolveSession(req, res);
    let draftQuery = { _id: draftId };
    if (req.user && req.user._id) draftQuery.user = req.user._id;
    else draftQuery.sessionId = sessionId;

    const draft = await CheckoutDraft.findOne(draftQuery);
    if (!draft) return sendError(res, STATUS_CODES.NOT_FOUND, 'Checkout draft not found or unauthorized.');

    draft.deliveryAddress = {
      fullName: fullName.trim(),
      phone: phone.trim(),
      streetAddress: streetAddress.trim(),
      addressLine2: addressLine2 ? addressLine2.trim() : undefined,
      landmark: landmark ? landmark.trim() : undefined,
      city: city.trim(),
      state: state.trim(),
      pinCode: pinCode.trim(),
      country: 'India',
    };

    // If selected delivery rule no longer matches PIN code, unset it
    if (draft.selectedDeliveryRule) {
      const rule = await DeliveryRule.findById(draft.selectedDeliveryRule);
      if (!rule || !rule.isActive || (!rule.pinCodePrefixes.includes('*') && !rule.pinCodePrefixes.some(p => pinCode.startsWith(p)))) {
        draft.selectedDeliveryRule = undefined;
        draft.deliveryMethodSnapshot = undefined;
        draft.deliveryCharge = 0;
      }
    }

    draft.finalTotalAmount = Math.round((draft.authoritativeSubtotal + (draft.deliveryCharge || 0)) * 100) / 100;
    await draft.save();

    return sendSuccess(res, STATUS_CODES.OK, 'Delivery address updated successfully', { draft });
  } catch (error) {
    next(error);
  }
};

/**
 * Update Billing Details & GST
 */
export const updateBilling = async (req, res, next) => {
  try {
    const { draftId, sameAsDelivery, address, isBusinessPurchase, companyName, gstin, purchaseOrderNumber } = req.body;
    if (!draftId) return sendError(res, STATUS_CODES.BAD_REQUEST, 'Draft ID is required.');

    if (isBusinessPurchase === true && gstin) {
      const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!gstinRegex.test(gstin.trim().toUpperCase())) {
        return sendError(res, STATUS_CODES.BAD_REQUEST, 'Invalid Indian GSTIN structure.');
      }
    }

    const { query, sessionId } = resolveSession(req, res);
    let draftQuery = { _id: draftId };
    if (req.user && req.user._id) draftQuery.user = req.user._id;
    else draftQuery.sessionId = sessionId;

    const draft = await CheckoutDraft.findOne(draftQuery);
    if (!draft) return sendError(res, STATUS_CODES.NOT_FOUND, 'Checkout draft not found or unauthorized.');

    let billingAddr = draft.deliveryAddress;
    if (sameAsDelivery === false && address) {
      if (!address.fullName || !address.streetAddress || !address.city || !address.state || !/^[1-9][0-9]{5}$/.test(address.pinCode)) {
        return sendError(res, STATUS_CODES.BAD_REQUEST, 'Incomplete or invalid separate billing address.');
      }
      billingAddr = {
        fullName: address.fullName.trim(),
        phone: address.phone?.trim() || '',
        streetAddress: address.streetAddress.trim(),
        addressLine2: address.addressLine2?.trim() || '',
        landmark: address.landmark?.trim() || '',
        city: address.city.trim(),
        state: address.state.trim(),
        pinCode: address.pinCode.trim(),
        country: 'India',
      };
    }

    draft.billingDetails = {
      sameAsDelivery: sameAsDelivery !== false,
      address: billingAddr,
      isBusinessPurchase: isBusinessPurchase === true,
      companyName: companyName ? companyName.trim() : undefined,
      gstin: gstin ? gstin.trim().toUpperCase() : undefined,
      purchaseOrderNumber: purchaseOrderNumber ? purchaseOrderNumber.trim() : undefined,
    };

    await draft.save();
    return sendSuccess(res, STATUS_CODES.OK, 'Billing details updated successfully', { draft });
  } catch (error) {
    next(error);
  }
};

/**
 * Select Delivery Method (Server-Authoritative Calculation)
 */
export const selectDeliveryRule = async (req, res, next) => {
  try {
    const { draftId, deliveryRuleId } = req.body;
    if (!draftId || !deliveryRuleId) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Draft ID and Delivery Rule ID are required.');
    }

    const { query, sessionId } = resolveSession(req, res);
    let draftQuery = { _id: draftId };
    if (req.user && req.user._id) draftQuery.user = req.user._id;
    else draftQuery.sessionId = sessionId;

    const draft = await CheckoutDraft.findOne(draftQuery);
    if (!draft) return sendError(res, STATUS_CODES.NOT_FOUND, 'Checkout draft not found or unauthorized.');
    if (!draft.deliveryAddress || !draft.deliveryAddress.pinCode) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Delivery address PIN code is required before selecting delivery method.');
    }

    const rule = await DeliveryRule.findById(deliveryRuleId);
    if (!rule || !rule.isActive) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Selected delivery method is invalid or inactive.');
    }

    // Verify PIN prefix serviceability
    const pin = draft.deliveryAddress.pinCode;
    const matches = rule.pinCodePrefixes.includes('*') || rule.pinCodePrefixes.some(p => pin.startsWith(p));
    if (!matches) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Selected delivery method is not serviceable for your PIN code.');
    }

    // Server-Authoritative Charge Calculation (one resolver, same as revalidation)
    const charge = await resolveDeliveryCharge(rule, draft.authoritativeSubtotal);

    draft.selectedDeliveryRule = rule._id;
    draft.deliveryCharge = charge;
    draft.deliveryMethodSnapshot = {
      name: rule.name,
      deliveryMethod: rule.deliveryMethod,
      charge: charge,
      estimatedDaysMin: rule.estimatedDaysMin,
      estimatedDaysMax: rule.estimatedDaysMax,
      isDemoData: true, // Strictly badged as demo rule
    };

    draft.finalTotalAmount = computePayableTotal(draft.authoritativeSubtotal, charge, draft.discountAmount);
    await draft.save();

    return sendSuccess(res, STATUS_CODES.OK, 'Delivery method applied successfully', { draft });
  } catch (error) {
    next(error);
  }
};

/**
 * Apply or clear a coupon on the draft.
 * POST /api/checkout/coupon { draftId, code }   code: null clears it
 */
export const applyCheckoutCoupon = async (req, res, next) => {
  try {
    const { draftId, code } = req.body;
    if (!draftId) return sendError(res, STATUS_CODES.BAD_REQUEST, 'Draft ID is required.');

    const { sessionId } = resolveSession(req, res);
    const draftQuery = { _id: draftId };
    if (req.user && req.user._id) draftQuery.user = req.user._id;
    else draftQuery.sessionId = sessionId;

    const draft = await CheckoutDraft.findOne(draftQuery);
    if (!draft) return sendError(res, STATUS_CODES.NOT_FOUND, 'Checkout draft not found or unauthorized.');

    if (!code) {
      draft.couponCode = null;
      draft.discountAmount = 0;
      draft.finalTotalAmount = computePayableTotal(draft.authoritativeSubtotal, draft.deliveryCharge, 0);
      await draft.save();
      return sendSuccess(res, STATUS_CODES.OK, 'Coupon removed.', { draft });
    }

    const resolved = await resolveCoupon(code, draft.authoritativeSubtotal);
    if (!resolved.ok) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, resolved.error, { draft });
    }

    draft.couponCode = resolved.coupon.code;
    draft.discountAmount = resolved.discountAmount;
    draft.finalTotalAmount = computePayableTotal(
      draft.authoritativeSubtotal,
      draft.deliveryCharge,
      resolved.discountAmount
    );
    await draft.save();

    return sendSuccess(res, STATUS_CODES.OK, 'Coupon applied.', {
      draft,
      discountAmount: resolved.discountAmount,
      couponCode: resolved.coupon.code,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Revalidate and Transition to READY_FOR_PAYMENT
 */
export const reviewAndPreparePayment = async (req, res, next) => {
  try {
    const { draftId, couponCode } = req.body;
    if (!draftId) return sendError(res, STATUS_CODES.BAD_REQUEST, 'Draft ID is required.');

    const { query, sessionId } = resolveSession(req, res);
    let draftQuery = { _id: draftId };
    if (req.user && req.user._id) draftQuery.user = req.user._id;
    else draftQuery.sessionId = sessionId;

    const draft = await CheckoutDraft.findOne(draftQuery);
    if (!draft) return sendError(res, STATUS_CODES.NOT_FOUND, 'Checkout draft not found or unauthorized.');

    // The coupon can arrive with the payment request (cart -> checkout handoff).
    if (couponCode !== undefined) {
      draft.couponCode = couponCode ? String(couponCode).trim().toUpperCase() : null;
    }

    const cart = await Cart.findById(draft.cart).populate('items.product', 'name slug isFeatured images');
    if (!cart || !cart.items || cart.items.length === 0) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Cart is empty or no longer exists.');
    }

    const reval = await revalidateCartAndDraft(cart, draft);
    if (!reval.success) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, reval.message, { draft });
    }
    if (reval.priceChanged) {
      return sendError(res, STATUS_CODES.CONFLICT, 'Cart prices have changed. Please review updated totals.', { draft });
    }

    // Check completion of steps
    if (!draft.contactDetails || !draft.contactDetails.fullName || !draft.contactDetails.phone || !draft.contactDetails.email) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Contact details are incomplete.');
    }
    if (!draft.deliveryAddress || !draft.deliveryAddress.streetAddress || !draft.deliveryAddress.pinCode || !draft.deliveryAddress.city || !draft.deliveryAddress.state) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Delivery address is incomplete.');
    }
    if (!draft.selectedDeliveryRule || !draft.deliveryMethodSnapshot) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Please select a delivery method.');
    }

    // Check if an Order already exists for this draft (idempotency)
    let existingOrder = await Order.findOne({ checkoutDraftId: draft._id });
    let createdOrder = existingOrder;
    // Kept outside the block so the response can hand it to the buyer.
    let guestTrackingToken = null;

    if (!existingOrder) {
      const orderNumber = await generateOrderNumber();
      let opaqueToken = null;
      let guestAccessKeyHash = null;
      let guestTokenExpiresAt = null;

      if (!draft.user && (draft.sessionId || draft.guestSessionId || sessionId)) {
        opaqueToken = `g_trk_${crypto.randomBytes(32).toString('hex')}`;
        guestTrackingToken = opaqueToken;
        guestAccessKeyHash = crypto.createHash('sha256').update(opaqueToken).digest('hex');
        guestTokenExpiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
      }

      const orderResults = await Order.create([
        {
          orderNumber,
          user: draft.user || req.user?._id || null,
          guestSessionId: draft.sessionId || draft.guestSessionId || sessionId || null,
          guestAccessKeyHash,
          guestTokenExpiresAt,
          guestTokenRevoked: false,
          checkoutDraftId: draft._id,
          items: draft.itemsSnapshot,
          contactDetails: draft.contactDetails,
          deliveryAddress: draft.deliveryAddress,
          billingDetails: draft.billingDetails,
          deliveryMethodSnapshot: draft.deliveryMethodSnapshot,
          authoritativeSubtotal: draft.authoritativeSubtotal,
          deliveryCharge: draft.deliveryCharge,
          couponCode: draft.couponCode || null,
          discountAmount: draft.discountAmount || 0,
          taxCalculationStatus: draft.taxCalculationStatus,
          taxAmount: draft.taxAmount,
          finalPayableAmount: draft.finalTotalAmount,
          currency: draft.currency || 'INR',
          paymentStatus: PAYMENT_STATUS.PENDING,
          fulfilmentStatus: FULFILMENT_STATUS.ORDER_RECEIVED,
          paymentMethod: 'OFFLINE_PENDING',
          statusHistory: [
            {
              previousStatus: null,
              newStatus: FULFILMENT_STATUS.ORDER_RECEIVED,
              timestamp: new Date(),
              actorType: 'CUSTOMER',
              actorId: draft.user ? String(draft.user) : 'GUEST_CHECKOUT',
              note: 'Order registered via storefront checkout. Payment pending offline billing/confirmation.',
            },
          ],
        },
      ]);
      createdOrder = orderResults[0];

      // The cart is NOT cleared here. Order creation happens before any money
      // moves, so clearing it now left a failed or abandoned payment with nothing
      // to retry - both /checkout/init and prepare-payment then answered "cart is
      // empty". finalizeOrder clears it once the payment is confirmed.

      // Live Socket Event to Admin Dashboard (support both hyphen and underscore conventions)
      const liveOrderPayload = {
        _id: String(createdOrder._id),
        orderId: String(createdOrder._id),
        orderNumber: createdOrder.orderNumber,
        amount: createdOrder.finalPayableAmount,
        totalAmount: createdOrder.finalPayableAmount,
        customer: createdOrder.contactDetails?.fullName || createdOrder.deliveryAddress?.fullName || 'Customer',
        customerName: createdOrder.contactDetails?.fullName || createdOrder.deliveryAddress?.fullName || 'Customer',
        itemCount: createdOrder.items?.length,
        createdAt: createdOrder.createdAt || new Date(),
      };
      emitToAdmins('new-order', liveOrderPayload);
      emitToAdmins('new_order', liveOrderPayload);

      // Dispatch order confirmation email
      emailService
        .sendOrderConfirmationEmail(createdOrder, {
          trackingUrl: guestTrackingToken ? `/track-order?token=${encodeURIComponent(guestTrackingToken)}` : null,
        })
        .catch((err) => {
          console.error('[Checkout] Failed to dispatch order confirmation email:', err.message);
        });
    }

    // Transition to READY_FOR_PAYMENT with created order linkage
    draft.status = 'READY_FOR_PAYMENT';
    draft.orderId = createdOrder._id;
    draft.orderNumber = createdOrder.orderNumber;
    draft.isProductionPaymentReady = false;
    draft.productionBlockReason = 'Live online payments will be enabled once gateway credentials are verified. Order registered in pending payment mode.';
    await draft.save();

    // A guest has no account to log into, so the tracking token has to leave the
    // server exactly once - here, and in the confirmation email.
    return sendSuccess(res, STATUS_CODES.OK, 'Order registered successfully and ready for fulfillment', {
      draft,
      order: createdOrder,
      trackingToken: guestTrackingToken || null,
      trackingUrl: guestTrackingToken
        ? `/track-order?token=${encodeURIComponent(guestTrackingToken)}`
        : null,
    });
  } catch (error) {
    next(error);
  }
};
