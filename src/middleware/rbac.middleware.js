import { sendError } from '../utils/response.util.js';
import { STATUS_CODES, ERROR_MESSAGES } from '../constants/error.constants.js';
import { ROLES } from '../constants/roles.constants.js';

export const authorize = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, STATUS_CODES.FORBIDDEN, ERROR_MESSAGES.FORBIDDEN);
    }
    if (req.user.role === ROLES.SUPER_ADMIN) {
      return next();
    }
    if (!allowedRoles.includes(req.user.role)) {
      return sendError(res, STATUS_CODES.FORBIDDEN, ERROR_MESSAGES.FORBIDDEN);
    }
    next();
  };
};
