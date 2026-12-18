"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminListLogs = exports.adminListRoles = exports.adminUpdateUserStatus = exports.adminSearchUsers = exports.getAdminDashboardAnalytics = void 0;
exports.handleGetAdminDashboardAnalytics = handleGetAdminDashboardAnalytics;
exports.handleAdminSearchUsers = handleAdminSearchUsers;
exports.handleAdminUpdateUserStatus = handleAdminUpdateUserStatus;
exports.handleAdminListRoles = handleAdminListRoles;
exports.handleAdminListLogs = handleAdminListLogs;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const authGuards_1 = require("../utils/authGuards");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
/**
 * Computes real server-side platform analytics for the Admin Dashboard (Week 8).
 */
async function handleGetAdminDashboardAnalytics(uid, claims) {
    await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'moderator', 'support', 'analyst']);
    const [usersSnap, swipesSnap, matchesSnap, messagesSnap, reportsSnap, paymentsSnap] = await Promise.all([
        firebaseAdmin_1.db.collection('users').get(),
        firebaseAdmin_1.db.collection('swipes').where('action', 'in', ['like', 'super_like']).get(),
        firebaseAdmin_1.db.collection('matches').where('status', '==', 'active').get(),
        firebaseAdmin_1.db.collection('messages').get(),
        firebaseAdmin_1.db.collection('reports').where('status', '==', 'pending').get(),
        firebaseAdmin_1.db.collection('paymentEvents').where('verified', '==', true).get(),
    ]);
    const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
    let newUsers = 0;
    let activeUsers = 0;
    let premiumSubscribers = 0;
    const genderBreakdown = {
        woman: 0,
        man: 0,
        non_binary: 0,
        other: 0,
    };
    for (const docSnap of usersSnap.docs) {
        const u = docSnap.data();
        const status = String(u.accountStatus ?? 'active');
        if (status === 'active')
            activeUsers += 1;
        if (u.subscriptionStatus && u.subscriptionStatus !== 'free') {
            premiumSubscribers += 1;
        }
        const g = String(u.gender ?? 'other');
        genderBreakdown[g] = (genderBreakdown[g] ?? 0) + 1;
        const createdAtMs = u.createdAt?.toDate?.()?.getTime?.() ?? 0;
        if (createdAtMs >= sevenDaysAgoMs) {
            newUsers += 1;
        }
    }
    let verifiedRevenueCents = 0;
    for (const p of paymentsSnap.docs) {
        const amt = Number(p.data().amountCents ?? 0);
        if (Number.isFinite(amt) && amt > 0)
            verifiedRevenueCents += amt;
    }
    return {
        totalUsers: usersSnap.size,
        newUsers,
        activeUsers,
        genderBreakdown,
        totalLikes: swipesSnap.size,
        totalMatches: matchesSnap.size,
        totalMessages: messagesSnap.size,
        premiumSubscribers,
        pendingReports: reportsSnap.size,
        revenueAvailable: paymentsSnap.size > 0,
        verifiedRevenueCents,
    };
}
exports.getAdminDashboardAnalytics = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleGetAdminDashboardAnalytics(request.auth?.uid, request.auth?.token));
/**
 * Searches and filters users with pagination and role-aware field visibility.
 */
async function handleAdminSearchUsers(uid, claims, data) {
    const admin = await (0, authGuards_1.assertAdminRole)(uid, claims, [
        'super_admin',
        'moderator',
        'support',
        'analyst',
    ]);
    const payload = data && typeof data === 'object' ? data : {};
    const queryText = typeof payload.query === 'string' ? payload.query.trim().toLowerCase() : '';
    const statusFilter = typeof payload.status === 'string' ? payload.status.trim() : 'all';
    const genderFilter = typeof payload.gender === 'string' ? payload.gender.trim() : 'all';
    const page = typeof payload.page === 'number' && payload.page >= 1 ? Math.floor(payload.page) : 1;
    const pageSize = typeof payload.pageSize === 'number' && payload.pageSize >= 1 && payload.pageSize <= 50
        ? Math.floor(payload.pageSize)
        : 20;
    const canViewContact = admin.role === 'super_admin' || admin.role === 'support';
    const snap = await firebaseAdmin_1.db.collection('users').orderBy('createdAt', 'desc').limit(300).get();
    const filtered = snap.docs
        .map((docSnap) => {
        const u = docSnap.data();
        return {
            uid: docSnap.id,
            fullName: String(u.fullName ?? u.displayName ?? u.firstName ?? ''),
            displayName: String(u.displayName ?? u.fullName ?? u.firstName ?? ''),
            firstName: String(u.firstName ?? ''),
            dobIso: typeof u.dobIso === 'string' ? u.dobIso : null,
            email: canViewContact ? (typeof u.email === 'string' ? u.email : null) : null,
            phoneNumber: canViewContact
                ? typeof u.phoneNumber === 'string'
                    ? u.phoneNumber
                    : null
                : null,
            gender: String(u.gender ?? ''),
            age: typeof u.age === 'number' ? u.age : null,
            bio: String(u.bio ?? ''),
            interests: Array.isArray(u.interests) ? u.interests : [],
            hobbies: Array.isArray(u.hobbies) ? u.hobbies : [],
            lifestyle: u.lifestyle ?? {},
            location: u.location ?? { city: '', country: '' },
            photos: Array.isArray(u.photos) ? u.photos : [],
            profileCompletion: typeof u.profileCompletion === 'number' ? u.profileCompletion : 0,
            isVerified: u.isVerified === true,
            verificationStatus: String(u.verificationStatus ?? 'unsubmitted'),
            selfieVerification: u.selfieVerification ?? null,
            accountStatus: String(u.accountStatus ?? 'active'),
            subscriptionStatus: String(u.subscriptionStatus ?? 'free'),
            createdAt: u.createdAt?.toDate?.()?.toISOString?.() ?? null,
        };
    })
        .filter((u) => {
        if (statusFilter !== 'all' && u.accountStatus !== statusFilter)
            return false;
        if (genderFilter !== 'all' && u.gender !== genderFilter)
            return false;
        if (!queryText)
            return true;
        return (u.uid.toLowerCase().includes(queryText) ||
            u.fullName.toLowerCase().includes(queryText) ||
            u.displayName.toLowerCase().includes(queryText) ||
            (u.email && u.email.toLowerCase().includes(queryText)) ||
            (u.phoneNumber && u.phoneNumber.toLowerCase().includes(queryText)));
    });
    const total = filtered.length;
    const start = (page - 1) * pageSize;
    const users = filtered.slice(start, start + pageSize);
    return { users, total, page, pageSize };
}
exports.adminSearchUsers = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminSearchUsers(request.auth?.uid, request.auth?.token, request.data));
/**
 * Suspends, bans, warns, or reactivates a user account (Super Admin & Moderator only).
 */
