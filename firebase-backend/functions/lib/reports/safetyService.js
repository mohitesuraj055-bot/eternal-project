"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.submitBanAppeal = exports.getMyModerationStatus = exports.getBlockedContacts = exports.unblockContactNumber = exports.blockContactNumbers = exports.submitReport = exports.getBlockedUsers = exports.unblockUser = exports.blockUser = exports.REPORT_CATEGORIES = void 0;
exports.handleBlockUser = handleBlockUser;
exports.handleUnblockUser = handleUnblockUser;
exports.handleGetBlockedUsers = handleGetBlockedUsers;
exports.handleSubmitReport = handleSubmitReport;
exports.handleBlockContactNumbers = handleBlockContactNumbers;
exports.handleUnblockContactNumber = handleUnblockContactNumber;
exports.handleGetBlockedContacts = handleGetBlockedContacts;
exports.handleGetMyModerationStatus = handleGetMyModerationStatus;
exports.handleSubmitBanAppeal = handleSubmitBanAppeal;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const mongoRepository_1 = require("../db/mongoRepository");
const authGuards_1 = require("../utils/authGuards");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
exports.REPORT_CATEGORIES = [
    'fake_profile',
    'inappropriate_photos',
    'harassment',
    'spam_scam',
    'underage',
    'other',
];
/**
 * Blocks a user, preventing discovery visibility, matching, and chat messaging.
 */
async function handleBlockUser(uid, data) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    const payload = data && typeof data === 'object' ? data : {};
    const targetUserId = typeof payload.targetUserId === 'string' ? payload.targetUserId.trim() : '';
    const reason = typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 200) : null;
    if (!targetUserId) {
        throw new https_1.HttpsError('invalid-argument', 'targetUserId is required.');
    }
    if (targetUserId === userCtx.uid) {
        throw new https_1.HttpsError('invalid-argument', 'You cannot block yourself.');
    }
    const blockRef = firebaseAdmin_1.db.collection('blocks').doc(`${userCtx.uid}_${targetUserId}`);
    const matchRef = firebaseAdmin_1.db.collection('matches').doc((0, authGuards_1.buildMatchId)(userCtx.uid, targetUserId));
    const now = firestore_1.FieldValue.serverTimestamp();
    await firebaseAdmin_1.db.runTransaction(async (tx) => {
        const matchSnap = await tx.get(matchRef);
        tx.set(blockRef, {
            blockId: blockRef.id,
            blockerId: userCtx.uid,
            blockedUserId: targetUserId,
            reason,
            createdAt: now,
        });
        if (matchSnap.exists) {
            tx.update(matchRef, {
                status: 'blocked',
                blockedBy: userCtx.uid,
                updatedAt: now,
            });
        }
    });
    await (0, mongoRepository_1.syncBlockToMongo)({
        blockId: blockRef.id,
        blockerId: userCtx.uid,
        blockedUserId: targetUserId,
        reason: reason ?? undefined,
    });
    return { blocked: true, targetUserId };
}
exports.blockUser = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleBlockUser(request.auth?.uid, request.data));
/**
 * Removes a user block initiated by the authenticated user.
 */
async function handleUnblockUser(uid, data) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    const targetUserId = data && typeof data === 'object' && typeof data.targetUserId === 'string'
        ? data.targetUserId.trim()
        : '';
    if (!targetUserId) {
        throw new https_1.HttpsError('invalid-argument', 'targetUserId is required.');
    }
    const blockRef = firebaseAdmin_1.db.collection('blocks').doc(`${userCtx.uid}_${targetUserId}`);
    const reverseBlockRef = firebaseAdmin_1.db.collection('blocks').doc(`${targetUserId}_${userCtx.uid}`);
    const matchRef = firebaseAdmin_1.db.collection('matches').doc((0, authGuards_1.buildMatchId)(userCtx.uid, targetUserId));
    await firebaseAdmin_1.db.runTransaction(async (tx) => {
        const [reverseSnap, matchSnap] = await Promise.all([
            tx.get(reverseBlockRef),
            tx.get(matchRef),
        ]);
        tx.delete(blockRef);
        if (matchSnap.exists && matchSnap.data()?.status === 'blocked' && !reverseSnap.exists) {
            tx.update(matchRef, {
                status: 'active',
                blockedBy: null,
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
        }
    });
    await (0, mongoRepository_1.syncBlockToMongo)({
        blockId: blockRef.id,
        blockerId: userCtx.uid,
        blockedUserId: targetUserId,
        removed: true,
    });
    return { unblocked: true, targetUserId };
}
exports.unblockUser = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleUnblockUser(request.auth?.uid, request.data));
/**
 * Lists users blocked by the authenticated user.
 */
