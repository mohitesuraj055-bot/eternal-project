"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listNotificationCampaigns = exports.sendAdminNotification = exports.removeDeviceToken = exports.registerDeviceToken = void 0;
exports.handleRegisterDeviceToken = handleRegisterDeviceToken;
exports.handleRemoveDeviceToken = handleRemoveDeviceToken;
exports.dispatchUserNotification = dispatchUserNotification;
exports.handleSendAdminNotification = handleSendAdminNotification;
exports.handleListNotificationCampaigns = handleListNotificationCampaigns;
const firestore_1 = require("firebase-admin/firestore");
const messaging_1 = require("firebase-admin/messaging");
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const authGuards_1 = require("../utils/authGuards");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
/**
 * Registers or refreshes an FCM device token privately for the authenticated user.
 */
async function handleRegisterDeviceToken(uid, data) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    const payload = data && typeof data === 'object' ? data : {};
    const token = typeof payload.token === 'string' ? payload.token.trim() : '';
    const platform = typeof payload.platform === 'string' ? payload.platform.trim() : 'unknown';
    if (token.length < 10) {
        throw new https_1.HttpsError('invalid-argument', 'A valid device push token is required.');
    }
    await firebaseAdmin_1.db
        .collection('userDevices')
        .doc(userCtx.uid)
        .set({
        uid: userCtx.uid,
        tokens: firestore_1.FieldValue.arrayUnion(token),
        platform,
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }, { merge: true });
    return { registered: true };
}
exports.registerDeviceToken = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleRegisterDeviceToken(request.auth?.uid, request.data));
/**
 * Removes an FCM token (e.g. on logout or token invalidation).
 */
async function handleRemoveDeviceToken(uid, data) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    const token = data && typeof data === 'object' && typeof data.token === 'string'
        ? data.token.trim()
        : '';
    if (!token) {
        return { removed: false };
    }
    await firebaseAdmin_1.db
        .collection('userDevices')
        .doc(uid)
        .set({
        tokens: firestore_1.FieldValue.arrayRemove(token),
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }, { merge: true });
    return { removed: true };
}
exports.removeDeviceToken = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleRemoveDeviceToken(request.auth?.uid, request.data));
/**
 * Dispatches an in-app notification + optional FCM push respecting user notification preferences
 * and cleaning up invalid/unregistered tokens automatically.
 */
