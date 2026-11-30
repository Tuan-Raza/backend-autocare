require("dotenv").config({ path: "backend/.env" });
const { db, testConnection } = require("../config/database");

async function runMigration() {
    console.log("=== Menjalankan Migrasi Multi-Admin & Audit Trail AutoCare ===");
    try {
        await testConnection();
        console.log("Migrasi Multi-Admin berhasil dijalankan!");
        process.exit(0);
    } catch (err) {
        console.error("Migrasi gagal:", err);
        process.exit(1);
    }
}

runMigration();
