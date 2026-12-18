"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ADMIN_ROLES = void 0;
exports.assertActiveAuthenticatedUser = assertActiveAuthenticatedUser;
exports.assertAdminRole = assertAdminRole;
exports.isPairBlocked = isPairBlocked;
exports.getUtcDateKey = getUtcDateKey;
exports.buildMatchId = buildMatchId;
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
exports.ADMIN_ROLES = ['super_admin', 'moderator', 'support', 'analyst'];
/**
 * Verifies the caller is authenticated and their account is active (not suspended, banned, or deleted).
 */
async function assertActiveAuthenticatedUser(uid) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    const snap = await firebaseAdmin_1.db.collection('users').doc(uid).get();
    if (!snap.exists) {
        throw new https_1.HttpsError('failed-precondition', 'Complete user registration first.');
    }
    const data = snap.data() ?? {};
    const accountStatus = String(data.accountStatus ?? 'active');
    if (accountStatus === 'suspended') {
        throw new https_1.HttpsError('permission-denied', 'Your account is currently suspended. Contact support for assistance.');
    }
    if (accountStatus === 'banned') {
        throw new https_1.HttpsError('permission-denied', 'Your account has been permanently banned for violating community guidelines.');
    }
    if (accountStatus === 'deleted') {
        throw new https_1.HttpsError('permission-denied', 'This account is no longer active.');
    }
    if (accountStatus !== 'active') {
        throw new https_1.HttpsError('permission-denied', 'Account is restricted.');
    }
    const subRaw = String(data.subscriptionStatus ?? 'free');
    const subscriptionStatus = subRaw === 'lite' || subRaw === 'plus' || subRaw === 'gold' ? subRaw : 'free';
    return { uid, data, subscriptionStatus };
}
/**
 * Server-side RBAC check enforcing Firebase custom claim `admin === true`,
 * active `adminUsers/{uid}` record, and permitted role membership.
 */
async function assertAdminRole(uid, claims, allowedRoles = exports.ADMIN_ROLES) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    if (claims?.admin !== true) {
        throw new https_1.HttpsError('permission-denied', 'Administrator privileges are required.');
    }
    const snap = await firebaseAdmin_1.db.collection('adminUsers').doc(uid).get();
    const data = snap.data();
    if (!snap.exists || data?.isActive !== true) {
        throw new https_1.HttpsError('permission-denied', 'Active administrator record is required.');
    }
    const role = String(data.role ?? 'support');
    if (!allowedRoles.includes(role)) {
        throw new https_1.HttpsError('permission-denied', `Role "${role}" is not authorized for this action.`);
    }
    return {
        uid,
        role,
        email: typeof data.email === 'string' ? data.email : '',
        displayName: typeof data.displayName === 'string' ? data.displayName : 'Administrator',
        permissions: Array.isArray(data.permissions) ? data.permissions : [],
    };
}
/**
 * Returns true if either user has blocked the other.
 */
async function isPairBlocked(uidA, uidB) {
    const [ab, ba] = await Promise.all([
        firebaseAdmin_1.db.collection('blocks').doc(`${uidA}_${uidB}`).get(),
        firebaseAdmin_1.db.collection('blocks').doc(`${uidB}_${uidA}`).get(),
    ]);
    return ab.exists || ba.exists;
}
/**
 * Returns UTC date key YYYY-MM-DD for consistent daily quota boundaries.
 */
function getUtcDateKey(date = new Date()) {
    return date.toISOString().slice(0, 10);
}
/**
 * Produces deterministic match ID for any two distinct user IDs.
 */
function buildMatchId(uidA, uidB) {
    return uidA < uidB ? `${uidA}_${uidB}` : `${uidB}_${uidA}`;
}
//# sourceMappingURL=authGuards.js.map