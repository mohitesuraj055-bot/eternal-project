"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncUserLocation = exports.saveProfilePhotos = exports.updateUserPreferences = exports.updateUserProfile = void 0;
exports.handleUpdateUserProfile = handleUpdateUserProfile;
exports.handleUpdateUserPreferences = handleUpdateUserPreferences;
exports.handleSaveProfilePhotos = handleSaveProfilePhotos;
exports.handleSyncUserLocation = handleSyncUserLocation;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const mongoRepository_1 = require("../db/mongoRepository");
const profileValidation_1 = require("./profileValidation");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
/**
 * Updates user profile details while storing exact coordinates in private userLocations/{uid}
 * and keeping only coarse city/country on users/{uid}.
 */
async function handleUpdateUserProfile(uid, data) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    const validated = (0, profileValidation_1.validateProfileUpdatePayload)(data);
    const userRef = firebaseAdmin_1.db.collection('users').doc(uid);
    const prefRef = firebaseAdmin_1.db.collection('userPreferences').doc(uid);
    const locationRef = firebaseAdmin_1.db.collection('userLocations').doc(uid);
    const [userSnap, prefSnap] = await Promise.all([userRef.get(), prefRef.get()]);
    if (!userSnap.exists) {
        throw new https_1.HttpsError('failed-precondition', 'Complete registration before editing your profile.');
    }
    const existingUser = userSnap.data() ?? {};
    const completion = (0, profileValidation_1.computeProfileCompletion)({
        displayName: validated.displayName,
        bio: validated.bio,
        interests: validated.interests,
        photos: Array.isArray(existingUser.photos) ? existingUser.photos : [],
        location: { city: validated.location.city },
        lifestyle: validated.lifestyle,
        preferencesConfigured: prefSnap.exists,
    });
    const now = firestore_1.FieldValue.serverTimestamp();
    const batch = firebaseAdmin_1.db.batch();
    batch.update(userRef, {
        displayName: validated.displayName,
        gender: validated.gender,
        bio: validated.bio,
        jobTitle: validated.jobTitle,
        education: validated.education,
        heightCm: validated.heightCm,
        interests: validated.interests,
        hobbies: validated.hobbies,
        lifestyle: validated.lifestyle,
        location: {
            city: validated.location.city,
            country: validated.location.country,
        },
        profileCompletion: completion,
        onboardingCompleted: completion >= 60,
        updatedAt: now,
    });
    if (validated.location.exactLat !== undefined &&
        validated.location.exactLng !== undefined) {
        batch.set(locationRef, {
            uid,
            lat: validated.location.exactLat,
            lng: validated.location.exactLng,
            city: validated.location.city,
            country: validated.location.country,
            updatedAt: now,
        }, { merge: true });
    }
    await batch.commit();
    await (0, mongoRepository_1.syncUserFieldsToMongo)(uid, {
        displayName: validated.displayName,
        gender: validated.gender,
        bio: validated.bio,
        jobTitle: validated.jobTitle,
        education: validated.education,
        heightCm: validated.heightCm,
        interests: validated.interests,
        hobbies: validated.hobbies,
        lifestyle: validated.lifestyle,
        location: {
            city: validated.location.city,
            country: validated.location.country,
            ...(validated.location.exactLat !== undefined ? { exactLat: validated.location.exactLat } : {}),
            ...(validated.location.exactLng !== undefined ? { exactLng: validated.location.exactLng } : {}),
        },
        profileCompletion: completion,
        onboardingCompleted: completion >= 60,
    });
    return {
        updated: true,
        profileCompletion: completion,
    };
}
exports.updateUserProfile = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleUpdateUserProfile(request.auth?.uid, request.data));
/**
 * Updates discovery & dating preferences in userPreferences/{uid}.
 */
