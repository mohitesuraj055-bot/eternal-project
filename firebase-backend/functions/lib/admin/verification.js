"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reviewVerification = exports.listVerifications = exports.listAdminUserProfiles = void 0;
exports.handleListAdminUserProfiles = handleListAdminUserProfiles;
exports.handleListVerifications = handleListVerifications;
exports.handleReviewVerification = handleReviewVerification;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const mongoRepository_1 = require("../db/mongoRepository");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
const MODERATION_ROLES = new Set(['super_admin', 'moderator']);
async function assertAuthorizedAdminReader(uid, claims) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    if (claims?.admin !== true) {
        throw new https_1.HttpsError('permission-denied', 'Administrator privileges required.');
    }
    const adminSnap = await firebaseAdmin_1.db.collection('adminUsers').doc(uid).get();
    const adminData = adminSnap.data();
    if (!adminSnap.exists || adminData?.isActive !== true) {
        throw new https_1.HttpsError('permission-denied', 'Active administrator record required.');
    }
    return {
        uid,
        role: typeof adminData.role === 'string' ? adminData.role : 'support',
    };
}
/**
 * Lists user profiles for the Admin Dashboard (Week 3 initial profile inspection).
 */
async function handleListAdminUserProfiles(uid, claims) {
    await assertAuthorizedAdminReader(uid, claims);
    const snapshot = await firebaseAdmin_1.db.collection('users').orderBy('createdAt', 'desc').limit(50).get();
    const users = snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
            uid: docSnap.id,
            fullName: typeof data.fullName === 'string'
                ? data.fullName
                : typeof data.displayName === 'string'
                    ? data.displayName
                    : '',
            displayName: typeof data.displayName === 'string' ? data.displayName : '',
            firstName: typeof data.firstName === 'string' ? data.firstName : '',
            dobIso: typeof data.dobIso === 'string' ? data.dobIso : null,
            gender: typeof data.gender === 'string' ? data.gender : '',
            age: typeof data.age === 'number' ? data.age : null,
            bio: typeof data.bio === 'string' ? data.bio : '',
            interests: Array.isArray(data.interests) ? data.interests : [],
            hobbies: Array.isArray(data.hobbies) ? data.hobbies : [],
            lifestyle: data.lifestyle ?? {},
            location: data.location ?? { city: '', country: '' },
            photos: Array.isArray(data.photos) ? data.photos : [],
            profileCompletion: typeof data.profileCompletion === 'number' ? data.profileCompletion : 0,
            isVerified: data.isVerified === true,
            verificationStatus: typeof data.verificationStatus === 'string' ? data.verificationStatus : 'unsubmitted',
            selfieVerification: data.selfieVerification ?? null,
            accountStatus: typeof data.accountStatus === 'string' ? data.accountStatus : 'active',
        };
    });
    return { users };
}
exports.listAdminUserProfiles = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleListAdminUserProfiles(request.auth?.uid, request.auth?.token));
/**
 * Lists verification submissions for authorized moderation roles (super_admin, moderator).
 */
async function handleListVerifications(uid, claims, data) {
    const admin = await assertAuthorizedAdminReader(uid, claims);
    if (!MODERATION_ROLES.has(admin.role)) {
        throw new https_1.HttpsError('permission-denied', 'Only moderators and super admins can access verification queues.');
    }
    const statusFilter = data && typeof data === 'object' && typeof data.status === 'string'
        ? data.status
        : 'pending';
    const query = statusFilter === 'all'
        ? firebaseAdmin_1.db.collection('verifications').orderBy('submittedAt', 'desc').limit(50)
        : firebaseAdmin_1.db
            .collection('verifications')
            .where('status', '==', statusFilter)
            .orderBy('submittedAt', 'desc')
            .limit(50);
    const snapshot = await query.get();
    const verifications = snapshot.docs.map((docSnap) => {
        const item = docSnap.data();
        return {
            verificationId: docSnap.id,
            userId: String(item.userId ?? ''),
            userDisplayName: String(item.userDisplayName ?? ''),
            type: String(item.type ?? 'selfie_pose'),
            mediaKind: typeof item.mediaKind === 'string' ? item.mediaKind : 'image',
            contentType: typeof item.contentType === 'string' ? item.contentType : 'image/jpeg',
            durationSeconds: typeof item.durationSeconds === 'number' ? item.durationSeconds : null,
            url: typeof item.url === 'string' ? item.url : null,
            thumbnailUrl: typeof item.thumbnailUrl === 'string' ? item.thumbnailUrl : null,
            storagePath: String(item.storagePath ?? ''),
            status: String(item.status ?? 'pending'),
            reviewedBy: item.reviewedBy ?? null,
            rejectionReason: item.rejectionReason ?? null,
            submittedAt: item.submittedAt?.toDate?.()?.toISOString?.() ?? null,
            reviewedAt: item.reviewedAt?.toDate?.()?.toISOString?.() ?? null,
        };
    });
    return { verifications };
}
exports.listVerifications = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleListVerifications(request.auth?.uid, request.auth?.token, request.data));
/**
 * Approves or rejects a verification request.
 * Strictly restricted to active moderators and super_admins.
 */
