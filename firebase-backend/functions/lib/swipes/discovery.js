"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDiscoveryFeed = exports.DEFAULT_PREMIUM_DAILY_LIKE_LIMIT = exports.FREE_DAILY_LIKE_LIMIT = void 0;
exports.getConfiguredLikeLimits = getConfiguredLikeLimits;
exports.handleGetDiscoveryFeed = handleGetDiscoveryFeed;
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const authGuards_1 = require("../utils/authGuards");
const geo_1 = require("../utils/geo");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
exports.FREE_DAILY_LIKE_LIMIT = 20;
exports.DEFAULT_PREMIUM_DAILY_LIKE_LIMIT = 200;
async function getConfiguredLikeLimits() {
    const snap = await firebaseAdmin_1.db.collection('appSettings').doc('discovery').get();
    const data = snap.data() ?? {};
    const freeDailyLikeLimit = typeof data.freeDailyLikeLimit === 'number' && data.freeDailyLikeLimit > 0
        ? data.freeDailyLikeLimit
        : exports.FREE_DAILY_LIKE_LIMIT;
    const premiumDailyLikeLimit = typeof data.premiumDailyLikeLimit === 'number' && data.premiumDailyLikeLimit > 0
        ? data.premiumDailyLikeLimit
        : exports.DEFAULT_PREMIUM_DAILY_LIKE_LIMIT;
    return {
        freeDailyLikeLimit,
        premiumDailyLikeLimit,
        requireFaceVerification: data.requireFaceVerification === true,
    };
}
/**
 * Returns filtered Bumble-style discovery cards excluding self, blocked users,
 * and already-swiped users, while keeping exact coordinates private.
 */
