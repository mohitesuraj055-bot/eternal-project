"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminReviewBanAppeal = exports.adminListAppeals = exports.adminUpdateAppContent = exports.adminUpdateDiscoverySettings = exports.adminGetReportedConversation = exports.adminListMatches = exports.adminModeratePhoto = exports.adminModerateReport = exports.adminListReports = void 0;
exports.handleAdminListReports = handleAdminListReports;
exports.handleAdminModerateReport = handleAdminModerateReport;
exports.handleAdminModeratePhoto = handleAdminModeratePhoto;
exports.handleAdminListMatches = handleAdminListMatches;
exports.handleAdminGetReportedConversation = handleAdminGetReportedConversation;
exports.handleAdminUpdateDiscoverySettings = handleAdminUpdateDiscoverySettings;
exports.handleAdminUpdateAppContent = handleAdminUpdateAppContent;
exports.handleAdminListAppeals = handleAdminListAppeals;
exports.handleAdminReviewBanAppeal = handleAdminReviewBanAppeal;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const authGuards_1 = require("../utils/authGuards");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
/**
 * Lists safety reports for Moderators and Super Admins (Week 9).
 */
async function handleAdminListReports(uid, claims, data) {
    await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'moderator']);
    const statusFilter = data && typeof data === 'object' && typeof data.status === 'string'
        ? data.status
        : 'pending';
    const query = statusFilter === 'all'
        ? firebaseAdmin_1.db.collection('reports').orderBy('createdAt', 'desc').limit(100)
        : firebaseAdmin_1.db
            .collection('reports')
            .where('status', '==', statusFilter)
            .orderBy('createdAt', 'desc')
            .limit(100);
    const snap = await query.get();
    return {
        reports: snap.docs.map((d) => {
            const r = d.data();
            return {
                reportId: d.id,
                category: String(r.category ?? r.reason ?? 'other'),
                reporterId: String(r.reporterId ?? ''),
                reportedUserId: String(r.reportedUserId ?? ''),
                details: String(r.details ?? ''),
                matchId: r.matchId ?? null,
                photoId: r.photoId ?? null,
                status: String(r.status ?? 'pending'),
                reviewedBy: r.reviewedBy ?? null,
                moderatorNotes: r.moderatorNotes ?? null,
                resolutionAction: r.resolutionAction ?? null,
                createdAt: r.createdAt?.toDate?.()?.toISOString?.() ?? null,
            };
        }),
    };
}
exports.adminListReports = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminListReports(request.auth?.uid, request.auth?.token, request.data));
/**
 * Transitions a safety report and optionally applies warn/suspend/ban moderation action.
 */
async function handleAdminModerateReport(uid, claims, data) {
    const admin = await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'moderator']);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Moderation payload must be an object.');
    }
    const payload = data;
    const reportId = typeof payload.reportId === 'string' ? payload.reportId.trim() : '';
    const action = String(payload.action ?? '');
    const moderatorNotes = typeof payload.moderatorNotes === 'string' ? payload.moderatorNotes.trim().slice(0, 1000) : '';
    if (!reportId) {
        throw new https_1.HttpsError('invalid-argument', 'reportId is required.');
    }
    if (!['reviewing', 'warn', 'suspend', 'ban', 'resolve'].includes(action)) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid report moderation action.');
    }
    const reportRef = firebaseAdmin_1.db.collection('reports').doc(reportId);
    const logRef = firebaseAdmin_1.db.collection('adminLogs').doc();
    return firebaseAdmin_1.db.runTransaction(async (tx) => {
        const reportSnap = await tx.get(reportRef);
        if (!reportSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Report not found.');
        }
        const rData = reportSnap.data() ?? {};
        const targetUid = String(rData.reportedUserId ?? '');
        const nextReportStatus = action === 'reviewing' ? 'reviewing' : 'resolved';
        const now = firestore_1.FieldValue.serverTimestamp();
        tx.update(reportRef, {
            status: nextReportStatus,
            reviewedBy: admin.uid,
            moderatorNotes: moderatorNotes || rData.moderatorNotes || null,
            resolutionAction: action,
            updatedAt: now,
        });
        if (targetUid && (action === 'suspend' || action === 'ban')) {
            tx.update(firebaseAdmin_1.db.collection('users').doc(targetUid), {
                accountStatus: action === 'suspend' ? 'suspended' : 'banned',
                moderationReason: moderatorNotes || `Action from report ${reportId}`,
                updatedAt: now,
            });
        }
        tx.set(logRef, {
            logId: logRef.id,
            adminId: admin.uid,
            action: `report.${action}`,
            targetCollection: 'reports',
            targetId: reportId,
            metadata: { targetUid, nextReportStatus, moderatorNotes },
            createdAt: now,
        });
        return { reportId, status: nextReportStatus, action };
    });
}
exports.adminModerateReport = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminModerateReport(request.auth?.uid, request.auth?.token, request.data));
/**
 * Removes or flags a reported profile photo (Moderator / Super Admin only).
 */
