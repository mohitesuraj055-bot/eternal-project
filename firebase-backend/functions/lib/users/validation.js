"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALLOWED_GENDERS = void 0;
exports.isValidE164Phone = isValidE164Phone;
exports.parseDobIso = parseDobIso;
exports.calculateAgeFromDob = calculateAgeFromDob;
exports.validateRegistrationPayload = validateRegistrationPayload;
const https_1 = require("firebase-functions/v2/https");
exports.ALLOWED_GENDERS = ['woman', 'man', 'non_binary', 'other'];
const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;
const DOB_ISO_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const FORBIDDEN_CLIENT_KEYS = new Set([
    'role',
    'isAdmin',
    'adminRole',
    'isVerified',
    'subscriptionStatus',
    'accountStatus',
]);
function isValidE164Phone(phone) {
    return E164_PHONE_REGEX.test(phone.trim());
}
/**
 * Parses a strict YYYY-MM-DD calendar date in UTC and rejects invalid dates (e.g. Feb 30).
 */
function parseDobIso(dob) {
    const match = DOB_ISO_REGEX.exec(dob.trim());
    if (!match) {
        return null;
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
        return null;
    }
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (parsed.getUTCFullYear() !== year ||
        parsed.getUTCMonth() !== month - 1 ||
        parsed.getUTCDate() !== day) {
        return null;
    }
    return parsed;
}
/**
 * Calculates age in whole years using UTC calendar boundaries.
 */
function calculateAgeFromDob(dobDate, referenceDate = new Date()) {
    let age = referenceDate.getUTCFullYear() - dobDate.getUTCFullYear();
    const monthDiff = referenceDate.getUTCMonth() - dobDate.getUTCMonth();
    if (monthDiff < 0 ||
        (monthDiff === 0 && referenceDate.getUTCDate() < dobDate.getUTCDate())) {
        age -= 1;
    }
    return age;
}
/**
 * Validates Week 2 registration fields and enforces 18+ age eligibility.
 */
function validateRegistrationPayload(rawData, verifiedPhoneNumber, referenceDate = new Date()) {
    if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
        throw new https_1.HttpsError('invalid-argument', 'Registration payload must be an object.');
    }
    const payload = rawData;
    for (const key of Object.keys(payload)) {
        if (FORBIDDEN_CLIENT_KEYS.has(key)) {
            throw new https_1.HttpsError('permission-denied', `Client cannot set protected field "${key}".`);
        }
    }
    const rawFullName = typeof payload.fullName === 'string'
        ? payload.fullName
        : typeof payload.firstName === 'string'
            ? payload.firstName
            : '';
    const fullName = rawFullName.trim().replace(/\s+/g, ' ');
    if (fullName.length < 2 || fullName.length > 80) {
        throw new https_1.HttpsError('invalid-argument', 'Full name must be between 2 and 80 characters.');
    }
    const firstName = fullName.split(' ')[0] || fullName;
    const dateOfBirth = typeof payload.dateOfBirth === 'string' ? payload.dateOfBirth.trim() : '';
    const dobDate = parseDobIso(dateOfBirth);
    if (!dobDate) {
        throw new https_1.HttpsError('invalid-argument', 'Date of birth must be a valid calendar date in YYYY-MM-DD format.');
    }
    if (dobDate.getTime() > referenceDate.getTime()) {
        throw new https_1.HttpsError('invalid-argument', 'Date of birth cannot be in the future.');
    }
    const age = calculateAgeFromDob(dobDate, referenceDate);
    if (age < 18) {
        throw new https_1.HttpsError('failed-precondition', 'You must be at least 18 years old to register.');
    }
    if (age > 120) {
        throw new https_1.HttpsError('invalid-argument', 'Please provide a valid date of birth.');
    }
    const genderRaw = typeof payload.gender === 'string' ? payload.gender.trim() : '';
    if (!exports.ALLOWED_GENDERS.includes(genderRaw)) {
        throw new https_1.HttpsError('invalid-argument', `Gender must be one of: ${exports.ALLOWED_GENDERS.join(', ')}.`);
    }
    const phoneInput = typeof payload.phoneNumber === 'string' ? payload.phoneNumber.trim() : '';
    const resolvedPhone = verifiedPhoneNumber?.trim() || phoneInput;
    if (!isValidE164Phone(resolvedPhone)) {
        throw new https_1.HttpsError('invalid-argument', 'Phone number must be in valid international E.164 format (e.g. +14155552671).');
    }
    if (verifiedPhoneNumber && phoneInput && phoneInput !== verifiedPhoneNumber.trim()) {
        throw new https_1.HttpsError('permission-denied', 'Phone number does not match the verified authentication session.');
    }
    return {
        validated: {
            fullName,
            firstName,
            dateOfBirth,
            gender: genderRaw,
            phoneNumber: resolvedPhone,
        },
        dobDate,
        age,
    };
}
//# sourceMappingURL=validation.js.map