async function handleAdminUpdateUserStatus(uid, claims, data) {
    const admin = await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'moderator']);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Payload must be an object.');
    }
    const payload = data;
    const targetUid = typeof payload.targetUid === 'string' ? payload.targetUid.trim() : '';
    const action = String(payload.action ?? '');
    const reason = typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 400) : '';
    if (!targetUid) {
        throw new https_1.HttpsError('invalid-argument', 'targetUid is required.');
    }
    if (!['warn', 'suspend', 'ban', 'activate'].includes(action)) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid moderation action.');
    }
    if ((action === 'suspend' || action === 'ban') && reason.length < 3) {
        throw new https_1.HttpsError('invalid-argument', 'A moderation reason is required.');
    }
    const userRef = firebaseAdmin_1.db.collection('users').doc(targetUid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
        throw new https_1.HttpsError('not-found', 'User not found.');
    }
    const nextStatus = action === 'suspend'
        ? 'suspended'
        : action === 'ban'
            ? 'banned'
            : action === 'activate'
                ? 'active'
                : String(userSnap.data()?.accountStatus ?? 'active');
    const now = firestore_1.FieldValue.serverTimestamp();
    const batch = firebaseAdmin_1.db.batch();
    batch.update(userRef, {
        accountStatus: nextStatus,
        moderationReason: action === 'activate' ? null : reason || null,
        ...(action === 'activate'
            ? {
                waitlistStatus: 'active',
                safetyScreeningStatus: 'cleared',
                safetyRiskLevel: 'normal',
            }
            : {}),
        updatedAt: now,
    });
    if (action === 'warn') {
        const notifRef = firebaseAdmin_1.db.collection('notifications').doc();
        batch.set(notifRef, {
            notificationId: notifRef.id,
            userId: targetUid,
            type: 'system',
            title: 'Community Guidelines Warning',
            body: reason || 'Please review our community safety guidelines.',
            data: { action: 'warn' },
            isRead: false,
            readAt: null,
            createdAt: now,
        });
    }
    const logRef = firebaseAdmin_1.db.collection('adminLogs').doc();
    batch.set(logRef, {
        logId: logRef.id,
        adminId: admin.uid,
        action: `user.${action}`,
        targetCollection: 'users',
        targetId: targetUid,
        metadata: { nextStatus, reason },
        createdAt: now,
    });
    await batch.commit();
    return { targetUid, accountStatus: nextStatus, action };
}
exports.adminUpdateUserStatus = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminUpdateUserStatus(request.auth?.uid, request.auth?.token, request.data));
async function handleAdminListRoles(uid, claims) {
    await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin']);
    const snap = await firebaseAdmin_1.db.collection('adminUsers').orderBy('createdAt', 'desc').get();
    return {
        admins: snap.docs.map((d) => {
            const a = d.data();
            return {
                uid: d.id,
                email: String(a.email ?? ''),
                displayName: String(a.displayName ?? ''),
                role: String(a.role ?? 'support'),
                isActive: a.isActive === true,
                lastLoginAt: a.lastLoginAt?.toDate?.()?.toISOString?.() ?? null,
            };
        }),
    };
}
exports.adminListRoles = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminListRoles(request.auth?.uid, request.auth?.token));
async function handleAdminListLogs(uid, claims) {
    await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'moderator', 'support', 'analyst']);
    const snap = await firebaseAdmin_1.db.collection('adminLogs').orderBy('createdAt', 'desc').limit(100).get();
    return {
        logs: snap.docs.map((d) => {
            const l = d.data();
            return {
                logId: d.id,
                adminId: String(l.adminId ?? ''),
                action: String(l.action ?? ''),
                targetCollection: String(l.targetCollection ?? ''),
                targetId: String(l.targetId ?? ''),
                metadata: l.metadata ?? {},
                createdAt: l.createdAt?.toDate?.()?.toISOString?.() ?? null,
            };
        }),
    };
}
exports.adminListLogs = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminListLogs(request.auth?.uid, request.auth?.token));
//# sourceMappingURL=dashboardAndUsers.js.map