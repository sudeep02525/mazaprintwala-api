import User from '../models/User.js';
import Address from '../models/Address.js';
import Notification from '../models/Notification.js';
import emailService from '../services/email.service.js';
import crypto from 'crypto';
import { generateAccessToken, generateRefreshToken, verifyRefreshToken } from '../utils/jwt.util.js';
import { sendSuccess, sendError } from '../utils/response.util.js';
import { mergeCartOnLogin } from './cart.controller.js';
import { STATUS_CODES, ERROR_MESSAGES } from '../constants/error.constants.js';


const getCookieNames = (req) => {
  const isAdmin = req.headers['x-client'] === 'admin';
  return {
    access: isAdmin ? 'adminAccessToken' : 'accessToken',
    refresh: isAdmin ? 'adminRefreshToken' : 'refreshToken',
  };
};

// Vercel frontend (*.vercel.app) and Render API (*.onrender.com) are cross-site in
// production, so browsers drop SameSite=Lax cookies on credentialed API requests.
const getCookieOptions = (req, maxAge) => {
  const isHttps =
    Boolean(req?.secure) ||
    req?.headers?.['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(maxAge ? { maxAge } : {}),
  };
};

export const register = async (req, res, next) => {
  try {
    const { name, email, password, phone } = req.body;

    if (!name || !email || !password) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Please provide name, email, and password');
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return sendError(res, STATUS_CODES.CONFLICT, 'Email already registered');
    }

    const user = await User.create({ name, email: normalizedEmail, password, phone });
    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user);

    user.refreshToken = refreshToken;
    await user.save();

    const { access: accessCookieName, refresh: refreshCookieName } = getCookieNames(req);

    res.cookie(accessCookieName, accessToken, getCookieOptions(req, 60 * 60 * 1000));

    res.cookie(refreshCookieName, refreshToken, getCookieOptions(req, 30 * 24 * 60 * 60 * 1000));

    const cartSessionId = req.cookies?.maaza_cart_session || req.headers['x-cart-session-id'];
    if (cartSessionId) {
      await mergeCartOnLogin(user._id, cartSessionId);
    }

    return sendSuccess(res, STATUS_CODES.CREATED, 'User registered successfully', {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        companyName: user.companyName,
        gstin: user.gstin,
        role: user.role,
        isActive: user.isActive !== false,
      },
      accessToken,
    });
  } catch (error) {
    next(error);
  }
};

export const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Please provide email and password');
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).select('+password');
    if (!user || !(await user.comparePassword(password))) {
      return sendError(res, STATUS_CODES.UNAUTHORIZED, ERROR_MESSAGES.INVALID_CREDENTIALS);
    }

    if (user.isActive === false) {
      return sendError(
        res,
        STATUS_CODES.FORBIDDEN,
        'This account has been deactivated. Please contact support to reactivate it.'
      );
    }

    // "Remember me on this browser": when it is off the cookies are session
    // cookies, so closing the browser signs the customer out. When it is on the
    // refresh cookie lives for 30 days.
    const rememberMe = req.body?.rememberMe === true;

    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user, rememberMe);

    user.refreshToken = refreshToken;
    await user.save();

    const { access: accessCookieName, refresh: refreshCookieName } = getCookieNames(req);

    res.cookie(
      accessCookieName,
      accessToken,
      getCookieOptions(req, rememberMe ? 60 * 60 * 1000 : undefined)
    );

    res.cookie(
      refreshCookieName,
      refreshToken,
      getCookieOptions(req, rememberMe ? 30 * 24 * 60 * 60 * 1000 : undefined)
    );

    const cartSessionId = req.cookies?.maaza_cart_session || req.headers['x-cart-session-id'];
    if (cartSessionId) {
      await mergeCartOnLogin(user._id, cartSessionId);
    }

    return sendSuccess(res, STATUS_CODES.OK, 'Login successful', {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        companyName: user.companyName,
        gstin: user.gstin,
        role: user.role,
        isActive: user.isActive !== false,
      },
      accessToken,
    });
  } catch (error) {
    next(error);
  }
};

export const logout = async (req, res, next) => {
  try {
    if (req.user) {
      req.user.refreshToken = undefined;
      await req.user.save();
    }

    const { access: accessCookieName, refresh: refreshCookieName } = getCookieNames(req);
    const clearOpts = getCookieOptions(req);
    res.clearCookie(accessCookieName, clearOpts);
    res.clearCookie(refreshCookieName, clearOpts);
    res.clearCookie('accessToken', clearOpts);
    res.clearCookie('refreshToken', clearOpts);

    return sendSuccess(res, STATUS_CODES.OK, 'Logged out successfully');
  } catch (error) {
    next(error);
  }
};

