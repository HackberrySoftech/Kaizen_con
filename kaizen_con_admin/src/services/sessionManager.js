/**
 * SESSION MANAGEMENT SERVICE
 * The login is kept in sessionStorage: it survives a page refresh and ends when the admin
 * signs out or closes the tab. It never ends on its own, even if
 * the JWT expires (the APIs then return 401 until the admin signs in again).
 */

export const STORAGE_TOKEN_KEY = 'ignito_auth_token';
export const STORAGE_USER_KEY = 'ignito_auth_user';
export const STORAGE_ADMIN_ID_KEY = 'ignito_admin_id';

/** Tells the other open admin tabs that the admin signed out. */
export const LOGOUT_CHANNEL = 'ignito_logout';

// Earlier versions kept the login in localStorage, which survives closing the tab. Remove leftovers.
try {
  [STORAGE_TOKEN_KEY, STORAGE_USER_KEY, STORAGE_ADMIN_ID_KEY, 'ignito_session_login_time'].forEach((key) =>
    localStorage.removeItem(key)
  );
} catch {
  // Storage is unavailable: nothing to clean up
}

/**
 * Saves authenticated session credentials for this tab.
 * 
 * @param {object} params
 * @param {string} [params.token] - JWT / Auth Bearer token
 * @param {object} [params.user] - Admin user object
 * @param {number|string} [params.adminId] - Admin identifier
 */
export function saveAuthSession({ token, user, adminId } = {}) {
  try {
    if (token) {
      sessionStorage.setItem(STORAGE_TOKEN_KEY, token);
    }
    if (user) {
      sessionStorage.setItem(STORAGE_USER_KEY, JSON.stringify(user));
    }
    if (adminId !== undefined && adminId !== null) {
      sessionStorage.setItem(STORAGE_ADMIN_ID_KEY, String(adminId));
    }

    // Notify listeners in the current tab
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('ignito_session_change'));
    }
  } catch (err) {
    console.error('Error saving auth session:', err);
  }
}

/**
 * Clears all authenticated session data from session storage.
 */
export function clearAuthSession() {
  try {
    sessionStorage.removeItem(STORAGE_TOKEN_KEY);
    sessionStorage.removeItem(STORAGE_USER_KEY);
    sessionStorage.removeItem(STORAGE_ADMIN_ID_KEY);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('ignito_session_change'));
    }
  } catch (err) {
    console.error('Error clearing auth session:', err);
  }
}

/**
 * True when `token` is a JWT (not the legacy `kaizen_auth_<timestamp>` placeholder)
 * Its `exp` claim is deliberately not checked, so the session never ends on its own.
 * @param {string|null} token
 * @returns {boolean}
 */
export function isUsableAccessToken(token) {
  if (typeof token !== 'string') return false;
  return token.trim().split('.').length === 3 && !token.startsWith('kaizen_auth_');
}

/**
 * True when a login is saved but it holds no usable JWT (e.g. a legacy placeholder).
 * @returns {boolean}
 */
export function isSessionExpired() {
  try {
    const token = sessionStorage.getItem(STORAGE_TOKEN_KEY);
    const user = sessionStorage.getItem(STORAGE_USER_KEY);

    // If there is no active token or user, session isn't expired; it simply doesn't exist
    if (!token && !user) {
      return false;
    }

    return !isUsableAccessToken(token);
  } catch {
    return false;
  }
}

/**
 * Verifies whether the admin has an active, non-expired authenticated session.
 * Automatically clears expired sessions and returns false.
 * @returns {boolean}
 */
export function isAuthenticated() {
  try {
    const token = sessionStorage.getItem(STORAGE_TOKEN_KEY);
    const user = sessionStorage.getItem(STORAGE_USER_KEY);

    if (!token && !user) {
      return false;
    }

    if (isSessionExpired()) {
      clearAuthSession();
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Gets currently logged in user session from sessionStorage if available.
 */
export function getSavedUserSession() {
  try {
    if (isSessionExpired()) {
      clearAuthSession();
      return null;
    }
    const raw = sessionStorage.getItem(STORAGE_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Gets normalized admin profile data from saved session.
 */
export function getAdminProfile() {
  const user = getSavedUserSession();
  const firstName = user?.firstName || (user?.fullName ? user.fullName.split(' ')[0] : 'Admin');
  const lastName = user?.lastName || (user?.fullName && user.fullName.split(' ').length > 1 ? user.fullName.split(' ').slice(1).join(' ') : '');
  return {
    adminId: user?.adminId || user?.id || 1,
    firstName: firstName || 'Admin',
    lastName: lastName || '',
    fullName: user?.fullName || `${firstName} ${lastName}`.trim() || 'Admin User',
    emailId: user?.emailId || user?.email ,
    mobileNumber: user?.mobileNumber || '',
    profileImage: user?.profileImage || user?.avatar || '',
    adminRoleName: user?.adminRoleName || user?.role || 'Super Administrator',
    dashboardPath: user?.dashboardPath || '/',
    adminDashboardId: user?.adminDashboardId || 1,
    adminPermissionsList: user?.adminPermissionsList || []
  };
}

/**
 * Gets currently logged in admin ID from sessionStorage.
 */
export function getSavedAdminId() {
  try {
    if (isSessionExpired()) {
      clearAuthSession();
      return 1;
    }
    const adminId = sessionStorage.getItem(STORAGE_ADMIN_ID_KEY);
    return adminId ? Number(adminId) : 1;
  } catch {
    return 1;
  }
}

export default {
  saveAuthSession,
  clearAuthSession,
  isSessionExpired,
  isAuthenticated,
  getSavedUserSession,
  getAdminProfile,
  getSavedAdminId
};