async function handleGetBlockedUsers(uid) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    const snap = await firebaseAdmin_1.db.collection('blocks').where('blockerId', '==', userCtx.uid).get();
    const blockedUsers = [];
    for (const docSnap of snap.docs) {
        const b = docSnap.data();
        const targetId = String(b.blockedUserId ?? '');
        const userSnap = targetId ? await firebaseAdmin_1.db.collection('users').doc(targetId).get() : null;
        blockedUsers.push({
            blockId: docSnap.id,
            blockedUserId: targetId,
            displayName: String(userSnap?.data()?.displayName ?? userSnap?.data()?.firstName ?? 'Former Member'),
            createdAt: b.createdAt?.toDate?.()?.toISOString?.() ?? null,
        });
    }
    return { blockedUsers };
}
exports.getBlockedUsers = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleGetBlockedUsers(request.auth?.uid));
/**
 * Submits a safety report with category validation and duplicate-report rate limiting.
 */
async function handleSubmitReport(uid, data) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Report payload must be an object.');
    }
    const payload = data;
    const reportedUserId = typeof payload.reportedUserId === 'string' ? payload.reportedUserId.trim() : '';
    const category = payload.category;
    const details = typeof payload.details === 'string' ? payload.details.trim().slice(0, 1000) : '';
    const matchId = typeof payload.matchId === 'string' ? payload.matchId.trim() : null;
    const photoId = typeof payload.photoId === 'string' ? payload.photoId.trim() : null;
    if (!reportedUserId) {
        throw new https_1.HttpsError('invalid-argument', 'reportedUserId is required.');
    }
    if (reportedUserId === userCtx.uid) {
        throw new https_1.HttpsError('invalid-argument', 'You cannot report yourself.');
    }
    if (!exports.REPORT_CATEGORIES.includes(category)) {
        throw new https_1.HttpsError('invalid-argument', `Invalid report category. Allowed: ${exports.REPORT_CATEGORIES.join(', ')}.`);
    }
    // Prevent duplicate pending reports by the same reporter for the same target
    const existingSnap = await firebaseAdmin_1.db
        .collection('reports')
        .where('reporterId', '==', userCtx.uid)
        .where('reportedUserId', '==', reportedUserId)
        .where('status', 'in', ['pending', 'reviewing'])
        .limit(1)
        .get();
    if (!existingSnap.empty) {
        throw new https_1.HttpsError('already-exists', 'You already have an open report for this user under review.');
    }
    const reportRef = firebaseAdmin_1.db.collection('reports').doc();
    const now = firestore_1.FieldValue.serverTimestamp();
    await reportRef.set({
        reportId: reportRef.id,
        reporterId: userCtx.uid,
        reportedUserId,
        category,
        details,
        matchId,
        photoId,
        status: 'pending',
        reviewedBy: null,
        moderatorNotes: null,
        resolutionAction: null,
        createdAt: now,
        updatedAt: now,
    });
    await (0, mongoRepository_1.syncReportToMongo)({
        reportId: reportRef.id,
        reporterId: userCtx.uid,
        reportedUserId,
        category,
        details,
        matchId,
        status: 'pending',
    });
    // Safety screening escalation: automatically quarantine profiles with underage reports
    // or multiple reports from discovery recommendations until an admin reviews them.
    try {
        const targetReportsSnap = await firebaseAdmin_1.db
            .collection('reports')
            .where('reportedUserId', '==', reportedUserId)
            .limit(5)
            .get();
        const shouldFlag = category === 'underage' || targetReportsSnap.size >= 2;
        if (shouldFlag) {
            await firebaseAdmin_1.db.collection('users').doc(reportedUserId).update({
                safetyScreeningStatus: 'flagged',
                safetyRiskLevel: category === 'underage' ? 'high' : 'elevated',
                updatedAt: now,
            });
        }
    }
    catch {
        // Do not fail report creation if target doc does not exist
    }
    return { reportId: reportRef.id, status: 'pending' };
}
exports.submitReport = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleSubmitReport(request.auth?.uid, request.data));
const E164_CONTACT_REGEX = /^\+[1-9]\d{6,14}$/;
/**
 * Adds phone numbers (family, colleagues, exes) to the user's privacy pre-block list
 * so neither side appears in each other's Discovery feed.
 */
