require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });
const { db, testConnection } = require("../config/database");
const bcrypt = require("bcryptjs");

async function upsertUser({ nama, email, noHp, password, role }) {
    const emailClean = email.trim().toLowerCase();
    const hashedPassword = await bcrypt.hash(password, 10);

    const [existing] = await db.query(
        "SELECT id FROM users WHERE LOWER(email) = ?",
        [emailClean]
    );

    if (existing.length > 0) {
        await db.query(
            "UPDATE users SET nama = ?, nama_lengkap = ?, no_hp = ?, kontak = ?, password = ?, role = ?, status = 'aktif', is_active = 1 WHERE id = ?",
            [nama, nama, noHp, noHp, hashedPassword, role, existing[0].id]
        );
        return existing[0].id;
    }

    const [result] = await db.query(
        `INSERT INTO users (nama, email, no_hp, password, nama_lengkap, kontak, role, status, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'aktif', 1)`,
        [nama, emailClean, noHp, hashedPassword, nama, noHp, role]
    );
    return result.insertId;
}

async function seedTestUsers() {
    try {
        console.log("=== SEEDING TEST ACCOUNTS (USER, ADMIN, SUPER_ADMIN) ===");
        await testConnection();

        const userId = await upsertUser({
            nama: "Ahmad Test",
            email: "ahmadtest@gmail.com",
            noHp: "081234567891",
            password: "password123",
            role: "user",
        });

        const adminId = await upsertUser({
            nama: "Administrator AutoCare",
            email: "admin@autocare.com",
            noHp: "081234567890",
            password: "admin123",
            role: "admin",
        });

        const superAdminId = await upsertUser({
            nama: "Super Admin AutoCare",
            email: "superadmin@autocare.com",
            noHp: "081234567892",
            password: "admin123",
            role: "super_admin",
        });

        console.log("\nAkun test siap digunakan di Postman:");
        console.log(`- userEmail       : ahmadtest@gmail.com | userPassword: password123 | userId: ${userId}`);
        console.log(`- adminEmail      : admin@autocare.com  | adminPassword: admin123    | id: ${adminId}`);
        console.log(`- superAdminEmail : superadmin@autocare.com | superAdminPassword: admin123 | id: ${superAdminId}`);

        process.exit(0);
    } catch (err) {
        console.error("Gagal seed akun test:", err);
        process.exit(1);
    }
}

seedTestUsers();