export const getProfile = async (req, res, next) => {
  try {
    return sendSuccess(res, STATUS_CODES.OK, 'Profile fetched successfully', {
      user: req.user,
    });
  } catch (error) {
    next(error);
  }
};

export const refresh = async (req, res, next) => {
  try {
    const { access: accessCookieName, refresh: refreshCookieName } = getCookieNames(req);
    const refreshToken = req.cookies?.[refreshCookieName] || req.cookies?.refreshToken;
    if (!refreshToken) {
      return sendError(res, STATUS_CODES.UNAUTHORIZED, 'No refresh token provided');
    }

    const decoded = verifyRefreshToken(refreshToken);
    if (!decoded) {
      return sendError(res, STATUS_CODES.UNAUTHORIZED, 'Invalid or expired refresh token');
    }

    const user = await User.findById(decoded.id).select(
      '+refreshToken +previousRefreshToken +previousRefreshTokenExpiresAt'
    );
    if (!user) {
      return sendError(res, STATUS_CODES.UNAUTHORIZED, 'User not found');
    }

    if (user.isActive === false) {
      return sendError(res, STATUS_CODES.FORBIDDEN, 'This account has been deactivated.');
    }

    const isCurrentToken = user.refreshToken === refreshToken;
    const isGraceToken =
      user.previousRefreshToken === refreshToken &&
      user.previousRefreshTokenExpiresAt &&
      user.previousRefreshTokenExpiresAt > new Date();

    if (!isCurrentToken && !isGraceToken) {
      return sendError(res, STATUS_CODES.UNAUTHORIZED, 'Invalid refresh token');
    }

    const rememberMe = decoded.rm === true;

    const accessToken = generateAccessToken(user);

    // If refreshing with the active current token, rotate and grant 30s grace window for in-flight requests
    let outgoingRefreshToken = user.refreshToken;
    if (isCurrentToken) {
      const newRefreshToken = generateRefreshToken(user, rememberMe);
      user.previousRefreshToken = user.refreshToken;
      user.previousRefreshTokenExpiresAt = new Date(Date.now() + 30 * 1000); // 30 seconds grace
      user.refreshToken = newRefreshToken;
      await user.save();
      outgoingRefreshToken = newRefreshToken;
    }

    res.cookie(
      accessCookieName,
      accessToken,
      getCookieOptions(req, rememberMe ? 60 * 60 * 1000 : undefined)
    );

    res.cookie(
      refreshCookieName,
      outgoingRefreshToken,
      getCookieOptions(req, rememberMe ? 30 * 24 * 60 * 60 * 1000 : undefined)
    );

    return sendSuccess(res, STATUS_CODES.OK, 'Token refreshed successfully', {
      accessToken,
    });
  } catch (error) {
    next(error);
  }
};

export const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Please provide an email address');
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return sendSuccess(res, STATUS_CODES.OK, 'If an account exists with that email, a password reset link has been dispatched.');
    }

    const resetToken = crypto.randomBytes(24).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(resetToken).digest('hex');

    user.resetPasswordToken = hashedToken;
    user.resetPasswordExpire = Date.now() + 30 * 60 * 1000;
    await user.save();

    // Dispatch real email via EmailService
    emailService.sendPasswordResetEmail(user.email, resetToken, user.name).catch(err => {
      console.error('[Auth] Failed to dispatch password reset email:', err.message);
    });

    await Notification.create({
      user: user._id,
      recipient: user.email,
      channel: 'EMAIL',
      subject: 'Password Reset Request',
      message: 'Password reset request received. Valid for 30 minutes.',
      status: 'SENT',
      metadata: { requestedAt: new Date().toISOString() },
    }).catch((err) => console.error('Notification log error:', err));

    return sendSuccess(res, STATUS_CODES.OK, 'If an account exists with that email, a password reset link has been dispatched.');
  } catch (error) {
    next(error);
  }
};

export const resetPassword = async (req, res, next) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Reset token and new password are required');
    }

    if (newPassword.length < 6) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Password must be at least 6 characters');
    }

    const hashedToken = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpire: { $gt: Date.now() },
    });

    if (!user) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Invalid or expired password reset token');
    }

    if (user.isActive === false) {
      return sendError(res, STATUS_CODES.FORBIDDEN, 'This account has been deactivated. Please contact support.');
    }

    user.password = newPassword;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    await user.save();

    return sendSuccess(res, STATUS_CODES.OK, 'Password reset successfully. You can now log in with your new password.');
  } catch (error) {
    next(error);
  }
};

export const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Current password and new password are required');
    }

    if (newPassword.length < 6) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'New password must be at least 6 characters');
    }

    const user = await User.findById(req.user._id).select('+password');
    if (!user || !(await user.comparePassword(currentPassword))) {
      return sendError(res, STATUS_CODES.UNAUTHORIZED, 'Current password is incorrect');
    }

    user.password = newPassword;
    await user.save();

    return sendSuccess(res, STATUS_CODES.OK, 'Password changed successfully');
  } catch (error) {
    next(error);
  }
};

