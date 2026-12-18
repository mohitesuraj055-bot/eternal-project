"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.unblockUser = exports.unblockContactNumber = exports.submitReport = exports.submitBanAppeal = exports.getMyModerationStatus = exports.getBlockedUsers = exports.getBlockedContacts = exports.blockUser = exports.blockContactNumbers = exports.reportsModule = void 0;
const module_1 = require("../types/module");
exports.reportsModule = (0, module_1.createModuleDescriptor)('reports');
var safetyService_1 = require("./safetyService");
Object.defineProperty(exports, "blockContactNumbers", { enumerable: true, get: function () { return safetyService_1.blockContactNumbers; } });
Object.defineProperty(exports, "blockUser", { enumerable: true, get: function () { return safetyService_1.blockUser; } });
Object.defineProperty(exports, "getBlockedContacts", { enumerable: true, get: function () { return safetyService_1.getBlockedContacts; } });
Object.defineProperty(exports, "getBlockedUsers", { enumerable: true, get: function () { return safetyService_1.getBlockedUsers; } });
Object.defineProperty(exports, "getMyModerationStatus", { enumerable: true, get: function () { return safetyService_1.getMyModerationStatus; } });
Object.defineProperty(exports, "submitBanAppeal", { enumerable: true, get: function () { return safetyService_1.submitBanAppeal; } });
Object.defineProperty(exports, "submitReport", { enumerable: true, get: function () { return safetyService_1.submitReport; } });
Object.defineProperty(exports, "unblockContactNumber", { enumerable: true, get: function () { return safetyService_1.unblockContactNumber; } });
Object.defineProperty(exports, "unblockUser", { enumerable: true, get: function () { return safetyService_1.unblockUser; } });
//# sourceMappingURL=index.js.map