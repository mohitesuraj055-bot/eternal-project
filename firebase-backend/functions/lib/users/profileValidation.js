"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALLOWED_VIDEO_MIME_TYPES = exports.ALLOWED_IMAGE_MIME_TYPES = exports.MAX_VERIFICATION_VIDEO_BYTES = exports.MAX_PHOTO_SIZE_BYTES = exports.MAX_PROFILE_PHOTOS = exports.ALLOWED_LIFESTYLE_VALUES = exports.ALLOWED_INTERESTS = void 0;
exports.computeProfileCompletion = computeProfileCompletion;
exports.validateProfileUpdatePayload = validateProfileUpdatePayload;
exports.validatePreferencesPayload = validatePreferencesPayload;
exports.validatePhotosPayload = validatePhotosPayload;
const https_1 = require("firebase-functions/v2/https");
const validation_1 = require("./validation");
exports.ALLOWED_INTERESTS = [
    'Travel',
    'Coffee',
    'Music',
    'Fitness',
    'Photography',
    'Cooking',
    'Movies',
    'Books',
    'Art',
    'Hiking',
    'Gaming',
    'Dancing',
    'Yoga',
    'Tech',
    'Pets',
    'Foodie',
];
exports.ALLOWED_LIFESTYLE_VALUES = {
    smoking: ['never', 'occasionally', 'regularly', 'prefer_not_to_say'],
    drinking: ['never', 'socially', 'regularly', 'prefer_not_to_say'],
    exercise: ['daily', 'often', 'sometimes', 'rarely'],
    relationshipGoal: ['long_term', 'short_term', 'casual', 'friends_first', 'figuring_out'],
};
exports.MAX_PROFILE_PHOTOS = 6;
exports.MAX_PHOTO_SIZE_BYTES = 10 * 1024 * 1024;
exports.MAX_VERIFICATION_VIDEO_BYTES = 30 * 1024 * 1024;
exports.ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
exports.ALLOWED_VIDEO_MIME_TYPES = [
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'video/x-m4v',
];
const FORBIDDEN_PROFILE_FIELDS = new Set([
    'uid',
    'isVerified',
    'verificationStatus',
    'role',
    'isAdmin',
    'adminRole',
    'subscriptionStatus',
    'accountStatus',
    'createdAt',
    'dateOfBirth',
    'dobIso',
    'age',
    'phoneNumber',
]);
function computeProfileCompletion(data) {
    let score = 0;
    if (data.displayName && data.displayName.trim().length >= 2)
        score += 15;
    if (data.bio && data.bio.trim().length >= 20)
        score += 20;
    if (Array.isArray(data.interests) && data.interests.length >= 3)
        score += 15;
    if (Array.isArray(data.photos) && data.photos.length >= 1)
        score += 25;
    if (data.location?.city && data.location.city.trim().length >= 2)
        score += 10;
    if (data.lifestyle && Object.values(data.lifestyle).some(Boolean))
        score += 10;
    if (data.preferencesConfigured)
        score += 5;
    return Math.min(100, score);
}
function validateProfileUpdatePayload(rawData) {
    if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
        throw new https_1.HttpsError('invalid-argument', 'Profile payload must be an object.');
    }
    const payload = rawData;
    for (const key of Object.keys(payload)) {
        if (FORBIDDEN_PROFILE_FIELDS.has(key)) {
            throw new https_1.HttpsError('permission-denied', `Client cannot modify protected field "${key}".`);
        }
    }
    const displayName = typeof payload.displayName === 'string' ? payload.displayName.trim() : '';
    if (displayName.length < 2 || displayName.length > 50) {
        throw new https_1.HttpsError('invalid-argument', 'Display name must be between 2 and 50 characters.');
    }
    const genderRaw = typeof payload.gender === 'string' ? payload.gender.trim() : '';
    if (!validation_1.ALLOWED_GENDERS.includes(genderRaw)) {
        throw new https_1.HttpsError('invalid-argument', 'Please select a valid gender.');
    }
    const bio = typeof payload.bio === 'string' ? payload.bio.trim() : '';
    if (bio.length > 500) {
        throw new https_1.HttpsError('invalid-argument', 'Bio must be 500 characters or fewer.');
    }
    const jobTitle = typeof payload.jobTitle === 'string' ? payload.jobTitle.trim().slice(0, 80) : '';
    const education = typeof payload.education === 'string' ? payload.education.trim().slice(0, 80) : '';
    let heightCm = null;
    if (payload.heightCm !== undefined && payload.heightCm !== null && payload.heightCm !== '') {
        const parsedHeight = Number(payload.heightCm);
        if (!Number.isFinite(parsedHeight) || parsedHeight < 100 || parsedHeight > 250) {
            throw new https_1.HttpsError('invalid-argument', 'Height must be between 100 and 250 cm.');
        }
        heightCm = Math.round(parsedHeight);
    }
    if (!Array.isArray(payload.interests)) {
        throw new https_1.HttpsError('invalid-argument', 'Interests must be an array.');
    }
    const interests = Array.from(new Set(payload.interests
        .filter((item) => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)));
    if (interests.length > 10) {
        throw new https_1.HttpsError('invalid-argument', 'You can select up to 10 interests.');
    }
    const hobbies = Array.isArray(payload.hobbies)
        ? Array.from(new Set(payload.hobbies
            .filter((item) => typeof item === 'string')
            .map((item) => item.trim())
            .filter(Boolean))).slice(0, 10)
        : [];
    const rawLifestyle = payload.lifestyle && typeof payload.lifestyle === 'object' && !Array.isArray(payload.lifestyle)
        ? payload.lifestyle
        : {};
    const lifestyle = {};
    for (const field of ['smoking', 'drinking', 'exercise', 'relationshipGoal']) {
        const val = typeof rawLifestyle[field] === 'string' ? rawLifestyle[field].trim() : '';
        if (val) {
            const allowed = exports.ALLOWED_LIFESTYLE_VALUES[field];
            if (!allowed.includes(val)) {
                throw new https_1.HttpsError('invalid-argument', `Invalid ${field} preference.`);
            }
            lifestyle[field] = val;
        }
    }
    const rawLocation = payload.location && typeof payload.location === 'object' && !Array.isArray(payload.location)
        ? payload.location
        : {};
    const city = typeof rawLocation.city === 'string' ? rawLocation.city.trim().slice(0, 80) : '';
    const country = typeof rawLocation.country === 'string' ? rawLocation.country.trim().slice(0, 80) : '';
    let exactLat;
    let exactLng;
    if (rawLocation.exactLat !== undefined && rawLocation.exactLng !== undefined) {
        const lat = Number(rawLocation.exactLat);
        const lng = Number(rawLocation.exactLng);
        if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
            throw new https_1.HttpsError('invalid-argument', 'Invalid geographic coordinates.');
        }
        exactLat = lat;
        exactLng = lng;
    }
    return {
        displayName,
        gender: genderRaw,
        bio,
        jobTitle,
        education,
        heightCm,
        interests,
        hobbies,
        lifestyle,
        location: { city, country, exactLat, exactLng },
    };
}
function validatePreferencesPayload(rawData) {
    if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
        throw new https_1.HttpsError('invalid-argument', 'Preferences payload must be an object.');
    }
    const payload = rawData;
    const interestedInRaw = Array.isArray(payload.interestedIn) ? payload.interestedIn : [];
    const interestedIn = Array.from(new Set(interestedInRaw.filter((g) => typeof g === 'string' && validation_1.ALLOWED_GENDERS.includes(g))));
    if (interestedIn.length === 0) {
        throw new https_1.HttpsError('invalid-argument', 'Select at least one dating gender preference.');
    }
    const minAge = Number(payload.minAge);
    const maxAge = Number(payload.maxAge);
    if (!Number.isInteger(minAge) || minAge < 18 || minAge > 99) {
        throw new https_1.HttpsError('invalid-argument', 'Minimum age must be between 18 and 99.');
    }
    if (!Number.isInteger(maxAge) || maxAge < minAge || maxAge > 100) {
        throw new https_1.HttpsError('invalid-argument', 'Maximum age must be greater than or equal to minimum age (up to 100).');
    }
    const maxDistanceKm = Number(payload.maxDistanceKm);
    if (!Number.isFinite(maxDistanceKm) || maxDistanceKm < 1 || maxDistanceKm > 500) {
        throw new https_1.HttpsError('invalid-argument', 'Maximum distance must be between 1 and 500 km.');
    }
    const showMeInDiscovery = typeof payload.showMeInDiscovery === 'boolean' ? payload.showMeInDiscovery : true;
    return {
        interestedIn,
        minAge,
        maxAge,
        maxDistanceKm: Math.round(maxDistanceKm),
        showMeInDiscovery,
    };
}
function validatePhotosPayload(uid, rawPhotos) {
    if (!Array.isArray(rawPhotos)) {
        throw new https_1.HttpsError('invalid-argument', 'Photos must be an array.');
    }
    if (rawPhotos.length > exports.MAX_PROFILE_PHOTOS) {
        throw new https_1.HttpsError('invalid-argument', `A maximum of ${exports.MAX_PROFILE_PHOTOS} photos is allowed.`);
    }
    const expectedPrefix = `users/${uid}/photos/`;
    return rawPhotos.map((item, index) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            throw new https_1.HttpsError('invalid-argument', 'Each photo entry must be an object.');
        }
        const photo = item;
        const id = typeof photo.id === 'string' ? photo.id.trim() : '';
        const url = typeof photo.url === 'string' ? photo.url.trim() : '';
        const storagePath = typeof photo.storagePath === 'string' ? photo.storagePath.trim() : '';
        const contentType = typeof photo.contentType === 'string' ? photo.contentType.trim().toLowerCase() : '';
        const sizeBytes = Number(photo.sizeBytes);
        if (!id || !url || !storagePath.startsWith(expectedPrefix)) {
            throw new https_1.HttpsError('invalid-argument', 'Invalid profile photo reference or storage path.');
        }
        if (!exports.ALLOWED_IMAGE_MIME_TYPES.includes(contentType)) {
            throw new https_1.HttpsError('invalid-argument', 'Invalid photo file type. Allowed formats: JPEG, PNG, WebP.');
        }
        if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > exports.MAX_PHOTO_SIZE_BYTES) {
            throw new https_1.HttpsError('invalid-argument', 'Photo size must be greater than 0 and under 10 MB.');
        }
        return {
            id,
            url,
            storagePath,
            order: index,
            contentType,
            sizeBytes,
        };
    });
}
//# sourceMappingURL=profileValidation.js.map