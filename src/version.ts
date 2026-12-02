// The version of Imennyk: one number in `package.json`, the same in `.claude-plugin/plugin.json` and
// `.claude-plugin/marketplace.json` (a test keeps them equal). The skill's scripts are built with it.
import pkg from "../package.json" with { type: "json" };

export const VERSION: string = pkg.version;
