"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyDevPhoneOtp = exports.DEV_HARDCODED_OTP = void 0;
exports.handleVerifyDevPhoneOtp = handleVerifyDevPhoneOtp;
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const validation_1 = require("./validation");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
exports.DEV_HARDCODED_OTP = '1234';
/**
 * Local Firebase Emulator helper that verifies the hardcoded 4-digit dev OTP (`1234`),
 * ensures an Auth user exists for the E.164 phone number, and mints a custom sign-in token.
 */
async function handleVerifyDevPhoneOtp(data) {
    const isEmulator = process.env.FUNCTIONS_EMULATOR === 'true' ||
        Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST);
    if (!isEmulator) {
        throw new https_1.HttpsError('failed-precondition', 'Development OTP verification is only enabled in local Firebase Emulator mode.');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'OTP verification payload must be an object.');
    }
    const payload = data;
    if (payload.warmup === true) {
        return { warmed: true };
    }
    const phoneNumber = typeof payload.phoneNumber === 'string' ? payload.phoneNumber.trim() : '';
    const otpCode = typeof payload.otpCode === 'string' ? payload.otpCode.trim() : '';
    if (!(0, validation_1.isValidE164Phone)(phoneNumber)) {
        throw new https_1.HttpsError('invalid-argument', 'Phone number must be in valid international E.164 format (e.g. +919876543210).');
    }
    if (otpCode !== exports.DEV_HARDCODED_OTP) {
        throw new https_1.HttpsError('permission-denied', 'Invalid OTP code. Please enter 1234.');
    }
    let userRecord;
    try {
        userRecord = await firebaseAdmin_1.auth.getUserByPhoneNumber(phoneNumber);
    }
    catch (error) {
        const code = typeof error === 'object' && error !== null && 'code' in error
            ? String(error.code)
            : '';
        if (code !== 'auth/user-not-found') {
            throw error;
        }
        userRecord = await firebaseAdmin_1.auth.createUser({ phoneNumber });
    }
    const [customToken, userSnap] = await Promise.all([
        firebaseAdmin_1.auth.createCustomToken(userRecord.uid),
        Promise.resolve()
            .then(() => firebaseAdmin_1.db.collection('users').doc(userRecord.uid).get())
            .catch(() => null),
    ]);
    let registered = false;
    let profile = null;
    if (userSnap && userSnap.exists) {
        const userData = userSnap.data() ?? {};
        registered = userData.registrationCompleted === true;
        if (registered) {
            profile = {
                uid: userRecord.uid,
                fullName: typeof userData.fullName === 'string'
                    ? userData.fullName
                    : typeof userData.displayName === 'string'
                        ? userData.displayName
                        : typeof userData.firstName === 'string'
                            ? userData.firstName
                            : '',
                firstName: typeof userData.firstName === 'string' ? userData.firstName : '',
                gender: typeof userData.gender === 'string' ? userData.gender : '',
                phoneNumber: typeof userData.phoneNumber === 'string' ? userData.phoneNumber : phoneNumber,
                registrationCompleted: true,
                accountStatus: typeof userData.accountStatus === 'string' ? userData.accountStatus : 'active',
                waitlistStatus: typeof userData.waitlistStatus === 'string' ? userData.waitlistStatus : 'active',
            };
        }
    }
    return {
        customToken,
        uid: userRecord.uid,
        phoneNumber,
        registered,
        profile,
    };
}
exports.verifyDevPhoneOtp = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
    return handleVerifyDevPhoneOtp(request.data);
});
//# sourceMappingURL=devOtp.js.map