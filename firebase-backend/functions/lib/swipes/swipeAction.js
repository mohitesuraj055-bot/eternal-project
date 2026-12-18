"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.submitSwipe = void 0;
exports.handleSubmitSwipe = handleSubmitSwipe;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const mongoRepository_1 = require("../db/mongoRepository");
const authGuards_1 = require("../utils/authGuards");
const discovery_1 = require("./discovery");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
const VALID_SWIPE_ACTIONS = ['like', 'pass', 'super_like'];
/**
 * Atomic swipe handler:
 * - Prevents self-swipe, blocked-user swipe, and duplicate swipe
 * - Enforces daily like quota (20/day for free users, UTC day boundary) inside a Firestore transaction
 * - Automatically creates a non-expiring mutual match + notification when reverse like exists
 */
async function handleSubmitSwipe(uid, data, nowDate = new Date()) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Swipe payload must be an object.');
    }
    const payload = data;
    const targetUserId = typeof payload.targetUserId === 'string' ? payload.targetUserId.trim() : '';
    const action = payload.action;
    if (!targetUserId) {
        throw new https_1.HttpsError('invalid-argument', 'targetUserId is required.');
    }
    if (targetUserId === userCtx.uid) {
        throw new https_1.HttpsError('invalid-argument', 'You cannot swipe on your own profile.');
    }
    if (!VALID_SWIPE_ACTIONS.includes(action)) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid swipe action.');
    }
    if (await (0, authGuards_1.isPairBlocked)(userCtx.uid, targetUserId)) {
        throw new https_1.HttpsError('permission-denied', 'Cannot interact with a blocked user.');
    }
    const targetSnap = await firebaseAdmin_1.db.collection('users').doc(targetUserId).get();
    if (!targetSnap.exists || targetSnap.data()?.accountStatus !== 'active') {
        throw new https_1.HttpsError('not-found', 'Target profile is unavailable.');
    }
    const isLikeAction = action === 'like' || action === 'super_like';
    const limits = await (0, discovery_1.getConfiguredLikeLimits)();
    const dailyLimit = userCtx.subscriptionStatus === 'free'
        ? limits.freeDailyLikeLimit
        : limits.premiumDailyLikeLimit;
    const dateKey = (0, authGuards_1.getUtcDateKey)(nowDate);
    const swipeRef = firebaseAdmin_1.db.collection('swipes').doc(`${userCtx.uid}_${targetUserId}`);
    const reverseSwipeRef = firebaseAdmin_1.db.collection('swipes').doc(`${targetUserId}_${userCtx.uid}`);
    const usageRef = firebaseAdmin_1.db.collection('dailyLikeUsage').doc(`${userCtx.uid}_${dateKey}`);
    const matchId = (0, authGuards_1.buildMatchId)(userCtx.uid, targetUserId);
    const matchRef = firebaseAdmin_1.db.collection('matches').doc(matchId);
    const txResult = await firebaseAdmin_1.db.runTransaction(async (tx) => {
        const [existingSwipe, reverseSwipe, usageSnap, existingMatch] = await Promise.all([
            tx.get(swipeRef),
            tx.get(reverseSwipeRef),
            tx.get(usageRef),
            tx.get(matchRef),
        ]);
        if (existingSwipe.exists) {
            throw new https_1.HttpsError('already-exists', 'You have already swiped on this profile.');
        }
        const currentLikesUsed = typeof usageSnap.data()?.likesUsed === 'number' ? usageSnap.data().likesUsed : 0;
        if (isLikeAction && currentLikesUsed >= dailyLimit) {
            throw new https_1.HttpsError('resource-exhausted', `Daily like limit of ${dailyLimit} reached. Come back tomorrow or upgrade to Premium.`);
        }
        const now = firestore_1.FieldValue.serverTimestamp();
        const nextLikesUsed = isLikeAction ? currentLikesUsed + 1 : currentLikesUsed;
        tx.set(swipeRef, {
            swipeId: swipeRef.id,
            swiperId: userCtx.uid,
            targetUserId,
            action,
            createdAt: now,
        });
        if (isLikeAction) {
            tx.set(usageRef, {
                userId: userCtx.uid,
                dateKey,
                likesUsed: nextLikesUsed,
                limit: dailyLimit,
                updatedAt: now,
            }, { merge: true });
        }
        const reverseAction = reverseSwipe.data()?.action;
        const isMutualLike = isLikeAction &&
            reverseSwipe.exists &&
            (reverseAction === 'like' || reverseAction === 'super_like');
        let matched = false;
        if (isMutualLike && !existingMatch.exists) {
            const participants = [userCtx.uid, targetUserId].sort();
            tx.set(matchRef, {
                matchId,
                participantIds: participants,
                status: 'active',
                initiatedBy: userCtx.uid,
                expiresAt: null,
                lastMessageText: null,
                lastMessageAt: null,
                unreadCounts: {
                    [userCtx.uid]: 0,
                    [targetUserId]: 0,
                },
                createdAt: now,
                updatedAt: now,
            });
            const myName = String(userCtx.data.displayName ?? userCtx.data.firstName ?? 'Someone');
            const targetName = String(targetSnap.data()?.displayName ?? targetSnap.data()?.firstName ?? 'Someone');
            const notifA = firebaseAdmin_1.db.collection('notifications').doc();
            const notifB = firebaseAdmin_1.db.collection('notifications').doc();
            tx.set(notifA, {
                notificationId: notifA.id,
                userId: userCtx.uid,
                type: 'new_match',
                title: "It's a Match!",
                body: `You and ${targetName} liked each other.`,
                data: { matchId, otherUserId: targetUserId },
                isRead: false,
                readAt: null,
                createdAt: now,
            });
            tx.set(notifB, {
                notificationId: notifB.id,
                userId: targetUserId,
                type: 'new_match',
                title: "It's a Match!",
                body: `You and ${myName} liked each other.`,
                data: { matchId, otherUserId: userCtx.uid },
                isRead: false,
                readAt: null,
                createdAt: now,
            });
            matched = true;
        }
        return {
            swipeId: swipeRef.id,
            action,
            matched,
            matchId: matched || existingMatch.exists ? matchId : null,
            likesUsedToday: nextLikesUsed,
            dailyLikeLimit: dailyLimit,
            likesRemainingToday: Math.max(0, dailyLimit - nextLikesUsed),
        };
    });
    await (0, mongoRepository_1.syncSwipeToMongo)({
        swipeId: txResult.swipeId,
        swiperId: userCtx.uid,
        targetUserId,
        action: txResult.action,
    });
    if (txResult.matched && txResult.matchId) {
        await (0, mongoRepository_1.syncMatchToMongo)({
            matchId: txResult.matchId,
            participantIds: [userCtx.uid, targetUserId].sort(),
            status: 'active',
        });
    }
    return txResult;
}
exports.submitSwipe = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleSubmitSwipe(request.auth?.uid, request.data));
//# sourceMappingURL=swipeAction.js.map