import DeliveryRule from '../../models/DeliveryRule.js';
import { sendSuccess, sendError } from '../../utils/response.util.js';
import { STATUS_CODES } from '../../constants/error.constants.js';

export const getDeliveryRulesAdmin = async (req, res, next) => {
  try {
    const rules = await DeliveryRule.find().sort({ createdAt: -1 });
    return sendSuccess(res, STATUS_CODES.OK, 'Delivery rules fetched successfully', { rules });
  } catch (error) {
    next(error);
  }
};

export const createDeliveryRuleAdmin = async (req, res, next) => {
  try {
    const { name, pinCodePrefixes, deliveryMethod, charge, freeDeliveryThreshold, estimatedDaysMin, estimatedDaysMax, isActive } = req.body;
    if (!name) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Rule name is required');
    }

    const prefixes = Array.isArray(pinCodePrefixes)
      ? pinCodePrefixes
      : (pinCodePrefixes ? String(pinCodePrefixes).split(',').map((s) => s.trim()) : []);

    const rule = await DeliveryRule.create({
      name,
      pinCodePrefixes: prefixes,
      deliveryMethod: deliveryMethod || 'STANDARD',
      charge: Number(charge) || 0,
      freeDeliveryThreshold: freeDeliveryThreshold ? Number(freeDeliveryThreshold) : undefined,
      estimatedDaysMin: Number(estimatedDaysMin) || 3,
      estimatedDaysMax: Number(estimatedDaysMax) || 7,
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      isDemoData: false,
    });

    return sendSuccess(res, STATUS_CODES.CREATED, 'Delivery rule created successfully', { rule });
  } catch (error) {
    next(error);
  }
};

export const updateDeliveryRuleAdmin = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, pinCodePrefixes, deliveryMethod, charge, freeDeliveryThreshold, estimatedDaysMin, estimatedDaysMax, isActive } = req.body;

    const prefixes = pinCodePrefixes !== undefined
      ? (Array.isArray(pinCodePrefixes) ? pinCodePrefixes : String(pinCodePrefixes).split(',').map((s) => s.trim()))
      : undefined;

    const updateData = {};
    if (name) updateData.name = name;
    if (prefixes) updateData.pinCodePrefixes = prefixes;
    if (deliveryMethod) updateData.deliveryMethod = deliveryMethod;
    if (charge !== undefined) updateData.charge = Number(charge);
    if (freeDeliveryThreshold !== undefined) updateData.freeDeliveryThreshold = freeDeliveryThreshold ? Number(freeDeliveryThreshold) : undefined;
    if (estimatedDaysMin !== undefined) updateData.estimatedDaysMin = Number(estimatedDaysMin);
    if (estimatedDaysMax !== undefined) updateData.estimatedDaysMax = Number(estimatedDaysMax);
    if (isActive !== undefined) updateData.isActive = Boolean(isActive);

    const rule = await DeliveryRule.findByIdAndUpdate(id, updateData, { new: true });
    if (!rule) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Delivery rule not found');
    }

    return sendSuccess(res, STATUS_CODES.OK, 'Delivery rule updated successfully', { rule });
  } catch (error) {
    next(error);
  }
};

export const deleteDeliveryRuleAdmin = async (req, res, next) => {
  try {
    const { id } = req.params;
    const rule = await DeliveryRule.findByIdAndDelete(id);
    if (!rule) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Delivery rule not found');
    }
    return sendSuccess(res, STATUS_CODES.OK, 'Delivery rule deleted successfully');
  } catch (error) {
    next(error);
  }
};