async function handleReviewVerification(uid, claims, data) {
    const admin = await assertAuthorizedAdminReader(uid, claims);
    if (!MODERATION_ROLES.has(admin.role)) {
        throw new https_1.HttpsError('permission-denied', 'Only authorized moderators and super admins can approve or reject verifications.');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Verification review payload must be an object.');
    }
    const payload = data;
    const verificationId = typeof payload.verificationId === 'string' ? payload.verificationId.trim() : '';
    const decision = payload.decision;
    const rejectionReason = typeof payload.rejectionReason === 'string' ? payload.rejectionReason.trim() : '';
    if (!verificationId) {
        throw new https_1.HttpsError('invalid-argument', 'verificationId is required.');
    }
    if (decision !== 'approved' && decision !== 'rejected') {
        throw new https_1.HttpsError('invalid-argument', 'Decision must be "approved" or "rejected".');
    }
    if (decision === 'rejected' && rejectionReason.length < 5) {
        throw new https_1.HttpsError('invalid-argument', 'A rejection reason (at least 5 characters) is required when rejecting.');
    }
    const verificationRef = firebaseAdmin_1.db.collection('verifications').doc(verificationId);
    const auditRef = firebaseAdmin_1.db.collection('adminLogs').doc();
    const result = await firebaseAdmin_1.db.runTransaction(async (tx) => {
        const verSnap = await tx.get(verificationRef);
        if (!verSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Verification request not found.');
        }
        const verData = verSnap.data() ?? {};
        if (verData.status !== 'pending') {
            throw new https_1.HttpsError('failed-precondition', 'Only pending verifications can be reviewed.');
        }
        const targetUserId = String(verData.userId ?? '');
        if (!targetUserId) {
            throw new https_1.HttpsError('internal', 'Verification record is missing userId.');
        }
        const userRef = firebaseAdmin_1.db.collection('users').doc(targetUserId);
        const now = firestore_1.FieldValue.serverTimestamp();
        const resolvedReason = decision === 'rejected' ? rejectionReason : null;
        tx.update(verificationRef, {
            status: decision,
            reviewedBy: admin.uid,
            reviewedAt: now,
            rejectionReason: resolvedReason,
        });
        tx.update(userRef, {
            isVerified: decision === 'approved',
            verificationStatus: decision,
            verificationRejectionReason: resolvedReason,
            'selfieVerification.status': decision,
            updatedAt: now,
        });
        tx.set(auditRef, {
            logId: auditRef.id,
            adminId: admin.uid,
            action: `verification.${decision}`,
            targetCollection: 'verifications',
            targetId: verificationId,
            metadata: {
                targetUserId,
                decision,
                rejectionReason: resolvedReason,
            },
            createdAt: now,
        });
        return {
            verificationId,
            status: decision,
            targetUserId,
            verData,
            resolvedReason,
        };
    });
    await Promise.all([
        (0, mongoRepository_1.syncUserFieldsToMongo)(result.targetUserId, {
            isVerified: result.status === 'approved',
            verificationStatus: result.status,
            verificationRejectionReason: result.resolvedReason,
            'selfieVerification.status': result.status,
        }),
        (0, mongoRepository_1.syncVerificationToMongo)({
            verificationId: result.verificationId,
            uid: result.targetUserId,
            userDisplayName: String(result.verData.userDisplayName ?? ''),
            type: String(result.verData.type ?? 'selfie_pose'),
            mediaKind: typeof result.verData.mediaKind === 'string' ? result.verData.mediaKind : 'image',
            durationSeconds: typeof result.verData.durationSeconds === 'number'
                ? result.verData.durationSeconds
                : null,
            storagePath: String(result.verData.storagePath ?? ''),
            url: typeof result.verData.url === 'string' ? result.verData.url : null,
            videoUrl: typeof result.verData.videoUrl === 'string' ? result.verData.videoUrl : null,
            thumbnailUrl: typeof result.verData.thumbnailUrl === 'string' ? result.verData.thumbnailUrl : null,
            contentType: String(result.verData.contentType ?? 'image/jpeg'),
            sizeBytes: Number(result.verData.sizeBytes ?? 0),
            status: result.status,
            reviewedBy: admin.uid,
            rejectionReason: result.resolvedReason,
        }),
    ]);
    return {
        verificationId: result.verificationId,
        status: result.status,
        targetUserId: result.targetUserId,
    };
}
exports.reviewVerification = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleReviewVerification(request.auth?.uid, request.auth?.token, request.data));
//# sourceMappingURL=verification.js.map