async function handleAdminModeratePhoto(uid, claims, data) {
    const admin = await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'moderator']);
    const payload = data && typeof data === 'object'
        ? data
        : {};
    const targetUid = typeof payload.targetUid === 'string' ? payload.targetUid.trim() : '';
    const photoId = typeof payload.photoId === 'string' ? payload.photoId.trim() : '';
    const action = payload.action === 'remove' ? 'remove' : payload.action === 'approve' ? 'approve' : null;
    const reason = typeof payload.reason === 'string' ? payload.reason.trim() : '';
    if (!targetUid || !photoId || !action) {
        throw new https_1.HttpsError('invalid-argument', 'targetUid, photoId, and valid action are required.');
    }
    const userRef = firebaseAdmin_1.db.collection('users').doc(targetUid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
        throw new https_1.HttpsError('not-found', 'User not found.');
    }
    const currentPhotos = Array.isArray(userSnap.data()?.photos)
        ? userSnap.data().photos
        : [];
    const targetPhoto = currentPhotos.find((p) => p.id === photoId);
    if (!targetPhoto) {
        throw new https_1.HttpsError('not-found', 'Photo not found on user profile.');
    }
    const nextPhotos = action === 'remove'
        ? currentPhotos.filter((p) => p.id !== photoId).map((p, idx) => ({ ...p, order: idx }))
        : currentPhotos.map((p) => (p.id === photoId ? { ...p, moderationStatus: 'approved' } : p));
    const now = firestore_1.FieldValue.serverTimestamp();
    await userRef.update({
        photos: nextPhotos,
        photoModerationNotice: action === 'remove'
            ? reason || 'A profile photo was removed for violating community guidelines.'
            : null,
        updatedAt: now,
    });
    if (action === 'remove' && typeof targetPhoto.storagePath === 'string') {
        try {
            await firebaseAdmin_1.storage.bucket().file(targetPhoto.storagePath).delete({ ignoreNotFound: true });
        }
        catch (err) {
            console.warn('[PhotoModeration] Storage delete warning:', err);
        }
    }
    await firebaseAdmin_1.db.collection('adminLogs').add({
        adminId: admin.uid,
        action: `photo.${action}`,
        targetCollection: 'users',
        targetId: targetUid,
        metadata: { photoId, reason },
        createdAt: now,
    });
    return { targetUid, photoId, action };
}
exports.adminModeratePhoto = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminModeratePhoto(request.auth?.uid, request.auth?.token, request.data));
/**
 * Lists match records for Admin Matches Management (never exposes private messages).
 */
async function handleAdminListMatches(uid, claims, data) {
    await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'moderator', 'support']);
    const queryText = data && typeof data === 'object' && typeof data.query === 'string'
        ? data.query.trim().toLowerCase()
        : '';
    const snap = await firebaseAdmin_1.db.collection('matches').orderBy('createdAt', 'desc').limit(100).get();
    const matches = snap.docs
        .map((d) => {
        const m = d.data();
        return {
            matchId: d.id,
            participantIds: Array.isArray(m.participantIds) ? m.participantIds : [],
            status: String(m.status ?? 'active'),
            createdAt: m.createdAt?.toDate?.()?.toISOString?.() ?? null,
        };
    })
        .filter((m) => {
        if (!queryText)
            return true;
        return (m.matchId.toLowerCase().includes(queryText) ||
            m.participantIds.some((id) => id.toLowerCase().includes(queryText)));
    });
    return { matches };
}
exports.adminListMatches = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminListMatches(request.auth?.uid, request.auth?.token, request.data));
/**
 * Allows moderators/super_admin to inspect messages ONLY for a reported conversation (Week 6/9).
 */
