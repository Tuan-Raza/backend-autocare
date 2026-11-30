const https = require("https");
const { db } = require("../config/database");

// =========================================================
// REAL-TIME SSE (Server-Sent Events) CONNECTION MANAGER
// =========================================================
const sseClients = new Map(); // Map<userId (number|string), Set<http.ServerResponse>>

/**
 * Register a client's SSE response connection
 */
function registerSSEClient(userId, res) {
    const uid = String(userId);
    res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "Access-Control-Allow-Origin": "*",
    });

    res.write(`data: ${JSON.stringify({ type: "connected", message: "Realtime notification stream connected" })}\n\n`);

    if (!sseClients.has(uid)) {
        sseClients.set(uid, new Set());
    }
    sseClients.get(uid).add(res);

    // Heartbeat to keep connection alive
    const keepAliveInterval = setInterval(() => {
        try {
            res.write(": keepalive\n\n");
        } catch (_) {
            clearInterval(keepAliveInterval);
        }
    }, 25000);

    // Clean up on disconnect
    res.on("close", () => {
        clearInterval(keepAliveInterval);
        const userSet = sseClients.get(uid);
        if (userSet) {
            userSet.delete(res);
            if (userSet.size === 0) {
                sseClients.delete(uid);
            }
        }
    });
}

/**
 * Emit real-time event to all active connections of a specific user
 */
function emitToUser(userId, payload) {
    const uid = String(userId);
    const userSet = sseClients.get(uid);
    if (!userSet || userSet.size === 0) return;

    const dataString = `data: ${JSON.stringify(payload)}\n\n`;
    userSet.forEach((clientRes) => {
        try {
            clientRes.write(dataString);
        } catch (err) {
            console.error(`Failed to send SSE to user ${uid}:`, err.message);
        }
    });
}

// =========================================================
// EXPO PUSH NOTIFICATION (Background / Device Push)
// =========================================================
/**
 * Send push notification to mobile device using Expo Push Notification service
 */
async function sendExpoPushNotification(pushToken, title, body, data = {}) {
    if (!pushToken || typeof pushToken !== "string" || !pushToken.startsWith("ExponentPushToken[") && !pushToken.startsWith("ExpoPushToken[")) {
        return;
    }

    const payload = JSON.stringify({
        to: pushToken,
        sound: "default",
        title,
        body,
        data,
        priority: "high",
        channelId: "autocare-bookings",
    });

    const options = {
        hostname: "exp.host",
        path: "/--/api/v2/push/send",
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(payload),
            Accept: "application/json",
            "Accept-Encoding": "gzip, deflate",
        },
    };

    return new Promise((resolve) => {
        const req = https.request(options, (res) => {
            let resData = "";
            res.on("data", (chunk) => (resData += chunk));
            res.on("end", () => {
                resolve(resData);
            });
        });

        req.on("error", (e) => {
            console.error("Expo push notification error:", e.message);
            resolve(null);
        });

        req.write(payload);
        req.end();
    });
}

// =========================================================
// CORE NOTIFICATION CREATOR & DISPATCHER
// =========================================================
/**
 * Create notification record in DB, emit via SSE, and send Push Notification if token exists
 */
async function createAndSendNotification({ userId, bookingId = null, title, message, type = "booking_status" }) {
    try {
        if (!userId) return null;

        // 1. Insert into database
        const [result] = await db.query(
            `INSERT INTO notifications (user_id, booking_id, title, message, type, is_read, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 0, NOW(), NOW())`,
            [userId, bookingId, title, message, type]
        );

        const notificationId = result.insertId;

        // 2. Fetch enriched notification details
        let enriched = {
            id: notificationId,
            user_id: userId,
            booking_id: bookingId,
            title,
            message,
            type,
            is_read: 0,
            created_at: new Date().toISOString(),
        };

        if (bookingId) {
            const [bookingRows] = await db.query(
                `SELECT 
                    b.id,
                    b.kode_booking,
                    b.status AS booking_status,
                    b.tanggal_booking,
                    b.jam_booking,
                    b.total_harga,
                    b.catatan_admin,
                    k.merek,
                    k.model,
                    k.nomor_polisi,
                    bg.nama_bengkel,
                    bg.alamat AS alamat_bengkel
                 FROM booking b
                 LEFT JOIN kendaraan k ON b.kendaraan_id = k.id
                 LEFT JOIN bengkel bg ON b.bengkel_id = bg.id
                 WHERE b.id = ?`,
                [bookingId]
            );

            if (bookingRows.length > 0) {
                enriched = {
                    ...enriched,
                    ...bookingRows[0],
                };
            }
        }

        // 3. Emit real-time event to SSE connected user
        emitToUser(userId, {
            type: "new_notification",
            notification: enriched,
        });

        // 4. Send background push notification if user has registered an Expo push token
        db.query("SELECT push_token FROM users WHERE id = ?", [userId])
            .then(([rows]) => {
                if (rows.length > 0 && rows[0].push_token) {
                    sendExpoPushNotification(rows[0].push_token, title, message, {
                        notificationId,
                        bookingId,
                        type,
                    });
                }
            })
            .catch((e) => console.error("Check push token error:", e.message));

        return enriched;
    } catch (err) {
        console.error("createAndSendNotification error:", err);
        return null;
    }
}

