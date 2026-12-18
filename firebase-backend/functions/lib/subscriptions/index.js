"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyGooglePlayPurchase = exports.verifyApplePurchase = exports.googlePlayRtdnWebhook = exports.appleServerNotificationWebhook = exports.adminListSubscriptions = exports.subscriptionsModule = void 0;
const module_1 = require("../types/module");
exports.subscriptionsModule = (0, module_1.createModuleDescriptor)('subscriptions');
var billingService_1 = require("./billingService");
Object.defineProperty(exports, "adminListSubscriptions", { enumerable: true, get: function () { return billingService_1.adminListSubscriptions; } });
Object.defineProperty(exports, "appleServerNotificationWebhook", { enumerable: true, get: function () { return billingService_1.appleServerNotificationWebhook; } });
Object.defineProperty(exports, "googlePlayRtdnWebhook", { enumerable: true, get: function () { return billingService_1.googlePlayRtdnWebhook; } });
Object.defineProperty(exports, "verifyApplePurchase", { enumerable: true, get: function () { return billingService_1.verifyApplePurchase; } });
Object.defineProperty(exports, "verifyGooglePlayPurchase", { enumerable: true, get: function () { return billingService_1.verifyGooglePlayPurchase; } });
//# sourceMappingURL=index.js.map