async function handleAdminGetReportedConversation(uid, claims, data) {
    await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'moderator']);
    const reportId = data && typeof data === 'object' && typeof data.reportId === 'string'
        ? data.reportId.trim()
        : '';
    if (!reportId) {
        throw new https_1.HttpsError('invalid-argument', 'reportId is required.');
    }
    const reportSnap = await firebaseAdmin_1.db.collection('reports').doc(reportId).get();
    if (!reportSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Report not found.');
    }
    const matchId = reportSnap.data()?.matchId;
    if (typeof matchId !== 'string' || !matchId) {
        return { reportId, matchId: null, messages: [] };
    }
    const msgSnap = await firebaseAdmin_1.db
        .collection('messages')
        .where('matchId', '==', matchId)
        .orderBy('createdAt', 'desc')
        .limit(50)
        .get();
    return {
        reportId,
        matchId,
        messages: msgSnap.docs.map((d) => {
            const msg = d.data();
            return {
                messageId: d.id,
                senderId: String(msg.senderId ?? ''),
                body: String(msg.body ?? ''),
                createdAt: msg.createdAt?.toDate?.()?.toISOString?.() ?? null,
            };
        }),
    };
}
exports.adminGetReportedConversation = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminGetReportedConversation(request.auth?.uid, request.auth?.token, request.data));
/**
 * Reads & updates Discovery filter limits & daily like settings (Super Admin write only — Week 4/8).
 */
async function handleAdminUpdateDiscoverySettings(uid, claims, data) {
    const admin = await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin']);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Settings payload must be an object.');
    }
    const payload = data;
    const freeDailyLikeLimit = Number(payload.freeDailyLikeLimit ?? 20);
    const premiumDailyLikeLimit = Number(payload.premiumDailyLikeLimit ?? 200);
    const minAllowedAge = Number(payload.minAllowedAge ?? 18);
    const maxAllowedAge = Number(payload.maxAllowedAge ?? 100);
    const maxDistanceKm = Number(payload.maxDistanceKm ?? 500);
    const requireFaceVerification = payload.requireFaceVerification === true;
    const waitlistEnabled = payload.waitlistEnabled === true;
    if (freeDailyLikeLimit < 1 || premiumDailyLikeLimit < freeDailyLikeLimit) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid daily like limits.');
    }
    if (minAllowedAge < 18 || maxAllowedAge < minAllowedAge || maxDistanceKm < 1) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid discovery filter bounds.');
    }
    const now = firestore_1.FieldValue.serverTimestamp();
    await firebaseAdmin_1.db.collection('appSettings').doc('discovery').set({
        freeDailyLikeLimit,
        premiumDailyLikeLimit,
        minAllowedAge,
        maxAllowedAge,
        maxDistanceKm,
        requireFaceVerification,
        waitlistEnabled,
        updatedBy: admin.uid,
        updatedAt: now,
    }, { merge: true });
    await firebaseAdmin_1.db.collection('adminLogs').add({
        adminId: admin.uid,
        action: 'settings.discovery_updated',
        targetCollection: 'appSettings',
        targetId: 'discovery',
        metadata: {
            freeDailyLikeLimit,
            premiumDailyLikeLimit,
            minAllowedAge,
            maxAllowedAge,
            maxDistanceKm,
            requireFaceVerification,
            waitlistEnabled,
        },
        createdAt: now,
    });
    return { updated: true };
}
exports.adminUpdateDiscoverySettings = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminUpdateDiscoverySettings(request.auth?.uid, request.auth?.token, request.data));
/**
 * Reads & updates CMS content (interests, prompts, onboarding, terms, privacy, support) with versioning (Week 10).
 */
async function handleAdminUpdateAppContent(uid, claims, data) {
    const admin = await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin']);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Content payload must be an object.');
    }
    const payload = data;
    const now = firestore_1.FieldValue.serverTimestamp();
    const publicRef = firebaseAdmin_1.db.collection('appSettings').doc('public');
    const updateFields = {
        updatedBy: admin.uid,
        updatedAt: now,
        version: firestore_1.FieldValue.increment(1),
    };
    for (const key of [
        'interestCategories',
        'profilePrompts',
        'genderOptions',
        'onboardingSlides',
        'termsAndConditions',
        'privacyPolicy',
        'supportInfo',
        'headlineTagline',
        'maintenanceMode',
    ]) {
        if (key in payload) {
            updateFields[key] = payload[key];
        }
    }
    await publicRef.set(updateFields, { merge: true });
    await firebaseAdmin_1.db.collection('adminLogs').add({
        adminId: admin.uid,
        action: 'content.updated',
        targetCollection: 'appSettings',
        targetId: 'public',
        metadata: { keys: Object.keys(payload) },
        createdAt: now,
    });
    return { updated: true };
}
exports.adminUpdateAppContent = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminUpdateAppContent(request.auth?.uid, request.auth?.token, request.data));
/**
 * Lists user ban/suspension appeals for Moderators & Super Admins.
 */
