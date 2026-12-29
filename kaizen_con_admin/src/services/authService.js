/**
 * AUTHENTICATION SERVICE
 * Integrates Login UI with Kaizen Con Admin Login API (ApiPath.js)
 * The session lasts until the admin signs out or closes the tab (see sessionManager.js).
 */

import { adminLogin as callAdminLoginApi, extractAccessToken } from '../api/ApiPath';
import {
  saveAuthSession,
  clearAuthSession,
  isAuthenticated as checkIsAuthenticated,
  getSavedUserSession as checkSavedUserSession,
  getAdminProfile as checkAdminProfile,
  getSavedAdminId as checkSavedAdminId,
  isSessionExpired as checkSessionExpired,
  LOGOUT_CHANNEL
} from './sessionManager';

// Re-export session management utilities and constants
export {
  saveAuthSession,
  clearAuthSession
};

/**
 * Checks if a login is saved without a usable JWT.
 * @returns {boolean}
 */
export function isSessionExpired() {
  return checkSessionExpired();
}

/**
 * Authenticates admin against Kaizen Con Admin Login API (/api/admin_login).
 * 
 * @param {string} emailOrUsername - Admin email or username
 * @param {string} password - Admin password
 * @returns {Promise<object>} Result Object `{ success, user, token, adminId, message, error }`
 */
export async function validateAdminCredential(emailOrUsername, password) {
  try {
    const data = await callAdminLoginApi(emailOrUsername, password);

    // Extract details from backend response: { code: 200, message: "...", results: [...] }
    const adminRecord =
      Array.isArray(data?.results) && data.results.length > 0
        ? data.results[0]
        : (data?.results || data?.user || {});

    const token = extractAccessToken(data) || extractAccessToken(adminRecord);
    if (!token) {
      throw new Error('Login did not return an access token. Please try again.');
    }

    const adminUser = {
      id: adminRecord?.id || adminRecord?.admin_id || 1,
      adminId: adminRecord?.admin_id || adminRecord?.id || 1,
      firstName: adminRecord?.first_name || adminRecord?.firstName || 'Kaizen',
      lastName: adminRecord?.last_name || adminRecord?.lastName || 'Admin',
      fullName:
        adminRecord?.full_name ||
        (adminRecord?.first_name ? `${adminRecord.first_name} ${adminRecord.last_name || ''}`.trim() : 'Kaizen Administrator'),
      email: adminRecord?.email || emailOrUsername,
      role: adminRecord?.role || adminRecord?.admin_role || 'Super Administrator',
      profileImage: adminRecord?.profile_image || adminRecord?.avatar || '',
      access_token: token,
    };

    // Save the session for this tab
    saveAuthSession({
      token,
      user: adminUser,
      adminId: adminUser.id,
    });

    return {
      success: true,
      message: data?.message || 'Login successful',
      user: adminUser,
      token,
      adminId: adminUser.id,
      data,
    };
  } catch (error) {
    console.error('Login error in validateAdminCredential:', error);
    return {
      success: false,
      message: error.message || 'Invalid email or password.',
      error,
    };
  }
}

/**
 * Direct alias for login
 */
export async function loginUser(email, password) {
  return validateAdminCredential(email, password);
}

/**
 * Logs out user in this tab and in any other open admin tab.
 */
export function logoutUser() {
  clearAuthSession();
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(LOGOUT_CHANNEL);
    channel.postMessage('logout');
    channel.close();
  }
}

/**
 * Checks if admin has an active authenticated session.
 * @returns {boolean} True if authenticated and session is fresh, false otherwise.
 */
export function isAuthenticated() {
  return checkIsAuthenticated();
}

/**
 * Gets currently logged in user session from sessionStorage if available.
 */
export function getSavedUserSession() {
  return checkSavedUserSession();
}

/**
 * Gets normalized admin profile data from saved session.
 */
export function getAdminProfile() {
  return checkAdminProfile();
}

/**
 * Gets currently logged in admin ID from sessionStorage.
 */
export function getSavedAdminId() {
  return checkSavedAdminId();
}

export default {
  validateAdminCredential,
  loginUser,
  logoutUser,
  isAuthenticated,
  isSessionExpired,
  getSavedUserSession,
  getAdminProfile,
  getSavedAdminId,
  saveAuthSession,
  clearAuthSession
};
