
const mysql = require("mysql2/promise");

const db = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: process.env.DB_PORT,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
});

const ensureColumn = async (connection, table, column, definition) => {
    const [cols] = await connection.query(
        "SHOW COLUMNS FROM ?? LIKE ?",
        [table, column]
    );

    if (cols.length === 0) {
        await connection.query(
            `ALTER TABLE ?? ADD COLUMN ?? ${definition}`,
            [table, column]
        );
    }
};

const testConnection = async () => {
    let connection;

    try {
        connection = await db.getConnection();
        console.log("Database connection successful!");

        try {
            // Migration email verification
            await connection.query(
                "ALTER TABLE email_verifications MODIFY COLUMN kode VARCHAR(255) NOT NULL"
            );
            await ensureColumn(
                connection,
                "email_verifications",
                "attempts",
                "INT DEFAULT 0"
            );

            // Migration password reset
            await connection.query(
                "ALTER TABLE password_resets MODIFY COLUMN kode VARCHAR(255) NOT NULL"
            );
            await ensureColumn(
                connection,
                "password_resets",
                "attempts",
                "INT DEFAULT 0"
            );

            // Migration email changes
            await connection.query(
                "ALTER TABLE email_changes MODIFY COLUMN kode VARCHAR(255) NOT NULL"
            );
            await ensureColumn(
                connection,
                "email_changes",
                "attempts",
                "INT DEFAULT 0"
            );

            // Migration Admin Panel & Super Admin (Multi-Admin)
            await ensureColumn(
                connection,
                "users",
                "role",
                "VARCHAR(50) NOT NULL DEFAULT 'user'"
            );

            // Perluas tipe kolom role jika sebelumnya ENUM agar mendukung 'super_admin'
            try {
                await connection.query(
                    "ALTER TABLE users MODIFY COLUMN role VARCHAR(50) NOT NULL DEFAULT 'user'"
                );
            } catch (_) {}

            await ensureColumn(
                connection,
                "users",
                "status",
                "ENUM('aktif', 'nonaktif') DEFAULT 'aktif'"
            );

            await ensureColumn(
                connection,
                "users",
                "is_active",
                "TINYINT(1) NOT NULL DEFAULT 1"
            );

            await ensureColumn(
                connection,
                "users",
                "cabang_bengkel",
                "VARCHAR(100) DEFAULT 'AutoCare Cikarang'"
            );

            // Migrasi otomatis: Jadikan akun admin utama yang sudah ada saat ini sebagai Super Admin
            try {
                await connection.query(
                    "UPDATE users SET role = 'super_admin' WHERE role = 'admin'"
                );
            } catch (_) {}

            // Pastikan kolom id pada tabel layanan memiliki AUTO_INCREMENT
            try {
                await connection.query(
                    "ALTER TABLE layanan MODIFY COLUMN id INT NOT NULL AUTO_INCREMENT"
                );
            } catch (_) {}

            // Migration Booking Audit Trail
            await ensureColumn(
                connection,
                "booking",
                "catatan_admin",
                "TEXT NULL"
            );

            await ensureColumn(
                connection,
                "booking",
                "processed_by",
                "INT NULL"
            );

            await ensureColumn(
                connection,
                "booking",
                "processed_by_name",
                "VARCHAR(150) NULL"
            );

            await ensureColumn(
                connection,
                "booking",
                "processed_by_role",
                "VARCHAR(50) NULL"
            );

            await ensureColumn(
                connection,
                "booking",
                "processed_at",
                "DATETIME NULL"
            );

            // Migration Payment QRIS & COD
            await ensureColumn(
                connection,
                "payments",
                "verified_by",
                "INT NULL"
            );

            await ensureColumn(
                connection,
                "payments",
                "verified_at",
                "DATETIME NULL"
            );

            await ensureColumn(
                connection,
                "payments",
                "verified_by_role",
                "VARCHAR(50) NULL"
            );

            await ensureColumn(
                connection,
                "payments",
                "catatan_penolakan",
                "TEXT NULL"
            );

            // Tabel Admin Audit Trail
            await connection.query(`
                CREATE TABLE IF NOT EXISTS admin_audit_logs (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    admin_id INT NOT NULL,
                    admin_name VARCHAR(150) NOT NULL,
                    admin_role VARCHAR(50) NOT NULL,
                    action VARCHAR(100) NOT NULL,
                    target_type VARCHAR(50) NOT NULL,
                    target_id VARCHAR(50) NULL,
                    details TEXT NULL,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `);

            // Migration Push Notification Token on users table
            await ensureColumn(
                connection,
                "users",
                "push_token",
                "VARCHAR(255) NULL"
            );

            // Tabel Notifikasi Pengguna AutoCare
            await connection.query(`
                CREATE TABLE IF NOT EXISTS notifications (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    user_id INT NOT NULL,
                    booking_id INT NULL,
                    title VARCHAR(255) NOT NULL,
                    message TEXT NOT NULL,
                    type VARCHAR(50) NOT NULL DEFAULT 'booking_status',
                    is_read TINYINT(1) NOT NULL DEFAULT 0,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_user_id (user_id),
                    INDEX idx_booking_id (booking_id),
                    INDEX idx_is_read (is_read),
                    INDEX idx_created_at (created_at)
                )
            `);

            console.log("Database migrations checked successfully!");
        } catch (tableErr) {
            console.error("Migration warning:", tableErr.message);
        }
    } catch (error) {
        console.error("Database connection failed:", error);
    } finally {
        if (connection) {
            connection.release();
        }
    }
};

module.exports = { db, testConnection };
