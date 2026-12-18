"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getMyMatches = exports.getLikesYou = exports.matchesModule = void 0;
const module_1 = require("../types/module");
exports.matchesModule = (0, module_1.createModuleDescriptor)('matches');
var matchesService_1 = require("./matchesService");
Object.defineProperty(exports, "getLikesYou", { enumerable: true, get: function () { return matchesService_1.getLikesYou; } });
Object.defineProperty(exports, "getMyMatches", { enumerable: true, get: function () { return matchesService_1.getMyMatches; } });
//# sourceMappingURL=index.js.map