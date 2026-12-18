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
exports.generateUserCode = generateUserCode;
exports.generateOrderId = generateOrderId;
exports.syncUserRegistrationToMongo = syncUserRegistrationToMongo;
exports.syncUserFieldsToMongo = syncUserFieldsToMongo;
exports.syncOrderAndSubscriptionToMongo = syncOrderAndSubscriptionToMongo;
exports.syncSwipeToMongo = syncSwipeToMongo;
exports.syncMatchToMongo = syncMatchToMongo;
exports.syncMessageToMongo = syncMessageToMongo;
exports.syncVerificationToMongo = syncVerificationToMongo;
exports.syncReportToMongo = syncReportToMongo;
exports.syncBlockToMongo = syncBlockToMongo;
exports.syncBanAppealToMongo = syncBanAppealToMongo;
exports.syncAccountDeletionToMongo = syncAccountDeletionToMongo;
const crypto = __importStar(require("node:crypto"));
const mongo_1 = require("../config/mongo");
function generateUserCode(uid) {
    const hash = crypto.createHash('sha1').update(uid).digest('hex').slice(0, 8).toUpperCase();
    return `USR-${hash}`;
}
function generateOrderId(seed) {
    const d = new Date();
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    const suffix = seed
        ? crypto.createHash('sha256').update(seed).digest('hex').slice(0, 8).toUpperCase()
        : crypto.randomBytes(4).toString('hex').toUpperCase();
    return `ORD-${y}${m}${day}-${suffix}`;
}
async function safeMongoSync(operationName, runner) {
    if (process.env.VITEST || process.env.DISABLE_MONGO_SYNC === 'true') {
        return;
    }
    const task = runner().catch((err) => {
        console.warn(`[MongoDB Sync] ${operationName} skipped:`, err instanceof Error ? err.message : err);
    });
    if (process.env.WAIT_FOR_MONGO_SYNC === 'true') {
        await task;
        return;
    }
    // Wait briefly (up to 350ms) so fast local Mongo writes finish inline without stalling API responses.
    await Promise.race([
        task,
        new Promise((resolve) => {
            setTimeout(resolve, 350);
        }),
    ]);
}
async function syncUserRegistrationToMongo(input) {
    await safeMongoSync('syncUserRegistrationToMongo', async () => {
        const db = await (0, mongo_1.getMongoDb)();
        const now = new Date();
        const fullName = input.fullName || input.displayName || input.firstName;
        await db.collection('users').updateOne({ uid: input.uid }, {
            $set: {
                uid: input.uid,
                userCode: generateUserCode(input.uid),
                fullName,
                firstName: input.firstName,
                displayName: input.displayName,
                dobIso: input.dobIso,
                age: input.age,
                gender: input.gender,
                phoneNumber: input.phoneNumber,
                email: input.email,
                waitlistStatus: input.waitlistStatus,
                accountStatus: 'active',
                registrationCompleted: true,
                updatedAt: now,
            },
            $setOnInsert: {
                bio: '',
                jobTitle: '',
                education: '',
                heightCm: null,
                interests: [],
                hobbies: [],
                lifestyle: {},
                location: { city: '', country: '' },
                photos: [],
                profileCompletion: 0,
                preferences: {
                    interestedIn: ['woman', 'man'],
                    minAge: 18,
                    maxAge: 35,
                    maxDistanceKm: 15,
                    showMeInDiscovery: true,
                },
                blockedPhoneNumbers: [],
                isVerified: false,
                verificationStatus: 'unsubmitted',
                verificationRejectionReason: null,
                selfieVerification: null,
                subscriptionStatus: 'free',
                subscriptionExpiresAt: null,
                latestOrderId: null,
                safetyScreeningStatus: 'normal',
                safetyRiskLevel: 'normal',
                onboardingCompleted: false,
                createdAt: now,
            },
        }, { upsert: true });
    });
}
async function syncUserFieldsToMongo(uid, fields) {
    await safeMongoSync('syncUserFieldsToMongo', async () => {
        const db = await (0, mongo_1.getMongoDb)();
        const now = new Date();
        await db.collection('users').updateOne({ uid }, {
            $set: {
                uid,
                userCode: generateUserCode(uid),
                ...fields,
                updatedAt: now,
            },
            $setOnInsert: {
                createdAt: now,
            },
        }, { upsert: true });
    });
}
async function syncOrderAndSubscriptionToMongo(input) {
    await safeMongoSync('syncOrderAndSubscriptionToMongo', async () => {
        const db = await (0, mongo_1.getMongoDb)();
        await db.collection('orders').updateOne({ orderId: input.orderId }, { $set: input }, { upsert: true });
        await db.collection('users').updateOne({ uid: input.uid }, {
            $set: {
                subscriptionStatus: input.status === 'active' || input.status === 'canceled' ? input.tier : 'free',
                subscriptionExpiresAt: input.currentPeriodEnd,
                latestOrderId: input.orderId,
                updatedAt: new Date(),
            },
        });
    });
}
async function syncSwipeToMongo(input) {
    await safeMongoSync('syncSwipeToMongo', async () => {
        const db = await (0, mongo_1.getMongoDb)();
        await db.collection('swipes').updateOne({ swipeId: input.swipeId }, {
            $set: {
                ...input,
                createdAt: new Date(),
            },
        }, { upsert: true });
    });
}
async function syncMatchToMongo(input) {
    await safeMongoSync('syncMatchToMongo', async () => {
        const db = await (0, mongo_1.getMongoDb)();
        const now = new Date();
        await db.collection('matches').updateOne({ matchId: input.matchId }, {
            $set: {
                matchId: input.matchId,
                participantIds: input.participantIds,
                status: input.status,
                ...(input.lastMessageText !== undefined
                    ? { lastMessageText: input.lastMessageText, lastMessageAt: now }
                    : {}),
                updatedAt: now,
            },
            $setOnInsert: {
                createdAt: now,
            },
        }, { upsert: true });
    });
}
async function syncMessageToMongo(input) {
    await safeMongoSync('syncMessageToMongo', async () => {
        const db = await (0, mongo_1.getMongoDb)();
        const now = new Date();
        await db.collection('messages').insertOne({
            ...input,
            readBy: [input.senderId],
            createdAt: now,
        });
        await db.collection('matches').updateOne({ matchId: input.matchId }, {
            $set: {
                lastMessageText: input.body.slice(0, 140),
                lastMessageAt: now,
                updatedAt: now,
            },
        });
    });
}
async function syncVerificationToMongo(input) {
    await safeMongoSync('syncVerificationToMongo', async () => {
        const db = await (0, mongo_1.getMongoDb)();
        const now = new Date();
        await db.collection('verifications').updateOne({ verificationId: input.verificationId }, {
            $set: {
                ...input,
                updatedAt: now,
            },
            $setOnInsert: {
                createdAt: now,
            },
        }, { upsert: true });
    });
}
async function syncReportToMongo(input) {
    await safeMongoSync('syncReportToMongo', async () => {
        const db = await (0, mongo_1.getMongoDb)();
        const now = new Date();
        await db.collection('reports').updateOne({ reportId: input.reportId }, {
            $set: {
                ...input,
                updatedAt: now,
            },
            $setOnInsert: {
                createdAt: now,
            },
        }, { upsert: true });
    });
}
async function syncBlockToMongo(input) {
    await safeMongoSync('syncBlockToMongo', async () => {
        const db = await (0, mongo_1.getMongoDb)();
        if (input.removed) {
            await db.collection('blocks').deleteOne({ blockId: input.blockId });
            return;
        }
        await db.collection('blocks').updateOne({ blockId: input.blockId }, {
            $set: {
                blockId: input.blockId,
                blockerId: input.blockerId,
                blockedUserId: input.blockedUserId,
                reason: input.reason ?? 'User blocked',
                createdAt: new Date(),
            },
        }, { upsert: true });
    });
}
async function syncBanAppealToMongo(input) {
    await safeMongoSync('syncBanAppealToMongo', async () => {
        const db = await (0, mongo_1.getMongoDb)();
        const now = new Date();
        await db.collection('banAppeals').updateOne({ appealId: input.appealId }, {
            $set: {
                ...input,
                updatedAt: now,
            },
            $setOnInsert: {
                createdAt: now,
            },
        }, { upsert: true });
    });
}
async function syncAccountDeletionToMongo(input) {
    await safeMongoSync('syncAccountDeletionToMongo', async () => {
        const db = await (0, mongo_1.getMongoDb)();
        const now = new Date();
        await Promise.all([
            db.collection('users').deleteOne({ uid: input.uid }),
            db.collection('deletionRequests').updateOne({ uid: input.uid }, {
                $set: {
                    uid: input.uid,
                    status: 'completed',
                    initiatedBy: input.initiatedBy,
                    reason: input.reason,
                    completedAt: now,
                },
            }, { upsert: true }),
            db.collection('adminLogs').updateOne({ logId: input.logId }, {
                $set: {
                    logId: input.logId,
                    adminId: input.initiatedBy,
                    action: 'account.deleted',
                    targetCollection: 'users',
                    targetId: input.uid,
                    metadata: { reason: input.reason },
                    createdAt: now,
                },
            }, { upsert: true }),
        ]);
    });
}
//# sourceMappingURL=mongoRepository.js.map