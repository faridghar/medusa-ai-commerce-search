const path = require("path");
const bundler = require("@medusajs/admin-bundler");

async function build() {
  await bundler.plugin({
    root: process.cwd(),
    outDir: path.join(process.cwd(), ".medusa/server"),
  });
}

build().catch((err) => {
  console.error("Admin bundle build failed:", err);
  process.exit(1);
});