async function handleBlockContactNumbers(uid, data) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    const rawList = data && typeof data === 'object' && Array.isArray(data.phoneNumbers)
        ? data.phoneNumbers
        : [];
    const normalized = Array.from(new Set(rawList
        .filter((item) => typeof item === 'string')
        .map((item) => item.replace(/[\s()-]/g, '').trim())
        .filter((item) => E164_CONTACT_REGEX.test(item)))).slice(0, 50);
    if (normalized.length === 0) {
        throw new https_1.HttpsError('invalid-argument', 'Provide at least one valid phone number in international format (e.g. +919876543210).');
    }
    const existing = Array.isArray(userCtx.data.blockedPhoneNumbers)
        ? userCtx.data.blockedPhoneNumbers
        : [];
    const nextList = Array.from(new Set([...existing, ...normalized])).slice(0, 200);
    await firebaseAdmin_1.db.collection('users').doc(userCtx.uid).update({
        blockedPhoneNumbers: nextList,
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    });
    await (0, mongoRepository_1.syncUserFieldsToMongo)(userCtx.uid, { blockedPhoneNumbers: nextList });
    return { blockedPhoneNumbers: nextList };
}
exports.blockContactNumbers = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleBlockContactNumbers(request.auth?.uid, request.data));
async function handleUnblockContactNumber(uid, data) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    const rawPhone = data && typeof data === 'object' && typeof data.phoneNumber === 'string'
        ? data.phoneNumber.replace(/[\s()-]/g, '').trim()
        : '';
    if (!rawPhone) {
        throw new https_1.HttpsError('invalid-argument', 'phoneNumber is required.');
    }
    const existing = Array.isArray(userCtx.data.blockedPhoneNumbers)
        ? userCtx.data.blockedPhoneNumbers
        : [];
    const nextList = existing.filter((p) => p !== rawPhone);
    await firebaseAdmin_1.db.collection('users').doc(userCtx.uid).update({
        blockedPhoneNumbers: nextList,
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    });
    await (0, mongoRepository_1.syncUserFieldsToMongo)(userCtx.uid, { blockedPhoneNumbers: nextList });
    return { blockedPhoneNumbers: nextList };
}
exports.unblockContactNumber = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleUnblockContactNumber(request.auth?.uid, request.data));
async function handleGetBlockedContacts(uid) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    const blockedPhoneNumbers = Array.isArray(userCtx.data.blockedPhoneNumbers)
        ? userCtx.data.blockedPhoneNumbers
        : [];
    return { blockedPhoneNumbers };
}
exports.getBlockedContacts = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleGetBlockedContacts(request.auth?.uid));
/**
 * Returns transparent account status, moderation explanation, waitlist state, and latest appeal
 * even when an account is suspended or banned.
 */
