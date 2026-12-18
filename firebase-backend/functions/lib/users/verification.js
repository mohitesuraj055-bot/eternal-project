"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.submitVerification = void 0;
exports.handleSubmitVerification = handleSubmitVerification;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firebaseAdmin_1 = require("../config/firebaseAdmin");
const mongoRepository_1 = require("../db/mongoRepository");
const faceVerification_1 = require("./faceVerification");
const profileValidation_1 = require("./profileValidation");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
/**
 * Submits a private selfie verification request.
 * Always initializes status as 'pending' and never accepts client-supplied approval.
 */
async function handleSubmitVerification(uid, data) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Verification payload must be an object.');
    }
    const payload = data;
    if ('status' in payload || 'isVerified' in payload || 'reviewedBy' in payload) {
        throw new https_1.HttpsError('permission-denied', 'Client cannot supply verification approval or reviewer metadata.');
    }
    const storagePath = typeof payload.storagePath === 'string' ? payload.storagePath.trim() : '';
    const url = typeof payload.url === 'string' ? payload.url.trim() : null;
    const thumbnailUrl = typeof payload.thumbnailUrl === 'string' ? payload.thumbnailUrl.trim() : null;
    const thumbnailStoragePath = typeof payload.thumbnailStoragePath === 'string' ? payload.thumbnailStoragePath.trim() : null;
    const type = payload.type === 'government_id'
        ? 'government_id'
        : payload.type === 'selfie_video'
            ? 'selfie_video'
            : 'selfie_pose';
    const contentType = typeof payload.contentType === 'string' ? payload.contentType.trim().toLowerCase() : '';
    const sizeBytes = Number(payload.sizeBytes);
    const durationSeconds = typeof payload.durationSeconds === 'number' && Number.isFinite(payload.durationSeconds)
        ? Math.max(1, Math.min(30, Math.round(payload.durationSeconds)))
        : type === 'selfie_video'
            ? 5
            : null;
    const imageBase64 = typeof payload.imageBase64 === 'string' ? payload.imageBase64 : '';
    if (!storagePath.startsWith(`verifications/${uid}/`)) {
        throw new https_1.HttpsError('invalid-argument', 'Verification media must reside in your private verification folder.');
    }
    const isVideoMime = profileValidation_1.ALLOWED_VIDEO_MIME_TYPES.includes(contentType);
    const isImageMime = profileValidation_1.ALLOWED_IMAGE_MIME_TYPES.includes(contentType);
    if (!isVideoMime && !isImageMime) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid verification media type. Use JPEG, PNG, WebP, MP4, MOV, or WebM.');
    }
    const maxAllowedBytes = isVideoMime ? profileValidation_1.MAX_VERIFICATION_VIDEO_BYTES : profileValidation_1.MAX_PHOTO_SIZE_BYTES;
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > maxAllowedBytes) {
        throw new https_1.HttpsError('invalid-argument', isVideoMime
            ? 'Verification video size must be under 30 MB.'
            : 'Verification image size must be under 10 MB.');
    }
    const mediaKind = isVideoMime || type === 'selfie_video' ? 'video' : 'image';
    let serverFaceAnalysis = null;
    if (imageBase64) {
        serverFaceAnalysis = await (0, faceVerification_1.analyzeHumanSelfieBase64)(imageBase64);
        if (!serverFaceAnalysis.isRealHuman) {
            throw new https_1.HttpsError('failed-precondition', serverFaceAnalysis.message);
        }
    }
    else if (payload.faceAnalysis &&
        typeof payload.faceAnalysis === 'object' &&
        !Array.isArray(payload.faceAnalysis)) {
        const raw = payload.faceAnalysis;
        serverFaceAnalysis = {
            faceDetected: raw.faceDetected === true,
            isRealHuman: raw.isRealHuman === true,
            detectedGender: raw.detectedGender === 'man' || raw.detectedGender === 'woman' || raw.detectedGender === 'person'
                ? raw.detectedGender
                : null,
            genderScore: Number(raw.genderScore ?? 0) || 0,
            confidence: Number(raw.confidence ?? 0) || 0,
            realScore: Number(raw.realScore ?? 0) || 0,
            liveScore: Number(raw.liveScore ?? 0) || 0,
            faceBoxRatio: Number(raw.faceBoxRatio ?? 0) || 0,
            detectorEngine: typeof raw.detectorEngine === 'string' ? raw.detectorEngine : 'client_live_scan',
            reasonCode: raw.isRealHuman === true ? 'ok' : 'no_face',
            message: typeof raw.message === 'string' ? raw.message : '',
        };
    }
    const userRef = firebaseAdmin_1.db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
        throw new https_1.HttpsError('failed-precondition', 'Complete registration before submitting verification.');
    }
    const userData = userSnap.data() ?? {};
    const userDisplayName = typeof userData.fullName === 'string' && userData.fullName
        ? userData.fullName
        : typeof userData.displayName === 'string'
            ? userData.displayName
            : '';
    const verificationRef = firebaseAdmin_1.db.collection('verifications').doc();
    const now = firestore_1.FieldValue.serverTimestamp();
    const capturedAtIso = new Date().toISOString();
    const selfieVerificationRecord = {
        verificationId: verificationRef.id,
        storagePath,
        url,
        videoUrl: mediaKind === 'video' ? url : null,
        thumbnailUrl,
        thumbnailStoragePath,
        mediaKind,
        contentType,
        durationSeconds,
        status: 'pending',
        faceDetected: serverFaceAnalysis?.faceDetected ?? false,
        detectedGender: serverFaceAnalysis?.detectedGender ?? null,
        confidence: serverFaceAnalysis?.confidence ?? 0,
        realScore: serverFaceAnalysis?.realScore ?? 0,
        liveScore: serverFaceAnalysis?.liveScore ?? 0,
        livenessPassed: serverFaceAnalysis?.isRealHuman ?? false,
        detectorEngine: serverFaceAnalysis?.detectorEngine ?? 'selfie_upload',
        capturedAt: capturedAtIso,
    };
    const batch = firebaseAdmin_1.db.batch();
    batch.set(verificationRef, {
        verificationId: verificationRef.id,
        userId: uid,
        userDisplayName,
        type,
        mediaKind,
        durationSeconds,
        storagePath,
        url,
        videoUrl: mediaKind === 'video' ? url : null,
        thumbnailUrl,
        thumbnailStoragePath,
        contentType,
        sizeBytes,
        faceDetected: selfieVerificationRecord.faceDetected,
        detectedGender: selfieVerificationRecord.detectedGender,
        confidence: selfieVerificationRecord.confidence,
        realScore: selfieVerificationRecord.realScore,
        liveScore: selfieVerificationRecord.liveScore,
        livenessPassed: selfieVerificationRecord.livenessPassed,
        detectorEngine: selfieVerificationRecord.detectorEngine,
        status: 'pending',
        reviewedBy: null,
        rejectionReason: null,
        submittedAt: now,
        reviewedAt: null,
    });
    batch.update(userRef, {
        verificationStatus: 'pending',
        verificationRejectionReason: null,
        selfieVerification: selfieVerificationRecord,
        updatedAt: now,
    });
    await batch.commit();
    await Promise.all([
        (0, mongoRepository_1.syncVerificationToMongo)({
            verificationId: verificationRef.id,
            uid,
            userDisplayName,
            type,
            mediaKind,
            durationSeconds,
            storagePath,
            url,
            videoUrl: mediaKind === 'video' ? url : null,
            thumbnailUrl,
            contentType,
            sizeBytes,
            faceDetected: selfieVerificationRecord.faceDetected,
            detectedGender: selfieVerificationRecord.detectedGender,
            confidence: selfieVerificationRecord.confidence,
            realScore: selfieVerificationRecord.realScore,
            liveScore: selfieVerificationRecord.liveScore,
            livenessPassed: selfieVerificationRecord.livenessPassed,
            detectorEngine: selfieVerificationRecord.detectorEngine,
            status: 'pending',
            reviewedBy: null,
            rejectionReason: null,
        }),
        (0, mongoRepository_1.syncUserFieldsToMongo)(uid, {
            verificationStatus: 'pending',
            verificationRejectionReason: null,
            selfieVerification: selfieVerificationRecord,
        }),
    ]);
    return {
        verificationId: verificationRef.id,
        status: 'pending',
        selfieVerification: selfieVerificationRecord,
    };
}
exports.submitVerification = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleSubmitVerification(request.auth?.uid, request.data));
//# sourceMappingURL=verification.js.map