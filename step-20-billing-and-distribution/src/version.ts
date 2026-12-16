// Step 18: the release this code is, shown to every client as serverInfo.version. It is always equal
// to package.json's version (test/build/version.test.ts), each deploy tags its Worker version with it
// (scripts/deploy.ts), and CHANGELOG.md says what each release changed (RELEASE.md).
export const SERVER_VERSION = "1.2.0";
