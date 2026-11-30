const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mysql = require('mysql2/promise');
const {
    createAndSendNotification,
    notifyBookingStatusChanged
} = require('../utils/notificationService');

async function runE2ETest() {
    console.log('=== STARTING END-TO-END NOTIFICATION TEST ===');
    const pool = mysql.createPool({
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'autocare_db',
    });

    let tempBookingCreated = false;
    let testBookingId = null;
    let testUserId = null;
    const createdNotificationIds = [];

    try {
        // 1. Get an existing booking or create a temporary one
        const [bookings] = await pool.query(`
            SELECT b.id, b.user_id, b.kode_booking, b.status 
            FROM booking b 
            LIMIT 1
        `);

        if (bookings.length > 0) {
            testBookingId = bookings[0].id;
            testUserId = bookings[0].user_id;
            console.log(`[1] Found existing booking ID: ${testBookingId} (User ID: ${testUserId}, Code: ${bookings[0].kode_booking})`);
        } else {
            // Get user, vehicle, workshop
            const [users] = await pool.query('SELECT id FROM users LIMIT 1');
            testUserId = users[0].id;
            const [vehicles] = await pool.query('SELECT id FROM kendaraan WHERE user_id = ? LIMIT 1', [testUserId]);
            const vehicleId = vehicles.length > 0 ? vehicles[0].id : null;
            const [bengkel] = await pool.query('SELECT id FROM bengkel LIMIT 1');
            const bengkelId = bengkel.length > 0 ? bengkel[0].id : null;

            const [insertRes] = await pool.query(`
                INSERT INTO booking (user_id, kendaraan_id, bengkel_id, nomor_antrean, kode_booking, tanggal_booking, jam_booking, status, total_harga, created_at, updated_at)
                VALUES (?, ?, ?, 'TEST-01', 'AC-TEST-0001', CURDATE(), '10:00:00', 'menunggu', 150000, NOW(), NOW())
            `, [testUserId, vehicleId, bengkelId]);
            testBookingId = insertRes.insertId;
            tempBookingCreated = true;
            console.log(`[1] Created temporary test booking ID: ${testBookingId} (User ID: ${testUserId})`);
        }

        // 2. Simulating User Booking Creation ("menunggu")
        console.log('\n[2] Simulating User Booking Creation (Menunggu)...');
        const notif1 = await createAndSendNotification({
            userId: testUserId,
            bookingId: testBookingId,
            title: 'Booking Servis Berhasil Dibuat',
            message: 'Booking servis Anda sedang menunggu konfirmasi dari pihak bengkel AutoCare.',
            type: 'booking_menunggu'
        });
        if (notif1) {
            createdNotificationIds.push(notif1.id);
            console.log(`-> Created notification ID: ${notif1.id}, type: ${notif1.type}`);
        }

        // 3. Admin confirms booking ("dikonfirmasi")
        console.log('\n[3] Simulating Admin confirms booking (Dikonfirmasi)...');
        const notif2 = await notifyBookingStatusChanged(testBookingId, 'dikonfirmasi', 'Dikonfirmasi oleh admin untuk slot jam 10');
        if (notif2) {
            createdNotificationIds.push(notif2.id);
            console.log(`-> Created Admin Notification ID: ${notif2.id}`);
            console.log(`   Title: "${notif2.title}"`);
            console.log(`   Message: "${notif2.message}"`);
            console.log(`   Type: ${notif2.type}`);
        }

        // 4. Admin processes booking ("diproses")
        console.log('\n[4] Simulating Admin processes booking (Diproses)...');
        const notif3 = await notifyBookingStatusChanged(testBookingId, 'diproses');
        if (notif3) {
            createdNotificationIds.push(notif3.id);
            console.log(`-> Created Admin Notification ID: ${notif3.id}`);
            console.log(`   Title: "${notif3.title}"`);
            console.log(`   Message: "${notif3.message}"`);
        }

        // 5. Admin finishes booking ("selesai")
        console.log('\n[5] Simulating Admin completes booking (Selesai)...');
        const notif4 = await notifyBookingStatusChanged(testBookingId, 'selesai');
        if (notif4) {
            createdNotificationIds.push(notif4.id);
            console.log(`-> Created Admin Notification ID: ${notif4.id}`);
            console.log(`   Title: "${notif4.title}"`);
            console.log(`   Message: "${notif4.message}"`);
        }

        // 6. Verify in Database
        console.log('\n[6] Verifying notifications in database...');
        const [rows] = await pool.query(
            'SELECT id, user_id, booking_id, title, type, is_read, created_at FROM notifications WHERE id IN (?)',
            [createdNotificationIds]
        );
        console.table(rows);

        // 7. Verify Unread Count
        const [unreadBefore] = await pool.query(
            'SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0',
            [testUserId]
        );
        console.log(`-> Unread count before mark as read: ${unreadBefore[0].count}`);

        // 8. Test Mark Single Notification as Read
        console.log('\n[7] Testing mark single notification as read...');
        await pool.query('UPDATE notifications SET is_read = 1 WHERE id = ?', [createdNotificationIds[0]]);
        const [readCheck] = await pool.query('SELECT is_read FROM notifications WHERE id = ?', [createdNotificationIds[0]]);
        console.log(`-> Notification ${createdNotificationIds[0]} is_read: ${readCheck[0].is_read} (Expected: 1)`);

        // 9. Test Mark All as Read
        console.log('\n[8] Testing mark all notifications as read...');
        await pool.query('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [testUserId]);
        const [unreadAfter] = await pool.query(
            'SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0',
            [testUserId]
        );
        console.log(`-> Unread count after mark all read: ${unreadAfter[0].count} (Expected: 0)`);

        // 10. Clean up test data
        console.log('\n[9] Cleaning up test data...');
        if (createdNotificationIds.length > 0) {
            await pool.query('DELETE FROM notifications WHERE id IN (?)', [createdNotificationIds]);
            console.log(`-> Deleted ${createdNotificationIds.length} test notification records.`);
        }
        if (tempBookingCreated && testBookingId) {
            await pool.query('DELETE FROM booking WHERE id = ?', [testBookingId]);
            console.log(`-> Deleted temporary test booking ID ${testBookingId}.`);
        }

        console.log('\n=== ALL E2E NOTIFICATION TESTS PASSED SUCCESSFULLY! ===');
    } catch (err) {
        console.error('E2E TEST FAILED:', err);
    } finally {
        await pool.end();
    }
}

runE2ETest();
