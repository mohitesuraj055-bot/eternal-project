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
exports.analyzeSelfieFrame = void 0;
exports.analyzeHumanSelfieBase64 = analyzeHumanSelfieBase64;
exports.handleAnalyzeSelfieFrame = handleAnalyzeSelfieFrame;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const node_url_1 = require("node:url");
const https_1 = require("firebase-functions/v2/https");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
let humanPromise = null;
function resolvePackageRoot(pkgName) {
    // Check local node_modules relative to compiled lib/users or src/users
    const candidates = [
        path.resolve(__dirname, '../../node_modules', pkgName),
        path.resolve(process.cwd(), 'node_modules', pkgName),
        path.resolve(process.cwd(), 'functions/node_modules', pkgName),
    ];
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }
    throw new Error(`Unable to locate package directory for ${pkgName}`);
}
async function getHumanDetector() {
    if (!humanPromise) {
        humanPromise = (async () => {
            const humanRoot = resolvePackageRoot('@vladmandic/human');
            const wasmRoot = resolvePackageRoot('@tensorflow/tfjs-backend-wasm');
            // eslint-disable-next-line @typescript-eslint/no-var-requires
            const { Human } = require(path.join(humanRoot, 'dist/human.node-wasm.js'));
            const wasmBaseUrl = (0, node_url_1.pathToFileURL)(path.join(wasmRoot, 'dist')).href + '/';
            const modelBaseUrl = (0, node_url_1.pathToFileURL)(path.join(humanRoot, 'models')).href + '/';
            const human = new Human({
                backend: 'wasm',
                wasmPath: wasmBaseUrl,
                modelBasePath: modelBaseUrl,
                debug: false,
                async: true,
                warmup: 'none',
                filter: { enabled: false },
                face: {
                    enabled: true,
                    detector: {
                        enabled: true,
                        rotation: false,
                        maxDetected: 2,
                        minConfidence: 0.45,
                    },
                    mesh: { enabled: false },
                    iris: { enabled: false },
                    description: { enabled: true },
                    emotion: { enabled: false },
                    antispoof: { enabled: true },
                    liveness: { enabled: true },
                },
                body: { enabled: false },
                hand: { enabled: false },
                object: { enabled: false },
                gesture: { enabled: false },
                segmentation: { enabled: false },
            });
            const originalFetch = globalThis.fetch;
            globalThis.fetch = (async (input, init) => {
                const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
                if (rawUrl.startsWith('file://')) {
                    const data = await fs.promises.readFile((0, node_url_1.fileURLToPath)(rawUrl));
                    return new Response(data, { status: 200 });
                }
                return originalFetch(input, init);
            });
            try {
                await human.load();
            }
            finally {
                globalThis.fetch = originalFetch;
            }
            return human;
        })();
    }
    return humanPromise;
}
/**
 * Computes average luma and luminance standard deviation to reject solid walls, covered lenses,
 * or completely dark frames before running ML inference.
 */
function checkImageVariance(rgba, width, height) {
    const totalPixels = width * height;
    const step = Math.max(1, Math.floor(totalPixels / 2500));
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let p = 0; p < totalPixels; p += step) {
        const idx = p * 4;
        const luma = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
        sum += luma;
        sumSq += luma * luma;
        count += 1;
    }
    const meanLuma = count > 0 ? sum / count : 0;
    const variance = count > 0 ? Math.max(0, sumSq / count - meanLuma * meanLuma) : 0;
    return { meanLuma, stdLuma: Math.sqrt(variance) };
}
/**
 * Runs BlazeFace human face detection + antispoof + liveness + gender prediction on a JPEG buffer.
 * Rejects blank walls, trees, chairs, animals, and non-human objects.
 */
