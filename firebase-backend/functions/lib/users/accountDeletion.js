"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminDeleteUser = exports.requestAccountDeletion = void 0;
exports.executeServerAccountDeletion = executeServerAccountDeletion;
exports.handleRequestAccountDeletion = handleRequestAccountDeletion;
exports.handleAdminDeleteUser = handleAdminDeleteUser;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const mongoRepository_1 = require("../db/mongoRepository");
const authGuards_1 = require("../utils/authGuards");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
/**
 * Performs trusted server-side account deletion and cleanup across Firestore, Storage, and Firebase Auth,
 * retaining only minimal anonymized compliance audit metadata.
 */
async function executeServerAccountDeletion(targetUid, initiatedBy, reason) {
    const userRef = firebaseAdmin_1.db.collection('users').doc(targetUid);
    const userSnap = await userRef.get();
    const phoneNumber = typeof userSnap.data()?.phoneNumber === 'string' ? userSnap.data().phoneNumber : null;
    const batch = firebaseAdmin_1.db.batch();
    batch.delete(userRef);
    batch.delete(firebaseAdmin_1.db.collection('userPreferences').doc(targetUid));
    batch.delete(firebaseAdmin_1.db.collection('userLocations').doc(targetUid));
    batch.delete(firebaseAdmin_1.db.collection('userDevices').doc(targetUid));
    if (phoneNumber) {
        batch.delete(firebaseAdmin_1.db.collection('phoneRegistrations').doc(encodeURIComponent(phoneNumber)));
    }
    const deletionReqRef = firebaseAdmin_1.db.collection('deletionRequests').doc(targetUid);
    batch.set(deletionReqRef, {
        uid: targetUid,
        status: 'completed',
        initiatedBy,
        reason,
        completedAt: firestore_1.FieldValue.serverTimestamp(),
    }, { merge: true });
    const auditRef = firebaseAdmin_1.db.collection('adminLogs').doc();
    batch.set(auditRef, {
        logId: auditRef.id,
        adminId: initiatedBy,
        action: 'account.deleted',
        targetCollection: 'users',
        targetId: targetUid,
        metadata: { reason },
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    });
    await batch.commit();
    await (0, mongoRepository_1.syncAccountDeletionToMongo)({
        uid: targetUid,
        initiatedBy,
        reason,
        logId: auditRef.id,
    });
    // Clean up user profile & verification files in Firebase Storage
    try {
        const bucket = firebaseAdmin_1.storage.bucket();
        await Promise.all([
            bucket.deleteFiles({ prefix: `users/${targetUid}/` }),
            bucket.deleteFiles({ prefix: `verifications/${targetUid}/` }),
        ]);
    }
    catch (err) {
        console.warn('[AccountDeletion] Storage cleanup warning:', err);
    }
    // Delete Firebase Auth account
    try {
        await firebaseAdmin_1.auth.deleteUser(targetUid);
    }
    catch (err) {
        console.warn('[AccountDeletion] Auth deleteUser warning:', err);
    }
    return { deleted: true, uid: targetUid };
}
/**
 * Allows an authenticated user to delete their own account through the server-side workflow.
 */
async function handleRequestAccountDeletion(uid, data) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    const payload = data && typeof data === 'object'
        ? data
        : {};
    const confirmText = typeof payload.confirmText === 'string' ? payload.confirmText.trim() : '';
    const reason = typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 300) : 'user_requested';
    if (confirmText !== 'DELETE') {
        throw new https_1.HttpsError('invalid-argument', 'Type DELETE to confirm account deletion.');
    }
    return executeServerAccountDeletion(uid, uid, reason || 'user_requested');
}
exports.requestAccountDeletion = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleRequestAccountDeletion(request.auth?.uid, request.data));
/**
 * Allows a Super Admin to execute an account deletion request from the Admin Dashboard.
 */
async function handleAdminDeleteUser(callerUid, claims, data) {
    const admin = await (0, authGuards_1.assertAdminRole)(callerUid, claims, ['super_admin']);
    const payload = data && typeof data === 'object' ? data : {};
    const targetUid = typeof payload.targetUid === 'string' ? payload.targetUid.trim() : '';
    const reason = typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 300) : 'admin_deleted';
    if (!targetUid) {
        throw new https_1.HttpsError('invalid-argument', 'targetUid is required.');
    }
    return executeServerAccountDeletion(targetUid, admin.uid, reason);
}
exports.adminDeleteUser = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminDeleteUser(request.auth?.uid, request.auth?.token, request.data));
//# sourceMappingURL=accountDeletion.js.map