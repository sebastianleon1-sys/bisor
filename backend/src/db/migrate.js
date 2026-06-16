const fs = require("fs");
const path = require("path");
const pool = require("./pool");

async function migrate() {
  try {
    const migrationsDir = path.join(__dirname, "migrations");
    const files = fs
      .readdirSync(migrationsDir)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    for (const file of files) {
      const filePath = path.join(migrationsDir, file);
      const sql = fs.readFileSync(filePath, "utf8");

      console.log(`Ejecutando migración: ${file}`);
      await pool.query(sql);
    }

    console.log("Migraciones ejecutadas correctamente.");
    process.exit(0);
  } catch (error) {
    console.error("Error ejecutando migraciones:", error);
    process.exit(1);
  }
}

migrate();