async function handleGetMyModerationStatus(uid) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    const userSnap = await firebaseAdmin_1.db.collection('users').doc(uid).get();
    if (!userSnap.exists) {
        return {
            accountStatus: 'unregistered',
            moderationReason: null,
            waitlistStatus: 'active',
            latestAppeal: null,
        };
    }
    const userData = userSnap.data() ?? {};
    let latestAppeal = null;
    try {
        const appealSnap = await firebaseAdmin_1.db
            .collection('banAppeals')
            .where('userId', '==', uid)
            .orderBy('createdAt', 'desc')
            .limit(1)
            .get();
        if (!appealSnap.empty) {
            const a = appealSnap.docs[0].data();
            latestAppeal = {
                appealId: appealSnap.docs[0].id,
                status: String(a.status ?? 'pending'),
                appealReason: String(a.appealReason ?? ''),
                requestRefund: a.requestRefund === true,
                moderatorNotes: typeof a.moderatorNotes === 'string' ? a.moderatorNotes : null,
                createdAt: a.createdAt?.toDate?.()?.toISOString?.() ?? null,
            };
        }
    }
    catch {
        latestAppeal = null;
    }
    return {
        accountStatus: String(userData.accountStatus ?? 'active'),
        moderationReason: typeof userData.moderationReason === 'string' ? userData.moderationReason : null,
        waitlistStatus: String(userData.waitlistStatus ?? 'active'),
        latestAppeal,
    };
}
exports.getMyModerationStatus = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleGetMyModerationStatus(request.auth?.uid));
/**
 * Allows a suspended or banned user to submit a fair appeal and optional subscription refund request.
 */
async function handleSubmitBanAppeal(uid, data) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    const userSnap = await firebaseAdmin_1.db.collection('users').doc(uid).get();
    if (!userSnap.exists) {
        throw new https_1.HttpsError('not-found', 'User account not found.');
    }
    const userData = userSnap.data() ?? {};
    const accountStatus = String(userData.accountStatus ?? 'active');
    if (accountStatus !== 'suspended' && accountStatus !== 'banned') {
        throw new https_1.HttpsError('failed-precondition', 'Appeals are only available for suspended or banned accounts.');
    }
    const payload = data && typeof data === 'object' && !Array.isArray(data)
        ? data
        : {};
    const appealReason = typeof payload.appealReason === 'string' ? payload.appealReason.trim().slice(0, 1000) : '';
    const requestRefund = payload.requestRefund === true;
    if (appealReason.length < 10) {
        throw new https_1.HttpsError('invalid-argument', 'Please provide a clear appeal explanation (at least 10 characters).');
    }
    const pendingSnap = await firebaseAdmin_1.db
        .collection('banAppeals')
        .where('userId', '==', uid)
        .where('status', '==', 'pending')
        .limit(1)
        .get();
    if (!pendingSnap.empty) {
        throw new https_1.HttpsError('already-exists', 'You already have an appeal under review.');
    }
    const appealRef = firebaseAdmin_1.db.collection('banAppeals').doc();
    const now = firestore_1.FieldValue.serverTimestamp();
    await appealRef.set({
        appealId: appealRef.id,
        userId: uid,
        accountStatusAtAppeal: accountStatus,
        originalModerationReason: typeof userData.moderationReason === 'string' ? userData.moderationReason : null,
        appealReason,
        requestRefund,
        status: 'pending',
        reviewedBy: null,
        moderatorNotes: null,
        createdAt: now,
        updatedAt: now,
    });
    await (0, mongoRepository_1.syncBanAppealToMongo)({
        appealId: appealRef.id,
        uid,
        accountStatusAtAppeal: accountStatus,
        appealReason,
        requestRefund,
        status: 'pending',
    });
    return { appealId: appealRef.id, status: 'pending' };
}
exports.submitBanAppeal = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleSubmitBanAppeal(request.auth?.uid, request.data));
//# sourceMappingURL=safetyService.js.map