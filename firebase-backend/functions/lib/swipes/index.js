"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.submitSwipe = exports.getDiscoveryFeed = exports.swipesModule = void 0;
const module_1 = require("../types/module");
exports.swipesModule = (0, module_1.createModuleDescriptor)('swipes');
var discovery_1 = require("./discovery");
Object.defineProperty(exports, "getDiscoveryFeed", { enumerable: true, get: function () { return discovery_1.getDiscoveryFeed; } });
var swipeAction_1 = require("./swipeAction");
Object.defineProperty(exports, "submitSwipe", { enumerable: true, get: function () { return swipeAction_1.submitSwipe; } });
//# sourceMappingURL=index.js.map