"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.setTypingStatus = exports.markMessagesRead = exports.sendMessage = void 0;
exports.handleSendMessage = handleSendMessage;
exports.handleMarkMessagesRead = handleMarkMessagesRead;
exports.handleSetTypingStatus = handleSetTypingStatus;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const mongoRepository_1 = require("../db/mongoRepository");
const notificationService_1 = require("../notifications/notificationService");
const authGuards_1 = require("../utils/authGuards");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
/**
 * Sends a real-time chat message between two actively matched, unblocked users.
 */
async function handleSendMessage(uid, data) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Message payload must be an object.');
    }
    const payload = data;
    const matchId = typeof payload.matchId === 'string' ? payload.matchId.trim() : '';
    const body = typeof payload.body === 'string' ? payload.body.trim() : '';
    const type = payload.type === 'icebreaker' ? 'icebreaker' : 'text';
    if (!matchId) {
        throw new https_1.HttpsError('invalid-argument', 'matchId is required.');
    }
    if (!body || body.length > 2000) {
        throw new https_1.HttpsError('invalid-argument', 'Message body must be 1 to 2000 characters.');
    }
    const matchRef = firebaseAdmin_1.db.collection('matches').doc(matchId);
    const matchSnap = await matchRef.get();
    if (!matchSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Match conversation not found.');
    }
    const matchData = matchSnap.data() ?? {};
    const participants = Array.isArray(matchData.participantIds)
        ? matchData.participantIds
        : [];
    if (!participants.includes(userCtx.uid)) {
        throw new https_1.HttpsError('permission-denied', 'You are not a participant in this conversation.');
    }
    if (matchData.status !== 'active') {
        throw new https_1.HttpsError('permission-denied', 'This conversation is no longer active.');
    }
    const recipientId = participants.find((p) => p !== userCtx.uid);
    if (!recipientId) {
        throw new https_1.HttpsError('internal', 'Match recipient is missing.');
    }
    if (await (0, authGuards_1.isPairBlocked)(userCtx.uid, recipientId)) {
        throw new https_1.HttpsError('permission-denied', 'Cannot message a blocked user.');
    }
    const messageRef = firebaseAdmin_1.db.collection('messages').doc();
    const now = firestore_1.FieldValue.serverTimestamp();
    const batch = firebaseAdmin_1.db.batch();
    batch.set(messageRef, {
        messageId: messageRef.id,
        matchId,
        participantIds: participants,
        senderId: userCtx.uid,
        type,
        body,
        mediaUrl: null,
        readBy: [userCtx.uid],
        createdAt: now,
    });
    batch.update(matchRef, {
        lastMessageText: body.slice(0, 140),
        lastMessageAt: now,
        updatedAt: now,
        [`unreadCounts.${recipientId}`]: firestore_1.FieldValue.increment(1),
    });
    await batch.commit();
    await (0, mongoRepository_1.syncMessageToMongo)({
        messageId: messageRef.id,
        matchId,
        participantIds: participants,
        senderId: userCtx.uid,
        type,
        body,
    });
    const senderName = String(userCtx.data.displayName ?? userCtx.data.firstName ?? 'New message');
    await (0, notificationService_1.dispatchUserNotification)({
        userId: recipientId,
        type: 'new_message',
        title: senderName,
        body: body.slice(0, 100),
        data: { matchId, messageId: messageRef.id },
    });
    return {
        messageId: messageRef.id,
        matchId,
        sent: true,
    };
}
exports.sendMessage = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleSendMessage(request.auth?.uid, request.data));
/**
 * Marks messages in a match as read for the authenticated participant.
 */
async function handleMarkMessagesRead(uid, data) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    const matchId = data && typeof data === 'object' && typeof data.matchId === 'string'
        ? data.matchId.trim()
        : '';
    if (!matchId) {
        throw new https_1.HttpsError('invalid-argument', 'matchId is required.');
    }
    const matchRef = firebaseAdmin_1.db.collection('matches').doc(matchId);
    const matchSnap = await matchRef.get();
    if (!matchSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Match not found.');
    }
    const participants = Array.isArray(matchSnap.data()?.participantIds)
        ? matchSnap.data().participantIds
        : [];
    if (!participants.includes(userCtx.uid)) {
        throw new https_1.HttpsError('permission-denied', 'Unauthorized match access.');
    }
    await matchRef.update({
        [`unreadCounts.${userCtx.uid}`]: 0,
    });
    return { matchId, unreadCount: 0 };
}
exports.markMessagesRead = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleMarkMessagesRead(request.auth?.uid, request.data));
/**
 * Updates ephemeral typing indicator with 10-second expiration.
 */
async function handleSetTypingStatus(uid, data) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    const payload = data && typeof data === 'object' ? data : {};
    const matchId = typeof payload.matchId === 'string' ? payload.matchId.trim() : '';
    const isTyping = payload.isTyping === true;
    if (!matchId) {
        throw new https_1.HttpsError('invalid-argument', 'matchId is required.');
    }
    const matchSnap = await firebaseAdmin_1.db.collection('matches').doc(matchId).get();
    const participants = Array.isArray(matchSnap.data()?.participantIds)
        ? matchSnap.data().participantIds
        : [];
    if (!matchSnap.exists || !participants.includes(userCtx.uid)) {
        throw new https_1.HttpsError('permission-denied', 'Unauthorized match access.');
    }
    const expiresAt = firestore_1.Timestamp.fromDate(new Date(Date.now() + 10_000));
    await firebaseAdmin_1.db
        .collection('typingIndicators')
        .doc(`${matchId}_${userCtx.uid}`)
        .set({
        matchId,
        participantIds: participants,
        userId: userCtx.uid,
        isTyping,
        expiresAt,
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    });
    return { ok: true };
}
exports.setTypingStatus = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleSetTypingStatus(request.auth?.uid, request.data));
//# sourceMappingURL=chatService.js.map