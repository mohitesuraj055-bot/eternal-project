"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendAdminNotification = exports.removeDeviceToken = exports.registerDeviceToken = exports.listNotificationCampaigns = exports.notificationsModule = void 0;
const module_1 = require("../types/module");
exports.notificationsModule = (0, module_1.createModuleDescriptor)('notifications');
var notificationService_1 = require("./notificationService");
Object.defineProperty(exports, "listNotificationCampaigns", { enumerable: true, get: function () { return notificationService_1.listNotificationCampaigns; } });
Object.defineProperty(exports, "registerDeviceToken", { enumerable: true, get: function () { return notificationService_1.registerDeviceToken; } });
Object.defineProperty(exports, "removeDeviceToken", { enumerable: true, get: function () { return notificationService_1.removeDeviceToken; } });
Object.defineProperty(exports, "sendAdminNotification", { enumerable: true, get: function () { return notificationService_1.sendAdminNotification; } });
//# sourceMappingURL=index.js.map