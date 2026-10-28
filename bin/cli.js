#!/usr/bin/env node

const path = require("path");
const fs = require("fs");

async function main() {
  const distPath = path.join(__dirname, "../dist/scripts/setup.js");

  if (!fs.existsSync(distPath)) {
    // If running in development without dist, build on the fly or prompt
    console.error(
      "\n❌ Error: Distribution files not found.\n" +
      "Please build the project first by running:\n" +
      "  npm run build\n"
    );
    process.exit(1);
  }

  const { runSetupCli } = require(distPath);
  await runSetupCli(process.argv.slice(2));
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`\n❌ Setup error: ${err.message || err}`);
    process.exit(1);
  });
}

module.exports = { main };