async function analyzeHumanSelfieBase64(rawBase64) {
    const stripped = rawBase64.replace(/^data:image\/\w+;base64,/i, '').trim();
    if (!stripped || stripped.length < 100) {
        throw new https_1.HttpsError('invalid-argument', 'Valid camera frame data is required.');
    }
    const buffer = Buffer.from(stripped, 'base64');
    if (buffer.length > 5 * 1024 * 1024) {
        throw new https_1.HttpsError('invalid-argument', 'Camera frame exceeds maximum allowed size.');
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const jpeg = require('jpeg-js');
    let decoded;
    try {
        decoded = jpeg.decode(buffer, { useTArray: true });
    }
    catch {
        throw new https_1.HttpsError('invalid-argument', 'Unable to decode JPEG camera frame.');
    }
    const { width, height, data: rgba } = decoded;
    if (!width || !height || width < 64 || height < 64) {
        return {
            faceDetected: false,
            isRealHuman: false,
            detectedGender: null,
            genderScore: 0,
            confidence: 0,
            realScore: 0,
            liveScore: 0,
            faceBoxRatio: 0,
            detectorEngine: 'human-blazeface-liveness',
            reasonCode: 'poor_lighting',
            message: 'Camera frame resolution is too low. Hold your phone steady in good light.',
        };
    }
    const { meanLuma, stdLuma } = checkImageVariance(rgba, width, height);
    if (meanLuma < 24) {
        return {
            faceDetected: false,
            isRealHuman: false,
            detectedGender: null,
            genderScore: 0,
            confidence: 0,
            realScore: 0,
            liveScore: 0,
            faceBoxRatio: 0,
            detectorEngine: 'human-blazeface-liveness',
            reasonCode: 'poor_lighting',
            message: 'Too dark. Move to a well-lit area so your face is clearly visible.',
        };
    }
    if (stdLuma < 8) {
        return {
            faceDetected: false,
            isRealHuman: false,
            detectedGender: null,
            genderScore: 0,
            confidence: 0,
            realScore: 0,
            liveScore: 0,
            faceBoxRatio: 0,
            detectorEngine: 'human-blazeface-liveness',
            reasonCode: 'no_face',
            message: 'Flat wall or blank surface detected. Show a real human face inside the circle.',
        };
    }
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
        rgb[j] = rgba[i];
        rgb[j + 1] = rgba[i + 1];
        rgb[j + 2] = rgba[i + 2];
    }
    const human = await getHumanDetector();
    const tensor = human.tf.tensor3d(rgb, [height, width, 3], 'int32');
    let faces = [];
    try {
        const result = await human.detect(tensor);
        faces = Array.isArray(result.face) ? result.face : [];
    }
    finally {
        human.tf.dispose(tensor);
    }
    if (faces.length === 0) {
        return {
            faceDetected: false,
            isRealHuman: false,
            detectedGender: null,
            genderScore: 0,
            confidence: 0,
            realScore: 0,
            liveScore: 0,
            faceBoxRatio: 0,
            detectorEngine: 'human-blazeface-liveness',
            reasonCode: 'no_face',
            message: 'No real person detected (avoid walls, trees, chairs, or objects). Place your face inside the circle.',
        };
    }
    const primary = faces[0];
    const confidence = Number((primary.faceScore ?? primary.boxScore ?? primary.score ?? 0).toFixed(3));
    const realScore = Number((primary.real ?? 0.5).toFixed(3));
    const liveScore = Number((primary.live ?? 0.5).toFixed(3));
    const genderScore = Number((primary.genderScore ?? 0).toFixed(3));
    const box = primary.box ?? [0, 0, 0, 0];
    const [bx, by, bw, bh] = box;
    const faceBoxRatio = Number((Math.max(bw / width, bh / height)).toFixed(3));
    const centerX = (bx + bw / 2) / width;
    const centerY = (by + bh / 2) / height;
    const detectedGender = primary.gender === 'male' ? 'man' : primary.gender === 'female' ? 'woman' : 'person';
    if (confidence < 0.5) {
        return {
            faceDetected: false,
            isRealHuman: false,
            detectedGender: null,
            genderScore,
            confidence,
            realScore,
            liveScore,
            faceBoxRatio,
            detectorEngine: 'human-blazeface-liveness',
            reasonCode: 'no_face',
            message: 'Could not confirm a clear human face. Look directly at the camera.',
        };
    }
    if (faceBoxRatio < 0.14) {
        return {
            faceDetected: true,
            isRealHuman: false,
            detectedGender,
            genderScore,
            confidence,
            realScore,
            liveScore,
            faceBoxRatio,
            detectorEngine: 'human-blazeface-liveness',
            reasonCode: 'too_far',
            message: 'Move closer so your face fills the circle.',
        };
    }
    if (centerX < 0.16 || centerX > 0.84 || centerY < 0.14 || centerY > 0.86) {
        return {
            faceDetected: true,
            isRealHuman: false,
            detectedGender,
            genderScore,
            confidence,
            realScore,
            liveScore,
            faceBoxRatio,
            detectorEngine: 'human-blazeface-liveness',
            reasonCode: 'off_center',
            message: 'Center your face inside the circle.',
        };
    }
    if (primary.real !== undefined && primary.real < 0.25) {
        return {
            faceDetected: true,
            isRealHuman: false,
            detectedGender,
            genderScore,
            confidence,
            realScore,
            liveScore,
            faceBoxRatio,
            detectorEngine: 'human-blazeface-liveness',
            reasonCode: 'spoof_or_object',
            message: 'Please show a real live person in front of the camera (not a screen or photo).',
        };
    }
    return {
        faceDetected: true,
        isRealHuman: true,
        detectedGender,
        genderScore,
        confidence,
        realScore,
        liveScore,
        faceBoxRatio,
        detectorEngine: 'human-blazeface-liveness',
        reasonCode: 'ok',
        message: `Real human face verified (${detectedGender === 'man' ? 'Man' : detectedGender === 'woman' ? 'Woman' : 'Person'}). Hold steady...`,
    };
}
/**
 * Analyzes a live camera frame for human face alignment & liveness before auto-capture.
 */
async function handleAnalyzeSelfieFrame(uid, data) {
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new https_1.HttpsError('invalid-argument', 'Frame payload must be an object.');
    }
    const imageBase64 = typeof data.imageBase64 === 'string'
        ? data.imageBase64
        : '';
    if (!imageBase64) {
        throw new https_1.HttpsError('invalid-argument', 'imageBase64 is required.');
    }
    return analyzeHumanSelfieBase64(imageBase64);
}
exports.analyzeSelfieFrame = (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => handleAnalyzeSelfieFrame(request.auth?.uid, request.data));
//# sourceMappingURL=faceVerification.js.map