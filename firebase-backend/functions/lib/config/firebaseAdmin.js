"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.storage = exports.auth = exports.db = exports.adminApp = void 0;
exports.getFirebaseAdmin = getFirebaseAdmin;
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const storage_1 = require("firebase-admin/storage");
/**
 * Ensures the Firebase Admin SDK is initialized lazily and at most once.
 */
function getFirebaseAdmin() {
    if ((0, app_1.getApps)().length > 0) {
        return (0, app_1.getApp)();
    }
    return (0, app_1.initializeApp)();
}
function createLazyProxy(factory) {
    let instance = null;
    const resolve = () => {
        if (!instance) {
            instance = factory();
        }
        return instance;
    };
    return new Proxy({}, {
        get(_target, prop, receiver) {
            const targetObj = resolve();
            const value = Reflect.get(targetObj, prop, receiver);
            return typeof value === 'function' ? value.bind(targetObj) : value;
        },
    });
}
let cachedFirestore = null;
let cachedAuth = null;
let cachedStorage = null;
exports.adminApp = createLazyProxy(() => getFirebaseAdmin());
exports.db = createLazyProxy(() => {
    if (!cachedFirestore)
        cachedFirestore = (0, firestore_1.getFirestore)(getFirebaseAdmin());
    return cachedFirestore;
});
exports.auth = createLazyProxy(() => {
    if (!cachedAuth)
        cachedAuth = (0, auth_1.getAuth)(getFirebaseAdmin());
    return cachedAuth;
});
exports.storage = createLazyProxy(() => {
    if (!cachedStorage)
        cachedStorage = (0, storage_1.getStorage)(getFirebaseAdmin());
    return cachedStorage;
});
//# sourceMappingURL=firebaseAdmin.js.map