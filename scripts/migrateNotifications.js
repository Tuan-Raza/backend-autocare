const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });

const { db } = require("../config/database");

async function migrate() {
    let connection;
    try {
        console.log("Connecting to database for notifications migration...");
        connection = await db.getConnection();

        // 1. Ensure push_token column in users table
        const [cols] = await connection.query("SHOW COLUMNS FROM users LIKE 'push_token'");
        if (cols.length === 0) {
            await connection.query("ALTER TABLE users ADD COLUMN push_token VARCHAR(255) NULL");
            console.log("Column 'push_token' added to 'users' table.");
        } else {
            console.log("Column 'push_token' already exists in 'users' table.");
        }

        // 2. Ensure notifications table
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
        console.log("Table 'notifications' verified/created successfully.");

        console.log("Notifications migration completed successfully!");
    } catch (err) {
        console.error("Migration error:", err);
    } finally {
        if (connection) connection.release();
        process.exit(0);
    }
}

migrate();
