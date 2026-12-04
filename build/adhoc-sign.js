// macOS: we have no Apple Developer ID yet, so sign the app ad-hoc after packaging. Without any signature,
// Apple Silicon Macs refuse to open it ("is damaged"); with an ad-hoc one they only ask the user to allow it once.
const { execSync } = require('child_process');
const path = require('path');
exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== 'darwin') return;
  const app = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  execSync(`codesign --force --deep --sign - "${app}"`, { stdio: 'inherit' });
  execSync(`codesign --verify --deep --strict "${app}"`, { stdio: 'inherit' });
};
