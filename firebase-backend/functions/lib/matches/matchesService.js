"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getLikesYou = exports.getMyMatches = void 0;
exports.handleGetMyMatches = handleGetMyMatches;
exports.handleGetLikesYou = handleGetLikesYou;
exports.assertValidMatchParticipant = assertValidMatchParticipant;
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const authGuards_1 = require("../utils/authGuards");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
/**
 * Lists active, non-expiring matches for the authenticated user with pagination.
 */
async function handleGetMyMatches(uid, data) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    const payload = data && typeof data === 'object' ? data : {};
    const limit = typeof payload.limit === 'number' && payload.limit > 0 && payload.limit <= 50
        ? payload.limit
        : 25;
    const snap = await firebaseAdmin_1.db
        .collection('matches')
        .where('participantIds', 'array-contains', userCtx.uid)
        .where('status', '==', 'active')
        .orderBy('updatedAt', 'desc')
        .limit(limit)
        .get();
    const matches = [];
    for (const docSnap of snap.docs) {
        const m = docSnap.data();
        const participants = Array.isArray(m.participantIds) ? m.participantIds : [];
        const otherUserId = participants.find((p) => p !== userCtx.uid) ?? '';
        if (!otherUserId || (await (0, authGuards_1.isPairBlocked)(userCtx.uid, otherUserId))) {
            continue;
        }
        const otherSnap = await firebaseAdmin_1.db.collection('users').doc(otherUserId).get();
        const other = otherSnap.data() ?? {};
        if (other.accountStatus && other.accountStatus !== 'active') {
            continue;
        }
        const photos = Array.isArray(other.photos) ? other.photos : [];
        const unreadMap = m.unreadCounts && typeof m.unreadCounts === 'object'
            ? m.unreadCounts
            : {};
        matches.push({
            matchId: docSnap.id,
            status: String(m.status ?? 'active'),
            expiresAt: null,
            lastMessageText: typeof m.lastMessageText === 'string' ? m.lastMessageText : null,
            lastMessageAt: m.lastMessageAt?.toDate?.()?.toISOString?.() ?? null,
            unreadCount: typeof unreadMap[userCtx.uid] === 'number' ? unreadMap[userCtx.uid] : 0,
            createdAt: m.createdAt?.toDate?.()?.toISOString?.() ?? null,
            otherUser: {
                uid: otherUserId,
                displayName: String(other.displayName ?? other.firstName ?? 'Member'),
                age: typeof other.age === 'number' ? other.age : null,
                city: String(other.location?.city ?? ''),
                photoUrl: photos[0]?.url ? String(photos[0].url) : null,
                isVerified: other.isVerified === true,
            },
        });
    }
    return { matches };
}
exports.getMyMatches = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleGetMyMatches(request.auth?.uid, request.data));
/**
 * Returns incoming likes ("Likes You") respecting subscription entitlement:
 * - Free users receive total count and redacted placeholders.
 * - Verified Premium subscribers receive full profile previews.
 */
async function handleGetLikesYou(uid) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    const canRevealProfiles = userCtx.subscriptionStatus !== 'free';
    const [incomingSnap, outgoingSnap] = await Promise.all([
        firebaseAdmin_1.db
            .collection('swipes')
            .where('targetUserId', '==', userCtx.uid)
            .where('action', 'in', ['like', 'super_like'])
            .limit(50)
            .get(),
        firebaseAdmin_1.db.collection('swipes').where('swiperId', '==', userCtx.uid).get(),
    ]);
    const alreadySwipedBack = new Set(outgoingSnap.docs
        .map((d) => d.data().targetUserId)
        .filter((id) => typeof id === 'string'));
    const likes = [];
    for (const docSnap of incomingSnap.docs) {
        const swipe = docSnap.data();
        const likerId = String(swipe.swiperId ?? '');
        if (!likerId || alreadySwipedBack.has(likerId)) {
            continue;
        }
        if (await (0, authGuards_1.isPairBlocked)(userCtx.uid, likerId)) {
            continue;
        }
        const userSnap = await firebaseAdmin_1.db.collection('users').doc(likerId).get();
        const u = userSnap.data() ?? {};
        if (!userSnap.exists || u.accountStatus !== 'active') {
            continue;
        }
        const photos = Array.isArray(u.photos) ? u.photos : [];
        if (canRevealProfiles) {
            likes.push({
                uid: likerId,
                action: String(swipe.action),
                revealed: true,
                displayName: String(u.displayName ?? u.firstName ?? 'Member'),
                age: typeof u.age === 'number' ? u.age : null,
                city: String(u.location?.city ?? ''),
                photoUrl: photos[0]?.url ? String(photos[0].url) : null,
                isVerified: u.isVerified === true,
            });
        }
        else {
            likes.push({
                uid: null,
                action: String(swipe.action),
                revealed: false,
                displayName: 'Someone liked you',
                age: null,
                city: '',
                photoUrl: null,
                isVerified: false,
            });
        }
    }
    return {
        totalCount: likes.length,
        canRevealProfiles,
        likes,
    };
}
exports.getLikesYou = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleGetLikesYou(request.auth?.uid));
function assertValidMatchParticipant(uid, participantIds) {
    if (!Array.isArray(participantIds) || !participantIds.includes(uid)) {
        throw new https_1.HttpsError('permission-denied', 'You are not a participant of this match.');
    }
}
//# sourceMappingURL=matchesService.js.map