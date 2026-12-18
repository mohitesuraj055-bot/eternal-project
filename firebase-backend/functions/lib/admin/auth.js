"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.devEnsureLocalAdmin = exports.assignAdminRole = exports.verifyAdminSession = exports.DEV_ADMIN_PASSWORD = exports.DEV_ADMIN_EMAIL = void 0;
exports.handleVerifyAdminSession = handleVerifyAdminSession;
exports.handleAssignAdminRole = handleAssignAdminRole;
exports.handleDevEnsureLocalAdmin = handleDevEnsureLocalAdmin;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
const VALID_ADMIN_ROLES = ['super_admin', 'moderator', 'support', 'analyst'];
exports.DEV_ADMIN_EMAIL = 'admin@eternal.local';
exports.DEV_ADMIN_PASSWORD = 'Admin@12345';
/**
 * Server-controlled admin session verification.
 * Requires both a verified `admin === true` custom claim and an active adminUsers record.
 */
async function handleVerifyAdminSession(uid, tokenClaims) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    if (tokenClaims?.admin !== true) {
        throw new https_1.HttpsError('permission-denied', 'Access denied. Administrator privileges are required.');
    }
    const adminRef = firebaseAdmin_1.db.collection('adminUsers').doc(uid);
    const snapshot = await adminRef.get();
    if (!snapshot.exists) {
        throw new https_1.HttpsError('permission-denied', 'Access denied. Administrator record not found.');
    }
    const data = snapshot.data() ?? {};
    if (data.isActive !== true) {
        throw new https_1.HttpsError('permission-denied', 'Access denied. Administrator account is inactive.');
    }
    await adminRef.update({
        lastLoginAt: firestore_1.FieldValue.serverTimestamp(),
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    });
    const role = VALID_ADMIN_ROLES.includes(data.role)
        ? data.role
        : 'moderator';
    return {
        uid,
        email: typeof data.email === 'string' ? data.email : '',
        displayName: typeof data.displayName === 'string' ? data.displayName : 'Administrator',
        role,
        permissions: Array.isArray(data.permissions) ? data.permissions : [],
        isActive: true,
    };
}
exports.verifyAdminSession = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
    return handleVerifyAdminSession(request.auth?.uid, request.auth?.token);
});
/**
 * Server-controlled admin role assignment.
 * Only an existing active super_admin can grant or update admin roles.
 */
async function handleAssignAdminRole(callerUid, callerClaims, data) {
    if (!callerUid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    if (callerClaims?.admin !== true) {
        throw new https_1.HttpsError('permission-denied', 'Only authorized super admins can assign roles.');
    }
    const callerSnap = await firebaseAdmin_1.db.collection('adminUsers').doc(callerUid).get();
    const callerData = callerSnap.data();
    if (!callerSnap.exists || callerData?.isActive !== true || callerData?.role !== 'super_admin') {
        throw new https_1.HttpsError('permission-denied', 'Only an active super_admin can assign administrator roles.');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Role assignment payload must be an object.');
    }
    const payload = data;
    const targetUid = typeof payload.targetUid === 'string' ? payload.targetUid.trim() : '';
    const role = typeof payload.role === 'string' ? payload.role.trim() : '';
    const isActive = typeof payload.isActive === 'boolean' ? payload.isActive : true;
    if (!targetUid) {
        throw new https_1.HttpsError('invalid-argument', 'targetUid is required.');
    }
    if (!VALID_ADMIN_ROLES.includes(role)) {
        throw new https_1.HttpsError('invalid-argument', `role must be one of: ${VALID_ADMIN_ROLES.join(', ')}.`);
    }
    const targetUser = await firebaseAdmin_1.auth.getUser(targetUid);
    const existingClaims = targetUser.customClaims ?? {};
    await firebaseAdmin_1.auth.setCustomUserClaims(targetUid, {
        ...existingClaims,
        admin: isActive,
        adminRole: isActive ? role : null,
    });
    const now = firestore_1.FieldValue.serverTimestamp();
    await firebaseAdmin_1.db.collection('adminUsers').doc(targetUid).set({
        uid: targetUid,
        email: targetUser.email ?? '',
        displayName: targetUser.displayName ?? 'Administrator',
        role,
        isActive,
        updatedAt: now,
        createdAt: now,
    }, { merge: true });
    await firebaseAdmin_1.db.collection('adminLogs').add({
        adminId: callerUid,
        action: 'admin.role_assigned',
        targetCollection: 'adminUsers',
        targetId: targetUid,
        metadata: { role, isActive },
        createdAt: now,
    });
    return { uid: targetUid, role, isActive };
}
exports.assignAdminRole = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
    return handleAssignAdminRole(request.auth?.uid, request.auth?.token, request.data);
});
/**
 * Local Firebase Emulator helper that ensures the hardcoded Super Admin account
 * (`admin@eternal.local` / `Admin@12345`) exists with valid password, custom claims,
 * and active `adminUsers` record so admin login works even after an emulator restart.
 */
async function handleDevEnsureLocalAdmin(data) {
    const isEmulator = process.env.FUNCTIONS_EMULATOR === 'true' ||
        Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST);
    if (!isEmulator) {
        throw new https_1.HttpsError('failed-precondition', 'Development admin provisioning is only enabled in local Firebase Emulator mode.');
    }
    const payload = data && typeof data === 'object' && !Array.isArray(data)
        ? data
        : {};
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    const password = typeof payload.password === 'string' ? payload.password : '';
    if (email !== exports.DEV_ADMIN_EMAIL || password !== exports.DEV_ADMIN_PASSWORD) {
        throw new https_1.HttpsError('permission-denied', 'Invalid development administrator credentials.');
    }
    let userRecord;
    try {
        userRecord = await firebaseAdmin_1.auth.getUserByEmail(exports.DEV_ADMIN_EMAIL);
        userRecord = await firebaseAdmin_1.auth.updateUser(userRecord.uid, {
            password: exports.DEV_ADMIN_PASSWORD,
            displayName: 'Super Admin',
            emailVerified: true,
        });
    }
    catch {
        userRecord = await firebaseAdmin_1.auth.createUser({
            email: exports.DEV_ADMIN_EMAIL,
            password: exports.DEV_ADMIN_PASSWORD,
            displayName: 'Super Admin',
            emailVerified: true,
        });
    }
    await firebaseAdmin_1.auth.setCustomUserClaims(userRecord.uid, {
        admin: true,
        adminRole: 'super_admin',
    });
    const now = firestore_1.FieldValue.serverTimestamp();
    await firebaseAdmin_1.db.collection('adminUsers').doc(userRecord.uid).set({
        uid: userRecord.uid,
        email: exports.DEV_ADMIN_EMAIL,
        displayName: 'Super Admin',
        role: 'super_admin',
        permissions: ['*'],
        isActive: true,
        updatedAt: now,
        createdAt: now,
    }, { merge: true });
    return { provisioned: true, uid: userRecord.uid, email: exports.DEV_ADMIN_EMAIL };
}
exports.devEnsureLocalAdmin = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleDevEnsureLocalAdmin(request.data));
//# sourceMappingURL=auth.js.map