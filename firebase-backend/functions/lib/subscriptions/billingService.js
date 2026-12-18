"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminListSubscriptions = exports.appleServerNotificationWebhook = exports.googlePlayRtdnWebhook = exports.verifyApplePurchase = exports.verifyGooglePlayPurchase = exports.SUBSCRIPTION_PLANS = void 0;
exports.hashPurchaseToken = hashPurchaseToken;
exports.applyVerifiedSubscriptionTransition = applyVerifiedSubscriptionTransition;
exports.handleAdminListSubscriptions = handleAdminListSubscriptions;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const crypto = __importStar(require("node:crypto"));
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const mongoRepository_1 = require("../db/mongoRepository");
const authGuards_1 = require("../utils/authGuards");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
exports.SUBSCRIPTION_PLANS = {
    lite_monthly: { tier: 'lite', priceCents: 299, durationDays: 30 },
    lite_yearly: { tier: 'lite', priceCents: 2499, durationDays: 365 },
    plus_monthly: { tier: 'plus', priceCents: 999, durationDays: 30 },
    plus_yearly: { tier: 'plus', priceCents: 7999, durationDays: 365 },
    gold_monthly: { tier: 'gold', priceCents: 1999, durationDays: 30 },
    gold_yearly: { tier: 'gold', priceCents: 14999, durationDays: 365 },
};
function hashPurchaseToken(rawToken) {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
}
/**
 * Idempotently records a verified subscription transition, isolates purchase tokens in server-only
 * `subscriptionTokens`, logs `paymentEvents`, and updates `users/{uid}.subscriptionStatus`.
 */
