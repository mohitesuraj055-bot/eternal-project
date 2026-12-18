"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.setTypingStatus = exports.sendMessage = exports.markMessagesRead = exports.messagesModule = void 0;
const module_1 = require("../types/module");
exports.messagesModule = (0, module_1.createModuleDescriptor)('messages');
var chatService_1 = require("./chatService");
Object.defineProperty(exports, "markMessagesRead", { enumerable: true, get: function () { return chatService_1.markMessagesRead; } });
Object.defineProperty(exports, "sendMessage", { enumerable: true, get: function () { return chatService_1.sendMessage; } });
Object.defineProperty(exports, "setTypingStatus", { enumerable: true, get: function () { return chatService_1.setTypingStatus; } });
//# sourceMappingURL=index.js.map