async function handleUpdateUserPreferences(uid, data) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    const validated = (0, profileValidation_1.validatePreferencesPayload)(data);
    const userRef = firebaseAdmin_1.db.collection('users').doc(uid);
    const prefRef = firebaseAdmin_1.db.collection('userPreferences').doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
        throw new https_1.HttpsError('failed-precondition', 'User registration is required first.');
    }
    const existingUser = userSnap.data() ?? {};
    const completion = (0, profileValidation_1.computeProfileCompletion)({
        displayName: typeof existingUser.displayName === 'string' ? existingUser.displayName : '',
        bio: typeof existingUser.bio === 'string' ? existingUser.bio : '',
        interests: Array.isArray(existingUser.interests) ? existingUser.interests : [],
        photos: Array.isArray(existingUser.photos) ? existingUser.photos : [],
        location: existingUser.location && typeof existingUser.location === 'object'
            ? existingUser.location
            : undefined,
        lifestyle: existingUser.lifestyle && typeof existingUser.lifestyle === 'object'
            ? existingUser.lifestyle
            : undefined,
        preferencesConfigured: true,
    });
    const now = firestore_1.FieldValue.serverTimestamp();
    const batch = firebaseAdmin_1.db.batch();
    batch.set(prefRef, {
        userId: uid,
        ...validated,
        updatedAt: now,
    }, { merge: true });
    batch.update(userRef, {
        profileCompletion: completion,
        updatedAt: now,
    });
    await batch.commit();
    await (0, mongoRepository_1.syncUserFieldsToMongo)(uid, {
        preferences: validated,
        profileCompletion: completion,
    });
    return { updated: true, preferences: validated, profileCompletion: completion };
}
exports.updateUserPreferences = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleUpdateUserPreferences(request.auth?.uid, request.data));
/**
 * Persists validated ordered profile photos metadata and optionally deletes removed Storage files.
 */
async function handleSaveProfilePhotos(uid, data) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Photos payload must be an object.');
    }
    const payload = data;
    const photos = (0, profileValidation_1.validatePhotosPayload)(uid, payload.photos);
    const userRef = firebaseAdmin_1.db.collection('users').doc(uid);
    const prefRef = firebaseAdmin_1.db.collection('userPreferences').doc(uid);
    const [userSnap, prefSnap] = await Promise.all([userRef.get(), prefRef.get()]);
    if (!userSnap.exists) {
        throw new https_1.HttpsError('failed-precondition', 'User registration is required first.');
    }
    const existingUser = userSnap.data() ?? {};
    const completion = (0, profileValidation_1.computeProfileCompletion)({
        displayName: typeof existingUser.displayName === 'string' ? existingUser.displayName : '',
        bio: typeof existingUser.bio === 'string' ? existingUser.bio : '',
        interests: Array.isArray(existingUser.interests) ? existingUser.interests : [],
        photos,
        location: existingUser.location && typeof existingUser.location === 'object'
            ? existingUser.location
            : undefined,
        lifestyle: existingUser.lifestyle && typeof existingUser.lifestyle === 'object'
            ? existingUser.lifestyle
            : undefined,
        preferencesConfigured: prefSnap.exists,
    });
    await userRef.update({
        photos,
        profileCompletion: completion,
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    });
    await (0, mongoRepository_1.syncUserFieldsToMongo)(uid, {
        photos,
        profileCompletion: completion,
    });
    if (Array.isArray(payload.deletedStoragePaths)) {
        const bucket = firebaseAdmin_1.storage.bucket();
        const expectedPrefix = `users/${uid}/photos/`;
        await Promise.all(payload.deletedStoragePaths
            .filter((p) => typeof p === 'string' && p.startsWith(expectedPrefix))
            .map(async (filePath) => {
            try {
                await bucket.file(filePath).delete({ ignoreNotFound: true });
            }
            catch (err) {
                console.warn('[Storage] Failed to delete removed photo:', filePath, err);
            }
        }));
    }
    return { updated: true, photos, profileCompletion: completion };
}
exports.saveProfilePhotos = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleSaveProfilePhotos(request.auth?.uid, request.data));
/**
 * Syncs live GPS city/country and exact coordinates into Firestore and MongoDB.
 */
async function handleSyncUserLocation(uid, data) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    const payload = data && typeof data === 'object' && !Array.isArray(data)
        ? data
        : {};
    const city = typeof payload.city === 'string' ? payload.city.trim().slice(0, 80) : '';
    const country = typeof payload.country === 'string' ? payload.country.trim().slice(0, 80) : '';
    const lat = Number(payload.exactLat);
    const lng = Number(payload.exactLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        throw new https_1.HttpsError('invalid-argument', 'Valid GPS coordinates are required.');
    }
    const now = firestore_1.FieldValue.serverTimestamp();
    const batch = firebaseAdmin_1.db.batch();
    batch.set(firebaseAdmin_1.db.collection('userLocations').doc(uid), { uid, lat, lng, city, country, updatedAt: now }, { merge: true });
    if (city || country) {
        batch.set(firebaseAdmin_1.db.collection('users').doc(uid), { location: { city, country }, updatedAt: now }, { merge: true });
    }
    await batch.commit();
    await (0, mongoRepository_1.syncUserFieldsToMongo)(uid, {
        location: { city, country, exactLat: lat, exactLng: lng },
    });
    return { synced: true, city, country };
}
exports.syncUserLocation = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleSyncUserLocation(request.auth?.uid, request.data));
//# sourceMappingURL=profile.js.map