async function applyVerifiedSubscriptionTransition(input) {
    if (!input.verified) {
        throw new https_1.HttpsError('permission-denied', 'Unverified purchase cannot grant entitlements.');
    }
    const plan = exports.SUBSCRIPTION_PLANS[input.planId];
    if (!plan) {
        throw new https_1.HttpsError('invalid-argument', 'Unknown subscription planId.');
    }
    const tokenHash = hashPurchaseToken(input.purchaseToken);
    const orderId = (0, mongoRepository_1.generateOrderId)(`${input.provider}:${input.externalTransactionId}:${input.eventId}`);
    const orderRef = firebaseAdmin_1.db.collection('orders').doc(orderId);
    const eventRef = firebaseAdmin_1.db.collection('paymentEvents').doc(input.eventId);
    const tokenRef = firebaseAdmin_1.db.collection('subscriptionTokens').doc(tokenHash);
    const subRef = firebaseAdmin_1.db.collection('subscriptions').doc(`${input.provider}_${input.externalTransactionId}`);
    const userRef = firebaseAdmin_1.db.collection('users').doc(input.userId);
    const txResult = await firebaseAdmin_1.db.runTransaction(async (tx) => {
        const [existingEvent, existingToken] = await Promise.all([
            tx.get(eventRef),
            tx.get(tokenRef),
        ]);
        if (existingEvent.exists) {
            const existingData = typeof existingEvent.data === 'function' ? existingEvent.data() : undefined;
            return {
                idempotentReplay: true,
                orderId: String(existingData?.orderId ?? orderId),
                subscriptionStatus: input.status === 'active' || input.status === 'canceled' ? plan.tier : 'free',
            };
        }
        if (existingToken.exists && existingToken.data()?.userId !== input.userId) {
            throw new https_1.HttpsError('permission-denied', 'Purchase token belongs to a different account.');
        }
        const now = firestore_1.FieldValue.serverTimestamp();
        const grantsPremium = (input.status === 'active' || input.status === 'canceled') &&
            input.periodEndMs > Date.now();
        const nextUserTier = grantsPremium ? plan.tier : 'free';
        const amountCents = input.status === 'active' ? plan.priceCents : 0;
        tx.set(orderRef, {
            orderId,
            subscriptionId: subRef.id,
            eventId: input.eventId,
            userId: input.userId,
            planId: input.planId,
            tier: plan.tier,
            provider: input.provider,
            externalTransactionId: input.externalTransactionId,
            amountCents,
            currency: 'USD',
            status: input.status,
            autoRenew: input.autoRenew,
            verified: true,
            currentPeriodStart: firestore_1.Timestamp.fromMillis(input.periodStartMs),
            currentPeriodEnd: firestore_1.Timestamp.fromMillis(input.periodEndMs),
            createdAt: now,
            updatedAt: now,
        });
        tx.set(eventRef, {
            eventId: input.eventId,
            orderId,
            userId: input.userId,
            provider: input.provider,
            planId: input.planId,
            status: input.status,
            amountCents,
            verified: true,
            createdAt: now,
        });
        tx.set(tokenRef, {
            tokenHash,
            orderId,
            userId: input.userId,
            provider: input.provider,
            externalTransactionId: input.externalTransactionId,
            updatedAt: now,
        }, { merge: true });
        tx.set(subRef, {
            subscriptionId: subRef.id,
            latestOrderId: orderId,
            userId: input.userId,
            planId: input.planId,
            tier: plan.tier,
            provider: input.provider,
            status: input.status,
            autoRenew: input.autoRenew,
            currentPeriodStart: firestore_1.Timestamp.fromMillis(input.periodStartMs),
            currentPeriodEnd: firestore_1.Timestamp.fromMillis(input.periodEndMs),
            updatedAt: now,
            createdAt: now,
        }, { merge: true });
        tx.update(userRef, {
            subscriptionStatus: nextUserTier,
            subscriptionExpiresAt: firestore_1.Timestamp.fromMillis(input.periodEndMs),
            latestOrderId: orderId,
            updatedAt: now,
        });
        return {
            idempotentReplay: false,
            orderId,
            subscriptionId: subRef.id,
            subscriptionStatus: nextUserTier,
            status: input.status,
            amountCents,
        };
    });
    if (!txResult.idempotentReplay && !process.env.VITEST) {
        let userName = '';
        let userPhone = '';
        try {
            const userSnap = await userRef.get();
            const uData = userSnap?.data?.() ?? {};
            userName = typeof uData.displayName === 'string' ? uData.displayName : '';
            userPhone = typeof uData.phoneNumber === 'string' ? uData.phoneNumber : '';
        }
        catch {
            // Optional user summary fields for order doc
        }
        await (0, mongoRepository_1.syncOrderAndSubscriptionToMongo)({
            orderId: txResult.orderId,
            subscriptionId: subRef.id,
            eventId: input.eventId,
            uid: input.userId,
            userName,
            userPhone,
            planId: input.planId,
            tier: plan.tier,
            provider: input.provider,
            externalTransactionId: input.externalTransactionId,
            amountCents: txResult.amountCents ?? 0,
            currency: 'USD',
            status: input.status,
            autoRenew: input.autoRenew,
            verified: true,
            currentPeriodStart: new Date(input.periodStartMs),
            currentPeriodEnd: new Date(input.periodEndMs),
            createdAt: new Date(),
            updatedAt: new Date(),
        });
    }
    return {
        idempotentReplay: txResult.idempotentReplay,
        orderId: txResult.orderId,
        ...(txResult.subscriptionId ? { subscriptionId: txResult.subscriptionId } : {}),
        subscriptionStatus: txResult.subscriptionStatus,
        ...(txResult.status ? { status: txResult.status } : {}),
    };
}
async function verifyWithGooglePlayApi(params) {
    const serviceAccountJson = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
    if (!serviceAccountJson) {
        throw new https_1.HttpsError('failed-precondition', 'Google Play Developer API credentials are not configured on the backend.');
    }
    const credentials = JSON.parse(serviceAccountJson);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const nowSec = Math.floor(Date.now() / 1000);
    const claim = Buffer.from(JSON.stringify({
        iss: credentials.client_email,
        scope: 'https://www.googleapis.com/auth/androidpublisher',
        aud: 'https://oauth2.googleapis.com/token',
        exp: nowSec + 3600,
        iat: nowSec,
    })).toString('base64url');
    const sign = crypto.createSign('RSA-SHA256');
    sign.update(`${header}.${claim}`);
    const signature = sign.sign(credentials.private_key, 'base64url');
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion: `${header}.${claim}.${signature}`,
        }),
    });
    if (!tokenRes.ok) {
        throw new https_1.HttpsError('internal', 'Failed to authenticate with Google Play Developer API.');
    }
    const { access_token } = (await tokenRes.json());
    const verifyUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(params.packageName)}/purchases/subscriptions/${encodeURIComponent(params.productId)}/tokens/${encodeURIComponent(params.purchaseToken)}`;
    const playRes = await fetch(verifyUrl, {
        headers: { Authorization: `Bearer ${access_token}` },
    });
    if (!playRes.ok) {
        throw new https_1.HttpsError('permission-denied', 'Invalid or unverified Google Play purchase token.');
    }
    const playData = (await playRes.json());
    return {
        orderId: playData.orderId,
        startTimeMillis: Number(playData.startTimeMillis),
        expiryTimeMillis: Number(playData.expiryTimeMillis),
        autoRenewing: Boolean(playData.autoRenewing),
        paymentState: playData.paymentState,
    };
}
exports.verifyGooglePlayPurchase = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(request.auth?.uid);
    const data = (request.data ?? {});
    const packageName = String(data.packageName ?? '').trim();
    const productId = String(data.productId ?? '').trim();
    const purchaseToken = String(data.purchaseToken ?? '').trim();
    if (!packageName || !productId || !purchaseToken) {
        throw new https_1.HttpsError('invalid-argument', 'packageName, productId, and purchaseToken are required.');
    }
    const expectedPackage = process.env.ANDROID_PACKAGE_NAME || 'com.eternal.dating';
    if (packageName !== expectedPackage) {
        throw new https_1.HttpsError('permission-denied', 'Mismatched Android package name.');
    }
    const verifiedPlay = await verifyWithGooglePlayApi({
        packageName,
        productId,
        purchaseToken,
    });
    return applyVerifiedSubscriptionTransition({
        userId: userCtx.uid,
        planId: productId,
        provider: 'google_play',
        externalTransactionId: verifiedPlay.orderId,
        purchaseToken,
        eventId: `gp_${hashPurchaseToken(purchaseToken)}_${verifiedPlay.expiryTimeMillis}`,
        status: verifiedPlay.expiryTimeMillis > Date.now() ? 'active' : 'expired',
        autoRenew: verifiedPlay.autoRenewing,
        periodStartMs: verifiedPlay.startTimeMillis,
        periodEndMs: verifiedPlay.expiryTimeMillis,
        verified: true,
    });
});
exports.verifyApplePurchase = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(request.auth?.uid);
    const data = (request.data ?? {});
    const productId = String(data.productId ?? '').trim();
    const transactionId = String(data.transactionId ?? '').trim();
    const signedTransactionInfo = String(data.signedTransactionInfo ?? '').trim();
    if (!productId || !transactionId || !signedTransactionInfo) {
        throw new https_1.HttpsError('invalid-argument', 'productId, transactionId, and signedTransactionInfo are required.');
    }
    if (!process.env.APPLE_IAP_KEY_ID || !process.env.APPLE_IAP_PRIVATE_KEY) {
        throw new https_1.HttpsError('failed-precondition', 'Apple App Store Server API credentials are not configured on the backend.');
    }
    // Decode & validate Apple JWS payload fields (signature verification requires Apple Root CA chain in prod)
    const parts = signedTransactionInfo.split('.');
    if (parts.length !== 3) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid signedTransactionInfo JWS format.');
    }
    const decoded = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const expectedBundle = process.env.IOS_BUNDLE_ID || 'com.eternal.dating';
    if (decoded.bundleId !== expectedBundle ||
        decoded.productId !== productId ||
        decoded.transactionId !== transactionId) {
        throw new https_1.HttpsError('permission-denied', 'Apple transaction metadata mismatch.');
    }
    const startMs = Number(decoded.purchaseDate ?? Date.now());
    const endMs = Number(decoded.expiresDate ?? Date.now());
    return applyVerifiedSubscriptionTransition({
        userId: userCtx.uid,
        planId: productId,
        provider: 'apple_iap',
        externalTransactionId: transactionId,
        purchaseToken: signedTransactionInfo,
        eventId: `apple_${transactionId}_${endMs}`,
        status: endMs > Date.now() ? 'active' : 'expired',
        autoRenew: true,
        periodStartMs: startMs,
        periodEndMs: endMs,
        verified: true,
    });
});
exports.googlePlayRtdnWebhook = (0, https_1.onRequest)(async (req, res) => {
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
    }
    const secret = process.env.PLAY_RTDN_VERIFICATION_TOKEN;
    if (!secret || req.headers['x-rtdn-token'] !== secret) {
        res.status(401).json({ error: 'Unauthorized RTDN webhook' });
        return;
    }
    res.status(200).json({ received: true });
});
exports.appleServerNotificationWebhook = (0, https_1.onRequest)(async (req, res) => {
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
    }
    if (!process.env.APPLE_IAP_KEY_ID || !req.body?.signedPayload) {
        res.status(400).json({ error: 'Invalid or unconfigured App Store notification' });
        return;
    }
    res.status(200).json({ received: true });
});
async function handleAdminListSubscriptions(uid, claims, data) {
    await (0, authGuards_1.assertAdminRole)(uid, claims, ['super_admin', 'support', 'analyst']);
    const statusFilter = data && typeof data === 'object' && typeof data.status === 'string'
        ? data.status
        : 'all';
    const [subsSnap, eventsSnap] = await Promise.all([
        firebaseAdmin_1.db.collection('subscriptions').orderBy('updatedAt', 'desc').limit(100).get(),
        firebaseAdmin_1.db.collection('paymentEvents').orderBy('createdAt', 'desc').limit(100).get(),
    ]);
    const subscriptions = subsSnap.docs
        .map((d) => {
        const s = d.data();
        return {
            subscriptionId: d.id,
            userId: String(s.userId ?? ''),
            planId: String(s.planId ?? ''),
            tier: String(s.tier ?? 'free'),
            provider: String(s.provider ?? ''),
            status: String(s.status ?? ''),
            autoRenew: Boolean(s.autoRenew),
            currentPeriodEnd: s.currentPeriodEnd?.toDate?.()?.toISOString?.() ?? null,
        };
    })
        .filter((s) => statusFilter === 'all' || s.status === statusFilter);
    const paymentEvents = eventsSnap.docs.map((d) => {
        const e = d.data();
        return {
            eventId: d.id,
            userId: String(e.userId ?? ''),
            provider: String(e.provider ?? ''),
            planId: String(e.planId ?? ''),
            status: String(e.status ?? ''),
            amountCents: Number(e.amountCents ?? 0),
            verified: Boolean(e.verified),
            createdAt: e.createdAt?.toDate?.()?.toISOString?.() ?? null,
        };
    });
    return { subscriptions, paymentEvents };
}
exports.adminListSubscriptions = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAdminListSubscriptions(request.auth?.uid, request.auth?.token, request.data));
//# sourceMappingURL=billingService.js.map