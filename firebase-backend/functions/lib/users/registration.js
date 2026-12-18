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
exports.getRegistrationStatus = exports.registerUser = exports.verifyDevPhoneOtp = exports.handleVerifyDevPhoneOtp = exports.DEV_HARDCODED_OTP = void 0;
exports.handleRegisterUser = handleRegisterUser;
exports.handleGetRegistrationStatus = handleGetRegistrationStatus;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const validation_1 = require("./validation");
var devOtp_1 = require("./devOtp");
Object.defineProperty(exports, "DEV_HARDCODED_OTP", { enumerable: true, get: function () { return devOtp_1.DEV_HARDCODED_OTP; } });
Object.defineProperty(exports, "handleVerifyDevPhoneOtp", { enumerable: true, get: function () { return devOtp_1.handleVerifyDevPhoneOtp; } });
Object.defineProperty(exports, "verifyDevPhoneOtp", { enumerable: true, get: function () { return devOtp_1.verifyDevPhoneOtp; } });
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
/**
 * Registers a verified Firebase Phone Auth user inside a Firestore transaction,
 * enforcing 18+ age eligibility and preventing duplicate UID or phone profiles.
 */
async function handleRegisterUser(uid, verifiedPhone, verifiedEmail, data) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required to register.');
    }
    const { validated, dobDate, age } = (0, validation_1.validateRegistrationPayload)(data, verifiedPhone);
    let waitlistEnabled = false;
    try {
        const discoverySettingsSnap = await firebaseAdmin_1.db.collection('appSettings').doc('discovery').get();
        waitlistEnabled = discoverySettingsSnap?.data?.()?.waitlistEnabled === true;
    }
    catch {
        waitlistEnabled = false;
    }
    const initialWaitlistStatus = waitlistEnabled ? 'waitlisted' : 'active';
    const userRef = firebaseAdmin_1.db.collection('users').doc(uid);
    const phoneKey = encodeURIComponent(validated.phoneNumber);
    const phoneRef = firebaseAdmin_1.db.collection('phoneRegistrations').doc(phoneKey);
    await firebaseAdmin_1.db.runTransaction(async (tx) => {
        const [existingUser, existingPhone] = await Promise.all([
            tx.get(userRef),
            tx.get(phoneRef),
        ]);
        if (existingUser.exists) {
            throw new https_1.HttpsError('already-exists', 'An account is already registered for this user.');
        }
        if (existingPhone.exists && existingPhone.data()?.uid !== uid) {
            throw new https_1.HttpsError('already-exists', 'This phone number is already associated with an existing account.');
        }
        const now = firestore_1.FieldValue.serverTimestamp();
        tx.set(phoneRef, {
            uid,
            phoneNumber: validated.phoneNumber,
            createdAt: now,
        });
        tx.set(userRef, {
            uid,
            fullName: validated.fullName,
            firstName: validated.firstName,
            displayName: validated.fullName,
            dateOfBirth: firestore_1.Timestamp.fromDate(dobDate),
            dobIso: validated.dateOfBirth,
            age,
            gender: validated.gender,
            phoneNumber: validated.phoneNumber,
            email: verifiedEmail ?? null,
            isVerified: false,
            subscriptionStatus: 'free',
            accountStatus: 'active',
            waitlistStatus: initialWaitlistStatus,
            safetyScreeningStatus: 'normal',
            safetyRiskLevel: 'normal',
            blockedPhoneNumbers: [],
            registrationCompleted: true,
            onboardingCompleted: false,
            createdAt: now,
            updatedAt: now,
        });
    });
    const { syncUserRegistrationToMongo } = await Promise.resolve().then(() => __importStar(require('../db/mongoRepository')));
    await syncUserRegistrationToMongo({
        uid,
        fullName: validated.fullName,
        firstName: validated.firstName,
        displayName: validated.fullName,
        dobIso: validated.dateOfBirth,
        age,
        gender: validated.gender,
        phoneNumber: validated.phoneNumber,
        email: verifiedEmail ?? null,
        waitlistStatus: initialWaitlistStatus,
    });
    return {
        registered: true,
        profile: {
            uid,
            fullName: validated.fullName,
            firstName: validated.firstName,
            gender: validated.gender,
            phoneNumber: validated.phoneNumber,
            registrationCompleted: true,
            accountStatus: 'active',
            waitlistStatus: initialWaitlistStatus,
        },
    };
}
exports.registerUser = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
    return handleRegisterUser(request.auth?.uid, request.auth?.token.phone_number, request.auth?.token.email, request.data);
});
/**
 * Checks whether the currently authenticated user has completed registration.
 */
async function handleGetRegistrationStatus(uid) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    const snapshot = await firebaseAdmin_1.db.collection('users').doc(uid).get();
    if (!snapshot.exists) {
        return { registered: false, profile: null };
    }
    const data = snapshot.data() ?? {};
    return {
        registered: data.registrationCompleted === true,
        profile: {
            uid,
            fullName: typeof data.fullName === 'string'
                ? data.fullName
                : typeof data.displayName === 'string'
                    ? data.displayName
                    : typeof data.firstName === 'string'
                        ? data.firstName
                        : '',
            firstName: typeof data.firstName === 'string' ? data.firstName : '',
            gender: typeof data.gender === 'string' ? data.gender : '',
            phoneNumber: typeof data.phoneNumber === 'string' ? data.phoneNumber : '',
            accountStatus: typeof data.accountStatus === 'string' ? data.accountStatus : 'active',
            waitlistStatus: typeof data.waitlistStatus === 'string' ? data.waitlistStatus : 'active',
        },
    };
}
exports.getRegistrationStatus = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
    return handleGetRegistrationStatus(request.auth?.uid);
});
//# sourceMappingURL=registration.js.map