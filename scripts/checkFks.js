const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mysql = require('mysql2/promise');

async function checkForeignKeys() {
    const pool = mysql.createPool({
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'autocare_db',
    });

    try {
        const [fks] = await pool.query(`
            SELECT 
                TABLE_NAME, 
                COLUMN_NAME, 
                CONSTRAINT_NAME, 
                REFERENCED_TABLE_NAME, 
                REFERENCED_COLUMN_NAME
            FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
            WHERE REFERENCED_TABLE_NAME = 'users'
              AND TABLE_SCHEMA = DATABASE();
        `);
        console.log('--- FOREIGN KEYS REFERENCING users ---');
        console.table(fks);

        const [tables] = await pool.query('SHOW TABLES');
        console.log('\n--- ALL TABLES ---');
        console.log(tables.map(t => Object.values(t)[0]));
    } catch (err) {
        console.error('Error:', err);
    } finally {
        await pool.end();
    }
}

checkForeignKeys();
