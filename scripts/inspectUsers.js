const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mysql = require('mysql2/promise');

async function inspectUsers() {
    const pool = mysql.createPool({
        host: process.env.DB_HOST || 'localhost',
        port: process.env.DB_PORT || 3306,
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'autocare_db',
    });

    try {
        const [columns] = await pool.query('DESCRIBE users');
        console.log('--- USERS TABLE COLUMNS ---');
        console.table(columns.map(c => ({ Field: c.Field, Type: c.Type, Null: c.Null, Default: c.Default })));

        const [users] = await pool.query('SELECT id, nama, email, role, status FROM users');
        console.log('\n--- USERS IN DB ---');
        console.table(users);
    } catch (err) {
        console.error('Error:', err);
    } finally {
        await pool.end();
    }
}

inspectUsers();