// =========================================================
// BOOKING STATUS CHANGE AUTOMATION
// =========================================================
/**
 * Automatically notify user when booking status changes
 */
async function notifyBookingStatusChanged(bookingId, newStatus, reasonOrNote = "") {
    try {
        const [rows] = await db.query(
            `SELECT 
                b.id,
                b.user_id,
                b.kode_booking,
                b.tanggal_booking,
                b.jam_booking,
                b.status,
                k.merek,
                k.model,
                k.nomor_polisi,
                bg.nama_bengkel
             FROM booking b
             LEFT JOIN kendaraan k ON b.kendaraan_id = k.id
             LEFT JOIN bengkel bg ON b.bengkel_id = bg.id
             WHERE b.id = ?`,
            [bookingId]
        );

        if (rows.length === 0) return null;
        const b = rows[0];

        const kendaraanStr = `${b.merek || "Kendaraan"} ${b.model || ""}`.trim();
        const bengkelStr = b.nama_bengkel || "AutoCare";
        const jamStr = b.jam_booking ? `${b.jam_booking} WIB` : "";

        // Format tanggal (YYYY-MM-DD -> DD MMMM YYYY)
        let tanggalStr = b.tanggal_booking;
        if (b.tanggal_booking instanceof Date) {
            tanggalStr = b.tanggal_booking.toLocaleDateString("id-ID", {
                day: "numeric",
                month: "long",
                year: "numeric",
            });
        }

        let title = "Pembaruan Status Booking";
        let message = `Status booking #${b.kode_booking} telah diperbarui menjadi ${newStatus}.`;
        let type = `booking_${newStatus}`;

        switch (newStatus.toLowerCase()) {
            case "menunggu":
                title = "Booking Servis Berhasil Dibuat";
                message = `Booking servis kendaraan ${kendaraanStr} Anda telah berhasil dibuat dengan kode #${b.kode_booking}. Menunggu konfirmasi dari tim bengkel ${bengkelStr}.`;
                type = "booking_menunggu";
                break;

            case "dikonfirmasi":
                title = "Booking Servis Dikonfirmasi";
                message = `Booking servis kendaraan ${kendaraanStr} Anda telah dikonfirmasi oleh admin AutoCare. Silakan datang ke ${bengkelStr} pada ${tanggalStr} jam ${jamStr}.`;
                type = "booking_dikonfirmasi";
                break;

            case "diproses":
                title = "Servis Kendaraan Sedang Diproses";
                message = `Kendaraan ${kendaraanStr} dengan kode booking #${b.kode_booking} saat ini sedang dalam proses servis di ${bengkelStr}.`;
                type = "booking_diproses";
                break;

            case "selesai":
                title = "Servis Kendaraan Telah Selesai";
                message = `Kabar baik! Pengerjaan servis kendaraan ${kendaraanStr} telah selesai di ${bengkelStr}. Kendaraan Anda siap untuk diambil.`;
                type = "booking_selesai";
                break;

            case "dibatalkan":
                title = "Booking Servis Dibatalkan";
                message = `Booking servis #${b.kode_booking} untuk kendaraan ${kendaraanStr} telah dibatalkan.${reasonOrNote ? " Alasan: " + reasonOrNote : ""}`;
                type = "booking_dibatalkan";
                break;
        }

        return await createAndSendNotification({
            userId: b.user_id,
            bookingId: b.id,
            title,
            message,
            type,
        });
    } catch (err) {
        console.error("notifyBookingStatusChanged error:", err);
        return null;
    }
}

module.exports = {
    registerSSEClient,
    emitToUser,
    createAndSendNotification,
    notifyBookingStatusChanged,
    sendExpoPushNotification,
};