async function dispatchUserNotification(params) {
    const [prefSnap, deviceSnap] = await Promise.all([
        firebaseAdmin_1.db.collection('userPreferences').doc(params.userId).get(),
        firebaseAdmin_1.db.collection('userDevices').doc(params.userId).get(),
    ]);
    if (!params.skipInAppRecord) {
        const notifRef = firebaseAdmin_1.db.collection('notifications').doc();
        await notifRef.set({
            notificationId: notifRef.id,
            userId: params.userId,
            type: params.type,
            title: params.title,
            body: params.body,
            data: params.data ?? {},
            isRead: false,
            readAt: null,
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
    }
    const pushEnabled = prefSnap.data()?.pushNotificationsEnabled !== false;
    const tokens = Array.isArray(deviceSnap.data()?.tokens)
        ? deviceSnap.data().tokens.filter(Boolean)
        : [];
    if (!pushEnabled || tokens.length === 0) {
        return { pushed: 0 };
    }
    try {
        const messaging = (0, messaging_1.getMessaging)(firebaseAdmin_1.adminApp);
        const response = await messaging.sendEachForMulticast({
            tokens,
            notification: { title: params.title, body: params.body },
            data: params.data ?? {},
        });
        const invalidTokens = [];
        response.responses.forEach((res, idx) => {
            if (!res.success &&
                (res.error?.code === 'messaging/registration-token-not-registered' ||
                    res.error?.code === 'messaging/invalid-registration-token')) {
                invalidTokens.push(tokens[idx]);
            }
        });
        if (invalidTokens.length > 0) {
            await firebaseAdmin_1.db
                .collection('userDevices')
                .doc(params.userId)
                .update({
                tokens: firestore_1.FieldValue.arrayRemove(...invalidTokens),
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
        }
        return { pushed: response.successCount };
    }
    catch (err) {
        console.warn('[Notifications] FCM multicast skipped/failed:', err);
        return { pushed: 0 };
    }
}
/**
 * Admin broadcast or targeted notification campaign (Week 10).
 */
async function handleSendAdminNotification(uid, claims, data) {
    const admin = await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'moderator']);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Notification payload must be an object.');
    }
    const payload = data;
    const targetType = payload.targetType === 'user' ? 'user' : payload.targetType === 'all' ? 'all' : null;
    const targetUserId = typeof payload.targetUserId === 'string' ? payload.targetUserId.trim() : '';
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    const body = typeof payload.body === 'string' ? payload.body.trim() : '';
    if (!targetType) {
        throw new https_1.HttpsError('invalid-argument', 'targetType must be "all" or "user".');
    }
    if (title.length < 2 || title.length > 120) {
        throw new https_1.HttpsError('invalid-argument', 'Title must be between 2 and 120 characters.');
    }
    if (body.length < 2 || body.length > 500) {
        throw new https_1.HttpsError('invalid-argument', 'Message body must be between 2 and 500 characters.');
    }
    if (targetType === 'user' && !targetUserId) {
        throw new https_1.HttpsError('invalid-argument', 'targetUserId is required for single-user targeting.');
    }
    let recipientIds = [];
    if (targetType === 'user') {
        const userSnap = await firebaseAdmin_1.db.collection('users').doc(targetUserId).get();
        if (!userSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Target user not found.');
        }
        recipientIds = [targetUserId];
    }
    else {
        const usersSnap = await firebaseAdmin_1.db
            .collection('users')
            .where('accountStatus', '==', 'active')
            .limit(500)
            .get();
        recipientIds = usersSnap.docs.map((d) => d.id);
    }
    let totalPushed = 0;
    for (const recipientId of recipientIds) {
        const res = await dispatchUserNotification({
            userId: recipientId,
            type: 'system',
            title,
            body,
            data: { campaignType: targetType },
        });
        totalPushed += res.pushed;
    }
    const campaignRef = firebaseAdmin_1.db.collection('notificationCampaigns').doc();
    const now = firestore_1.FieldValue.serverTimestamp();
    await campaignRef.set({
        campaignId: campaignRef.id,
        sentBy: admin.uid,
        targetType,
        targetUserId: targetType === 'user' ? targetUserId : null,
        title,
        body,
        recipientCount: recipientIds.length,
        pushDeliveredCount: totalPushed,
        status: 'sent',
        createdAt: now,
    });
    await firebaseAdmin_1.db.collection('adminLogs').add({
        adminId: admin.uid,
        action: 'notification.sent',
        targetCollection: 'notificationCampaigns',
        targetId: campaignRef.id,
        metadata: { targetType, recipientCount: recipientIds.length },
        createdAt: now,
    });
    return {
        campaignId: campaignRef.id,
        recipientCount: recipientIds.length,
        pushDeliveredCount: totalPushed,
        status: 'sent',
    };
}
exports.sendAdminNotification = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleSendAdminNotification(request.auth?.uid, request.auth?.token, request.data));
async function handleListNotificationCampaigns(uid, claims) {
    await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'moderator', 'support']);
    const snap = await firebaseAdmin_1.db
        .collection('notificationCampaigns')
        .orderBy('createdAt', 'desc')
        .limit(50)
        .get();
    return {
        campaigns: snap.docs.map((d) => {
            const c = d.data();
            return {
                campaignId: d.id,
                sentBy: String(c.sentBy ?? ''),
                targetType: String(c.targetType ?? 'all'),
                targetUserId: c.targetUserId ?? null,
                title: String(c.title ?? ''),
                body: String(c.body ?? ''),
                recipientCount: Number(c.recipientCount ?? 0),
                pushDeliveredCount: Number(c.pushDeliveredCount ?? 0),
                status: String(c.status ?? 'sent'),
                createdAt: c.createdAt?.toDate?.()?.toISOString?.() ?? null,
            };
        }),
    };
}
exports.listNotificationCampaigns = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleListNotificationCampaigns(request.auth?.uid, request.auth?.token));
//# sourceMappingURL=notificationService.js.map