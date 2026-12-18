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
exports.adminModerateReport = exports.adminListReports = exports.listAdminUserProfiles = exports.reviewVerification = exports.listVerifications = exports.adminListLogs = exports.adminListRoles = exports.adminUpdateUserStatus = exports.adminSearchUsers = exports.getAdminDashboardAnalytics = exports.devEnsureLocalAdmin = exports.assignAdminRole = exports.verifyAdminSession = exports.appleServerNotificationWebhook = exports.googlePlayRtdnWebhook = exports.adminListSubscriptions = exports.verifyApplePurchase = exports.verifyGooglePlayPurchase = exports.listNotificationCampaigns = exports.sendAdminNotification = exports.removeDeviceToken = exports.registerDeviceToken = exports.submitBanAppeal = exports.getMyModerationStatus = exports.getBlockedContacts = exports.unblockContactNumber = exports.blockContactNumbers = exports.submitReport = exports.getBlockedUsers = exports.unblockUser = exports.blockUser = exports.setTypingStatus = exports.markMessagesRead = exports.sendMessage = exports.getLikesYou = exports.getMyMatches = exports.submitSwipe = exports.getDiscoveryFeed = exports.adminDeleteUser = exports.requestAccountDeletion = exports.syncUserLocation = exports.submitVerification = exports.analyzeSelfieFrame = exports.saveProfilePhotos = exports.updateUserPreferences = exports.updateUserProfile = exports.verifyDevPhoneOtp = exports.getRegistrationStatus = exports.registerUser = exports.registeredModules = void 0;
exports.healthCheck = exports.adminReviewBanAppeal = exports.adminListAppeals = exports.adminUpdateAppContent = exports.adminUpdateDiscoverySettings = exports.adminGetReportedConversation = exports.adminListMatches = exports.adminModeratePhoto = void 0;
const https_1 = require("firebase-functions/v2/https");
const module_1 = require("./types/module");
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
exports.registeredModules = [
    (0, module_1.createModuleDescriptor)('users'),
    (0, module_1.createModuleDescriptor)('swipes'),
    (0, module_1.createModuleDescriptor)('matches'),
    (0, module_1.createModuleDescriptor)('messages'),
    (0, module_1.createModuleDescriptor)('reports'),
    (0, module_1.createModuleDescriptor)('notifications'),
    (0, module_1.createModuleDescriptor)('subscriptions'),
    (0, module_1.createModuleDescriptor)('admin'),
];
function lazyCall(loader, exportName) {
    return (0, https_1.onCall)({ enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
        const mod = (await loader());
        return mod[exportName].run(request);
    });
}
function lazyRequest(loader, exportName) {
    return (0, https_1.onRequest)(async (req, res) => {
        const mod = (await loader());
        await mod[exportName](req, res);
    });
}
// Users module
exports.registerUser = lazyCall(() => Promise.resolve().then(() => __importStar(require('./users/registration'))), 'registerUser');
exports.getRegistrationStatus = lazyCall(() => Promise.resolve().then(() => __importStar(require('./users/registration'))), 'getRegistrationStatus');
exports.verifyDevPhoneOtp = lazyCall(() => Promise.resolve().then(() => __importStar(require('./users/devOtp'))), 'verifyDevPhoneOtp');
exports.updateUserProfile = lazyCall(() => Promise.resolve().then(() => __importStar(require('./users/profile'))), 'updateUserProfile');
exports.updateUserPreferences = lazyCall(() => Promise.resolve().then(() => __importStar(require('./users/profile'))), 'updateUserPreferences');
exports.saveProfilePhotos = lazyCall(() => Promise.resolve().then(() => __importStar(require('./users/profile'))), 'saveProfilePhotos');
exports.analyzeSelfieFrame = lazyCall(() => Promise.resolve().then(() => __importStar(require('./users/faceVerification'))), 'analyzeSelfieFrame');
exports.submitVerification = lazyCall(() => Promise.resolve().then(() => __importStar(require('./users/verification'))), 'submitVerification');
exports.syncUserLocation = lazyCall(() => Promise.resolve().then(() => __importStar(require('./users/profile'))), 'syncUserLocation');
exports.requestAccountDeletion = lazyCall(() => Promise.resolve().then(() => __importStar(require('./users/accountDeletion'))), 'requestAccountDeletion');
exports.adminDeleteUser = lazyCall(() => Promise.resolve().then(() => __importStar(require('./users/accountDeletion'))), 'adminDeleteUser');
// Swipes & Discovery module
exports.getDiscoveryFeed = lazyCall(() => Promise.resolve().then(() => __importStar(require('./swipes/discovery'))), 'getDiscoveryFeed');
exports.submitSwipe = lazyCall(() => Promise.resolve().then(() => __importStar(require('./swipes/swipeAction'))), 'submitSwipe');
// Matches module
exports.getMyMatches = lazyCall(() => Promise.resolve().then(() => __importStar(require('./matches/matchesService'))), 'getMyMatches');
exports.getLikesYou = lazyCall(() => Promise.resolve().then(() => __importStar(require('./matches/matchesService'))), 'getLikesYou');
// Messages module
exports.sendMessage = lazyCall(() => Promise.resolve().then(() => __importStar(require('./messages/chatService'))), 'sendMessage');
exports.markMessagesRead = lazyCall(() => Promise.resolve().then(() => __importStar(require('./messages/chatService'))), 'markMessagesRead');
exports.setTypingStatus = lazyCall(() => Promise.resolve().then(() => __importStar(require('./messages/chatService'))), 'setTypingStatus');
// Reports, Privacy Contacts & Appeals module
exports.blockUser = lazyCall(() => Promise.resolve().then(() => __importStar(require('./reports/safetyService'))), 'blockUser');
exports.unblockUser = lazyCall(() => Promise.resolve().then(() => __importStar(require('./reports/safetyService'))), 'unblockUser');
exports.getBlockedUsers = lazyCall(() => Promise.resolve().then(() => __importStar(require('./reports/safetyService'))), 'getBlockedUsers');
exports.submitReport = lazyCall(() => Promise.resolve().then(() => __importStar(require('./reports/safetyService'))), 'submitReport');
exports.blockContactNumbers = lazyCall(() => Promise.resolve().then(() => __importStar(require('./reports/safetyService'))), 'blockContactNumbers');
exports.unblockContactNumber = lazyCall(() => Promise.resolve().then(() => __importStar(require('./reports/safetyService'))), 'unblockContactNumber');
exports.getBlockedContacts = lazyCall(() => Promise.resolve().then(() => __importStar(require('./reports/safetyService'))), 'getBlockedContacts');
exports.getMyModerationStatus = lazyCall(() => Promise.resolve().then(() => __importStar(require('./reports/safetyService'))), 'getMyModerationStatus');
exports.submitBanAppeal = lazyCall(() => Promise.resolve().then(() => __importStar(require('./reports/safetyService'))), 'submitBanAppeal');
// Notifications module
exports.registerDeviceToken = lazyCall(() => Promise.resolve().then(() => __importStar(require('./notifications/notificationService'))), 'registerDeviceToken');
exports.removeDeviceToken = lazyCall(() => Promise.resolve().then(() => __importStar(require('./notifications/notificationService'))), 'removeDeviceToken');
exports.sendAdminNotification = lazyCall(() => Promise.resolve().then(() => __importStar(require('./notifications/notificationService'))), 'sendAdminNotification');
exports.listNotificationCampaigns = lazyCall(() => Promise.resolve().then(() => __importStar(require('./notifications/notificationService'))), 'listNotificationCampaigns');
// Subscriptions module
exports.verifyGooglePlayPurchase = lazyCall(() => Promise.resolve().then(() => __importStar(require('./subscriptions/billingService'))), 'verifyGooglePlayPurchase');
exports.verifyApplePurchase = lazyCall(() => Promise.resolve().then(() => __importStar(require('./subscriptions/billingService'))), 'verifyApplePurchase');
exports.adminListSubscriptions = lazyCall(() => Promise.resolve().then(() => __importStar(require('./subscriptions/billingService'))), 'adminListSubscriptions');
exports.googlePlayRtdnWebhook = lazyRequest(() => Promise.resolve().then(() => __importStar(require('./subscriptions/billingService'))), 'googlePlayRtdnWebhook');
exports.appleServerNotificationWebhook = lazyRequest(() => Promise.resolve().then(() => __importStar(require('./subscriptions/billingService'))), 'appleServerNotificationWebhook');
// Admin module
exports.verifyAdminSession = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/auth'))), 'verifyAdminSession');
exports.assignAdminRole = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/auth'))), 'assignAdminRole');
exports.devEnsureLocalAdmin = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/auth'))), 'devEnsureLocalAdmin');
exports.getAdminDashboardAnalytics = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/dashboardAndUsers'))), 'getAdminDashboardAnalytics');
exports.adminSearchUsers = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/dashboardAndUsers'))), 'adminSearchUsers');
exports.adminUpdateUserStatus = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/dashboardAndUsers'))), 'adminUpdateUserStatus');
exports.adminListRoles = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/dashboardAndUsers'))), 'adminListRoles');
exports.adminListLogs = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/dashboardAndUsers'))), 'adminListLogs');
exports.listVerifications = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/verification'))), 'listVerifications');
exports.reviewVerification = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/verification'))), 'reviewVerification');
exports.listAdminUserProfiles = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/verification'))), 'listAdminUserProfiles');
exports.adminListReports = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/moderationAndContent'))), 'adminListReports');
exports.adminModerateReport = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/moderationAndContent'))), 'adminModerateReport');
exports.adminModeratePhoto = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/moderationAndContent'))), 'adminModeratePhoto');
exports.adminListMatches = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/moderationAndContent'))), 'adminListMatches');
exports.adminGetReportedConversation = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/moderationAndContent'))), 'adminGetReportedConversation');
exports.adminUpdateDiscoverySettings = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/moderationAndContent'))), 'adminUpdateDiscoverySettings');
exports.adminUpdateAppContent = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/moderationAndContent'))), 'adminUpdateAppContent');
exports.adminListAppeals = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/moderationAndContent'))), 'adminListAppeals');
exports.adminReviewBanAppeal = lazyCall(() => Promise.resolve().then(() => __importStar(require('./admin/moderationAndContent'))), 'adminReviewBanAppeal');
/**
 * Health check endpoint verifying Firebase Admin initialization
 * and all 8 registered domain modules.
 */
exports.healthCheck = (0, https_1.onRequest)(async (_req, res) => {
    const [{ adminApp }, { getMongoHealth }] = await Promise.all([
        Promise.resolve().then(() => __importStar(require('./config/firebaseAdmin'))),
        Promise.resolve().then(() => __importStar(require('./config/mongo'))),
    ]);
    const mongo = await getMongoHealth();
    res.status(200).json({
        ok: true,
        service: 'eternal-dating-functions',
        firebaseApp: adminApp.name,
        mongo,
        modules: exports.registeredModules,
    });
});
//# sourceMappingURL=index.js.map