export const updateProfile = async (req, res, next) => {
  try {
    const { name, phone, companyName, gstin } = req.body;
    const user = await User.findById(req.user._id);
    if (!user) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'User not found');
    }

    // Only write a field when the customer actually typed something. The account
    // form prefilled empty strings (login used to return a 4-field user) and then
    // submitted them, wiping the stored phone, company name and GSTIN.
    if (typeof name === 'string' && name.trim()) user.name = name.trim();
    if (typeof phone === 'string' && phone.trim()) user.phone = phone.trim();
    if (typeof companyName === 'string' && companyName.trim()) user.companyName = companyName.trim();
    if (typeof gstin === 'string' && gstin.trim()) user.gstin = gstin.trim().toUpperCase();

    await user.save();

    return sendSuccess(res, STATUS_CODES.OK, 'Profile updated successfully', {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        companyName: user.companyName,
        gstin: user.gstin,
        role: user.role,
        isActive: user.isActive !== false,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getAddresses = async (req, res, next) => {
  try {
    const addresses = await Address.find({ user: req.user._id }).sort({ isDefault: -1, createdAt: -1 });
    return sendSuccess(res, STATUS_CODES.OK, 'Addresses fetched successfully', { addresses });
  } catch (error) {
    next(error);
  }
};

export const createAddress = async (req, res, next) => {
  try {
    const { fullName, phone, streetAddress, locality, addressLine2, landmark, city, state, pinCode, gstin, isDefault } = req.body;

    if (!fullName || !phone || !streetAddress || !city || !state || !pinCode) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Please provide all required address fields');
    }

    const count = await Address.countDocuments({ user: req.user._id });
    const shouldBeDefault = Boolean(isDefault) || count === 0;

    if (shouldBeDefault) {
      await Address.updateMany({ user: req.user._id }, { isDefault: false });
    }

    const address = await Address.create({
      user: req.user._id,
      fullName: fullName.trim(),
      phone: phone.trim(),
      streetAddress: streetAddress.trim(),
      locality: locality?.trim() || '',
      addressLine2: addressLine2?.trim() || '',
      landmark: landmark?.trim() || '',
      city: city.trim(),
      state: state.trim(),
      pinCode: pinCode.trim(),
      gstin: gstin?.trim()?.toUpperCase() || '',
      isDefault: shouldBeDefault,
    });

    return sendSuccess(res, STATUS_CODES.CREATED, 'Address added successfully', { address });
  } catch (error) {
    next(error);
  }
};

export const updateAddress = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { fullName, phone, streetAddress, locality, addressLine2, landmark, city, state, pinCode, gstin, isDefault } = req.body;

    const address = await Address.findOne({ _id: id, user: req.user._id });
    if (!address) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Address not found');
    }

    if (isDefault) {
      await Address.updateMany({ user: req.user._id }, { isDefault: false });
      address.isDefault = true;
    }

    if (fullName) address.fullName = fullName.trim();
    if (phone) address.phone = phone.trim();
    if (streetAddress) address.streetAddress = streetAddress.trim();
    if (locality !== undefined) address.locality = locality.trim();
    if (addressLine2 !== undefined) address.addressLine2 = addressLine2.trim();
    if (landmark !== undefined) address.landmark = landmark.trim();
    if (city) address.city = city.trim();
    if (state) address.state = state.trim();
    if (pinCode) address.pinCode = pinCode.trim();
    if (gstin !== undefined) address.gstin = gstin.trim().toUpperCase();

    await address.save();

    return sendSuccess(res, STATUS_CODES.OK, 'Address updated successfully', { address });
  } catch (error) {
    next(error);
  }
};

export const deleteAddress = async (req, res, next) => {
  try {
    const { id } = req.params;
    const address = await Address.findOneAndDelete({ _id: id, user: req.user._id });
    if (!address) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Address not found');
    }

    if (address.isDefault) {
      const remaining = await Address.findOne({ user: req.user._id });
      if (remaining) {
        remaining.isDefault = true;
        await remaining.save();
      }
    }

    return sendSuccess(res, STATUS_CODES.OK, 'Address deleted successfully');
  } catch (error) {
    next(error);
  }
};

export const setDefaultAddress = async (req, res, next) => {
  try {
    const { id } = req.params;
    await Address.updateMany({ user: req.user._id }, { isDefault: false });

    const address = await Address.findOneAndUpdate(
      { _id: id, user: req.user._id },
      { isDefault: true },
      { new: true }
    );

    if (!address) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Address not found');
    }

    return sendSuccess(res, STATUS_CODES.OK, 'Default address updated', { address });
  } catch (error) {
    next(error);
  }
};