async function handleAdminListAppeals(uid, claims, data) {
    await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'moderator']);
    const statusFilter = data && typeof data === 'object' && typeof data.status === 'string'
        ? data.status
        : 'pending';
    const query = statusFilter === 'all'
        ? firebaseAdmin_1.db.collection('banAppeals').orderBy('createdAt', 'desc').limit(100)
        : firebaseAdmin_1.db
            .collection('banAppeals')
            .where('status', '==', statusFilter)
            .orderBy('createdAt', 'desc')
            .limit(100);
    const snap = await query.get();
    return {
        appeals: snap.docs.map((d) => {
            const a = d.data();
            return {
                appealId: d.id,
                userId: String(a.userId ?? ''),
                accountStatusAtAppeal: String(a.accountStatusAtAppeal ?? 'suspended'),
                originalModerationReason: a.originalModerationReason ?? null,
                appealReason: String(a.appealReason ?? ''),
                requestRefund: a.requestRefund === true,
                status: String(a.status ?? 'pending'),
                reviewedBy: a.reviewedBy ?? null,
                moderatorNotes: a.moderatorNotes ?? null,
                createdAt: a.createdAt?.toDate?.()?.toISOString?.() ?? null,
            };
        }),
    };
}
exports.adminListAppeals = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminListAppeals(request.auth?.uid, request.auth?.token, request.data));
/**
 * Resolves a ban/suspension appeal with transparent written moderator notes.
 * Approving restores the user's account to active; rejecting retains restriction with notes.
 */
async function handleAdminReviewBanAppeal(uid, claims, data) {
    const admin = await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'moderator']);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Appeal review payload must be an object.');
    }
    const payload = data;
    const appealId = typeof payload.appealId === 'string' ? payload.appealId.trim() : '';
    const decision = String(payload.decision ?? '');
    const moderatorNotes = typeof payload.moderatorNotes === 'string' ? payload.moderatorNotes.trim().slice(0, 1000) : '';
    if (!appealId) {
        throw new https_1.HttpsError('invalid-argument', 'appealId is required.');
    }
    if (decision !== 'approve' && decision !== 'reject') {
        throw new https_1.HttpsError('invalid-argument', 'decision must be approve or reject.');
    }
    if (moderatorNotes.length < 3) {
        throw new https_1.HttpsError('invalid-argument', 'Written moderatorNotes are required so the user receives a clear explanation.');
    }
    const appealRef = firebaseAdmin_1.db.collection('banAppeals').doc(appealId);
    const logRef = firebaseAdmin_1.db.collection('adminLogs').doc();
    const notifRef = firebaseAdmin_1.db.collection('notifications').doc();
    return firebaseAdmin_1.db.runTransaction(async (tx) => {
        const appealSnap = await tx.get(appealRef);
        if (!appealSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Appeal not found.');
        }
        const aData = appealSnap.data() ?? {};
        const targetUid = String(aData.userId ?? '');
        const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
        const now = firestore_1.FieldValue.serverTimestamp();
        tx.update(appealRef, {
            status: nextStatus,
            reviewedBy: admin.uid,
            moderatorNotes,
            updatedAt: now,
        });
        if (targetUid && decision === 'approve') {
            tx.update(firebaseAdmin_1.db.collection('users').doc(targetUid), {
                accountStatus: 'active',
                moderationReason: null,
                safetyScreeningStatus: 'cleared',
                safetyRiskLevel: 'normal',
                updatedAt: now,
            });
        }
        if (targetUid) {
            tx.set(notifRef, {
                notificationId: notifRef.id,
                userId: targetUid,
                type: 'system',
                title: decision === 'approve' ? 'Account Appeal Approved' : 'Account Appeal Decision',
                body: moderatorNotes,
                data: { appealId, decision },
                isRead: false,
                readAt: null,
                createdAt: now,
            });
        }
        tx.set(logRef, {
            logId: logRef.id,
            adminId: admin.uid,
            action: `appeal.${decision}`,
            targetCollection: 'banAppeals',
            targetId: appealId,
            metadata: { targetUid, decision, moderatorNotes },
            createdAt: now,
        });
        return { appealId, status: nextStatus, decision };
    });
}
exports.adminReviewBanAppeal = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminReviewBanAppeal(request.auth?.uid, request.auth?.token, request.data));
//# sourceMappingURL=moderationAndContent.js.map