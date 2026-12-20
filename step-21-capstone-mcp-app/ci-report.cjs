// Temporary: writes every failed test into GitHub's annotations, which can be read without signing in.
const fs = require("node:fs");
const file = process.argv[2];
if (!fs.existsSync(file)) {
  console.log("::error title=No report::vitest wrote no report, so it stopped before the end");
  process.exit(0);
}
const report = JSON.parse(fs.readFileSync(file, "utf8"));
const clean = (text) =>
  String(text)
    .replace(/\u001b\[[0-9;]*m/g, "")
    .split("\n")
    .filter((line) => !/^\s+at .*(node_modules|node:internal)/.test(line))
    .join("\n")
    .slice(0, 1500);
const failed = [];
for (const suite of report.testResults) {
  const name = suite.name.split("/test/").pop();
  const tests = suite.assertionResults.filter((test) => test.status === "failed");
  if (suite.status === "failed" && tests.length === 0) failed.push(`### ${name}\n${clean(suite.message)}`);
  for (const test of tests) failed.push(`### ${name} > ${test.fullName}\n${clean(test.failureMessages.join("\n"))}`);
}
const escape = (text) => text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
console.log(`::notice title=Totals::${report.numPassedTests} passed, ${report.numFailedTests} failed, ${report.numPendingTests} skipped, in ${report.testResults.length} files`);
const all = failed.join("\n\n");
const pieces = [];
for (let at = 0; at < all.length; at += 3800) pieces.push(all.slice(at, at + 3800));
pieces.slice(0, 29).forEach((piece, index) => {
  const level = index < 10 ? "error" : index < 20 ? "warning" : "notice";
  console.log(`::${level} title=Failures part ${String(index + 1).padStart(2, "0")} of ${pieces.length}::${escape(piece)}`);
});
