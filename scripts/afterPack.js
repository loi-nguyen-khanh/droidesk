const { execSync } = require('child_process');
const path = require('path');

exports.default = async function (context) {
  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  console.log(`  • Deep ad-hoc code signing app bundle: ${appPath}`);
  try {
    execSync(`codesign --force --deep --sign - "${appPath}"`, { stdio: 'inherit' });
  } catch (e) {
    console.error('Failed to ad-hoc codesign app bundle:', e);
  }
};