async function handleGetDiscoveryFeed(uid, data) {
    const userCtx = await (0, authGuards_1.assertActiveAuthenticatedUser)(uid);
    const payload = data && typeof data === 'object' && !Array.isArray(data)
        ? data
        : {};
    const [prefSnap, myLocSnap, swipesSnap, blocksOutSnap, blocksInSnap, limits, usageSnap] = await Promise.all([
        firebaseAdmin_1.db.collection('userPreferences').doc(userCtx.uid).get(),
        firebaseAdmin_1.db.collection('userLocations').doc(userCtx.uid).get(),
        firebaseAdmin_1.db.collection('swipes').where('swiperId', '==', userCtx.uid).get(),
        firebaseAdmin_1.db.collection('blocks').where('blockerId', '==', userCtx.uid).get(),
        firebaseAdmin_1.db.collection('blocks').where('blockedUserId', '==', userCtx.uid).get(),
        getConfiguredLikeLimits(),
        firebaseAdmin_1.db.collection('dailyLikeUsage').doc(`${userCtx.uid}_${(0, authGuards_1.getUtcDateKey)()}`).get(),
    ]);
    const prefData = prefSnap.data() ?? {};
    const interestedIn = Array.isArray(payload.interestedIn)
        ? payload.interestedIn.filter((v) => typeof v === 'string')
        : Array.isArray(prefData.interestedIn)
            ? prefData.interestedIn
            : [];
    const minAge = typeof payload.minAge === 'number'
        ? Math.max(18, payload.minAge)
        : typeof prefData.minAge === 'number'
            ? prefData.minAge
            : 18;
    const maxAge = typeof payload.maxAge === 'number'
        ? Math.min(100, payload.maxAge)
        : typeof prefData.maxAge === 'number'
            ? prefData.maxAge
            : 99;
    const maxDistanceKm = typeof payload.maxDistanceKm === 'number'
        ? Math.max(1, Math.min(500, payload.maxDistanceKm))
        : typeof prefData.maxDistanceKm === 'number'
            ? prefData.maxDistanceKm
            : payload.nearMeOnly === true
                ? 15
                : 50;
    const filterInterests = Array.isArray(payload.interests)
        ? payload.interests.filter((v) => typeof v === 'string')
        : [];
    const hasPaidFilterTier = userCtx.subscriptionStatus === 'lite' ||
        userCtx.subscriptionStatus === 'plus' ||
        userCtx.subscriptionStatus === 'gold';
    const verifiedOnly = hasPaidFilterTier && payload.verifiedOnly === true;
    const lifestyleFilter = hasPaidFilterTier && typeof payload.lifestyleFilter === 'string'
        ? payload.lifestyleFilter.trim().toLowerCase()
        : '';
    const customCity = hasPaidFilterTier && typeof payload.customCity === 'string'
        ? payload.customCity.trim().toLowerCase()
        : '';
    const customCenterLat = hasPaidFilterTier && typeof payload.customCenterLat === 'number'
        ? payload.customCenterLat
        : null;
    const customCenterLng = hasPaidFilterTier && typeof payload.customCenterLng === 'number'
        ? payload.customCenterLng
        : null;
    const deviceOriginLat = typeof payload.originLat === 'number' &&
        Number.isFinite(payload.originLat) &&
        payload.originLat >= -90 &&
        payload.originLat <= 90
        ? payload.originLat
        : null;
    const deviceOriginLng = typeof payload.originLng === 'number' &&
        Number.isFinite(payload.originLng) &&
        payload.originLng <= 180 &&
        payload.originLng >= -180
        ? payload.originLng
        : null;
    const nearMeOnly = payload.nearMeOnly === true;
    if (maxAge < minAge) {
        throw new https_1.HttpsError('invalid-argument', 'maxAge cannot be less than minAge.');
    }
    if (limits.requireFaceVerification && userCtx.data.isVerified !== true) {
        return {
            profiles: [],
            dailyLikeLimit: userCtx.subscriptionStatus === 'free'
                ? limits.freeDailyLikeLimit
                : limits.premiumDailyLikeLimit,
            likesUsedToday: typeof usageSnap.data()?.likesUsed === 'number' ? usageSnap.data().likesUsed : 0,
            likesRemainingToday: 0,
            subscriptionStatus: userCtx.subscriptionStatus,
            faceVerificationRequired: true,
        };
    }
    const myPhone = typeof userCtx.data.phoneNumber === 'string' ? userCtx.data.phoneNumber.trim() : '';
    const myBlockedPhones = new Set(Array.isArray(userCtx.data.blockedPhoneNumbers)
        ? userCtx.data.blockedPhoneNumbers
        : []);
    const excludedIds = new Set([userCtx.uid]);
    swipesSnap.docs.forEach((d) => {
        const target = d.data().targetUserId;
        if (typeof target === 'string')
            excludedIds.add(target);
    });
    blocksOutSnap.docs.forEach((d) => {
        const blocked = d.data().blockedUserId;
        if (typeof blocked === 'string')
            excludedIds.add(blocked);
    });
    blocksInSnap.docs.forEach((d) => {
        const blocker = d.data().blockerId;
        if (typeof blocker === 'string')
            excludedIds.add(blocker);
    });
    const myLoc = myLocSnap.exists ? myLocSnap.data() : undefined;
    const userLocationObj = userCtx.data.location && typeof userCtx.data.location === 'object'
        ? userCtx.data.location
        : undefined;
    const myCity = String(myLoc?.city ?? userLocationObj?.city ?? '')
        .trim()
        .toLowerCase();
    const originLat = customCenterLat ?? deviceOriginLat ?? (typeof myLoc?.lat === 'number' ? myLoc.lat : null);
    const originLng = customCenterLng ?? deviceOriginLng ?? (typeof myLoc?.lng === 'number' ? myLoc.lng : null);
    const candidatesSnap = await firebaseAdmin_1.db
        .collection('users')
        .where('accountStatus', '==', 'active')
        .limit(100)
        .get();
    const filteredCandidates = [];
    for (const docSnap of candidatesSnap.docs) {
        if (excludedIds.has(docSnap.id)) {
            continue;
        }
        const candidate = docSnap.data();
        // Only show members who completed registration AND created their dating profile
        if (candidate.registrationCompleted !== true) {
            continue;
        }
        const rawPhotosForCheck = Array.isArray(candidate.photos) ? candidate.photos : [];
        const hasPhoto = rawPhotosForCheck.some((p) => Boolean(p && p.url));
        const hasBio = typeof candidate.bio === 'string' && candidate.bio.trim().length > 0;
        const hasCityAndInterests = typeof candidate.location?.city === 'string' &&
            candidate.location.city.trim().length > 0 &&
            Array.isArray(candidate.interests) &&
            candidate.interests.length > 0;
        const hasCreatedProfile = (typeof candidate.profileCompletion === 'number' && candidate.profileCompletion > 0) ||
            candidate.onboardingCompleted === true ||
            hasPhoto ||
            hasBio ||
            hasCityAndInterests;
        if (!hasCreatedProfile) {
            continue;
        }
        // Safety screening: exclude flagged repeat offenders or high-risk profiles
        if (candidate.safetyScreeningStatus === 'flagged' ||
            candidate.safetyRiskLevel === 'high') {
            continue;
        }
        // India Privacy Push: mutual exclusion for pre-blocked phone contacts (family/colleagues/exes)
        const candidatePhone = typeof candidate.phoneNumber === 'string' ? candidate.phoneNumber.trim() : '';
        const candidateBlockedPhones = Array.isArray(candidate.blockedPhoneNumbers)
            ? candidate.blockedPhoneNumbers
            : [];
        if ((candidatePhone && myBlockedPhones.has(candidatePhone)) ||
            (myPhone && candidateBlockedPhones.includes(myPhone))) {
            continue;
        }
        if (verifiedOnly && candidate.isVerified !== true) {
            continue;
        }
        const age = typeof candidate.age === 'number' ? candidate.age : null;
        if (age !== null && (age < minAge || age > maxAge)) {
            continue;
        }
        const gender = typeof candidate.gender === 'string' ? candidate.gender : '';
        if (interestedIn.length > 0 && !interestedIn.includes(gender)) {
            continue;
        }
        if (lifestyleFilter) {
            const lifestyleStr = JSON.stringify(candidate.lifestyle ?? {}).toLowerCase();
            if (!lifestyleStr.includes(lifestyleFilter)) {
                continue;
            }
        }
        const candCityLower = String(candidate.location?.city ?? '').trim().toLowerCase();
        if (customCity && candCityLower !== customCity) {
            continue;
        }
        const candidateInterests = Array.isArray(candidate.interests)
            ? candidate.interests
            : [];
        if (filterInterests.length > 0 &&
            !filterInterests.some((item) => candidateInterests.includes(item))) {
            continue;
        }
        filteredCandidates.push({
            uid: docSnap.id,
            candidate,
            candCityLower,
            age,
            gender,
            candidateInterests,
        });
    }
    // Fetch location coordinates for all passing candidates in parallel rather than sequentially.
    const locationByUid = new Map();
    if (originLat !== null && originLng !== null && filteredCandidates.length > 0) {
        const locSnaps = await Promise.all(filteredCandidates.map((item) => firebaseAdmin_1.db.collection('userLocations').doc(item.uid).get()));
        locSnaps.forEach((snap, idx) => {
            locationByUid.set(filteredCandidates[idx].uid, snap.data());
        });
    }
    const cards = [];
    for (const { uid: candidateUid, candidate, candCityLower, age, gender, candidateInterests, } of filteredCandidates) {
        let distanceKm = null;
        if (originLat !== null && originLng !== null) {
            const candLoc = locationByUid.get(candidateUid);
            if (candLoc && typeof candLoc.lat === 'number' && typeof candLoc.lng === 'number') {
                distanceKm = (0, geo_1.calculateDistanceKm)(originLat, originLng, candLoc.lat, candLoc.lng);
                if (distanceKm > maxDistanceKm) {
                    continue;
                }
            }
            else if (nearMeOnly && (!myCity || candCityLower !== myCity)) {
                continue;
            }
        }
        else if (nearMeOnly && myCity && candCityLower !== myCity) {
            continue;
        }
        const rawPhotos = Array.isArray(candidate.photos) ? candidate.photos : [];
        const safePhotos = rawPhotos
            .filter((p) => Boolean(p && p.url))
            .map((p, idx) => ({
            id: String(p.id ?? idx),
            url: String(p.url),
            order: typeof p.order === 'number' ? p.order : idx,
        }));
        const candidateLoc = candidate.location && typeof candidate.location === 'object'
            ? candidate.location
            : undefined;
        cards.push({
            uid: candidateUid,
            displayName: String(candidate.displayName ?? candidate.firstName ?? 'Member'),
            age,
            gender,
            bio: String(candidate.bio ?? ''),
            jobTitle: String(candidate.jobTitle ?? ''),
            education: String(candidate.education ?? ''),
            heightCm: typeof candidate.heightCm === 'number' ? candidate.heightCm : null,
            interests: candidateInterests,
            hobbies: Array.isArray(candidate.hobbies) ? candidate.hobbies : [],
            lifestyle: candidate.lifestyle && typeof candidate.lifestyle === 'object'
                ? candidate.lifestyle
                : {},
            city: String(candidateLoc?.city ?? ''),
            country: String(candidateLoc?.country ?? ''),
            distanceKm,
            photos: safePhotos,
            isVerified: candidate.isVerified === true,
        });
    }
    // Sort Near Me matches closest-first (GPS distance ascending, then same-city priority)
    cards.sort((a, b) => {
        if (a.distanceKm !== null && b.distanceKm !== null) {
            return a.distanceKm - b.distanceKm;
        }
        if (a.distanceKm !== null)
            return -1;
        if (b.distanceKm !== null)
            return 1;
        const aSameCity = Boolean(myCity && a.city.trim().toLowerCase() === myCity);
        const bSameCity = Boolean(myCity && b.city.trim().toLowerCase() === myCity);
        if (aSameCity !== bSameCity)
            return aSameCity ? -1 : 1;
        return 0;
    });
    const topCards = cards.slice(0, 25);
    const dailyLimit = userCtx.subscriptionStatus === 'free'
        ? limits.freeDailyLikeLimit
        : limits.premiumDailyLikeLimit;
    const likesUsedToday = typeof usageSnap.data()?.likesUsed === 'number' ? usageSnap.data().likesUsed : 0;
    return {
        profiles: topCards,
        dailyLikeLimit: dailyLimit,
        likesUsedToday,
        likesRemainingToday: Math.max(0, dailyLimit - likesUsedToday),
        subscriptionStatus: userCtx.subscriptionStatus,
        faceVerificationRequired: false,
        activeCity: String(myLoc?.city ?? userLocationObj?.city ?? ''),
        locationActive: originLat !== null && originLng !== null,
    };
}
exports.getDiscoveryFeed = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleGetDiscoveryFeed(request.auth?.uid, request.data));
//# sourceMappingURL=discovery.js.map