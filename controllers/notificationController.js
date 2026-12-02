const jwt = require("jsonwebtoken");
const { db } = require("../config/database");
const { registerSSEClient } = require("../utils/notificationService");
const { JWT_SECRET } = require("../middleware/authMiddleware");

// =========================================================
// 1. GET ALL USER NOTIFICATIONS
// GET /api/notifications
// =========================================================
const getNotifications = async (req, res) => {
    try {
        const userId = req.user.id;

        const [notifications] = await db.query(
            `SELECT 
                n.id,
                n.user_id,
                n.booking_id,
                n.title,
                n.message,
                n.type,
                n.is_read,
                n.created_at,
                n.updated_at,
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
             FROM notifications n
             LEFT JOIN booking b ON n.booking_id = b.id
             LEFT JOIN kendaraan k ON b.kendaraan_id = k.id
             LEFT JOIN bengkel bg ON b.bengkel_id = bg.id
             WHERE n.user_id = ?
             ORDER BY n.created_at DESC, n.id DESC
             LIMIT 100`,
            [userId]
        );

        const [countRow] = await db.query(
            "SELECT COUNT(*) AS unread_count FROM notifications WHERE user_id = ? AND is_read = 0",
            [userId]
        );

        return res.json({
            success: true,
            data: notifications,
            unreadCount: countRow[0]?.unread_count || 0,
        });
    } catch (err) {
        console.error("getNotifications error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mengambil daftar notifikasi",
            error: err.message,
        });
    }
};

// =========================================================
// 2. GET UNREAD COUNT
// GET /api/notifications/unread-count
// =========================================================
const getUnreadCount = async (req, res) => {
    try {
        const userId = req.user.id;

        const [countRow] = await db.query(
            "SELECT COUNT(*) AS unread_count FROM notifications WHERE user_id = ? AND is_read = 0",
            [userId]
        );

        return res.json({
            success: true,
            unreadCount: countRow[0]?.unread_count || 0,
        });
    } catch (err) {
        console.error("getUnreadCount error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal menghitung notifikasi belum dibaca",
            error: err.message,
        });
    }
};

// =========================================================
// 3. MARK SINGLE NOTIFICATION AS READ
// PATCH /api/notifications/:id/read
// =========================================================
const markAsRead = async (req, res) => {
    try {
        const userId = req.user.id;
        const { id } = req.params;

        await db.query(
            "UPDATE notifications SET is_read = 1, updated_at = NOW() WHERE id = ? AND user_id = ?",
            [id, userId]
        );

        const [countRow] = await db.query(
            "SELECT COUNT(*) AS unread_count FROM notifications WHERE user_id = ? AND is_read = 0",
            [userId]
        );

        return res.json({
            success: true,
            message: "Notifikasi ditandai sudah dibaca",
            unreadCount: countRow[0]?.unread_count || 0,
        });
    } catch (err) {
        console.error("markAsRead error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal memperbarui status notifikasi",
            error: err.message,
        });
    }
};

// =========================================================
// 4. MARK ALL AS READ
// PATCH /api/notifications/read-all
// =========================================================
const markAllAsRead = async (req, res) => {
    try {
        const userId = req.user.id;

        await db.query(
            "UPDATE notifications SET is_read = 1, updated_at = NOW() WHERE user_id = ? AND is_read = 0",
            [userId]
        );

        return res.json({
            success: true,
            message: "Semua notifikasi berhasil ditandai sudah dibaca",
            unreadCount: 0,
        });
    } catch (err) {
        console.error("markAllAsRead error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal menandai semua notifikasi",
            error: err.message,
        });
    }
};

// =========================================================
// 5. DELETE NOTIFICATION
// DELETE /api/notifications/:id
// =========================================================
const deleteNotification = async (req, res) => {
    try {
        const userId = req.user.id;
        const { id } = req.params;

        await db.query("DELETE FROM notifications WHERE id = ? AND user_id = ?", [id, userId]);

        const [countRow] = await db.query(
            "SELECT COUNT(*) AS unread_count FROM notifications WHERE user_id = ? AND is_read = 0",
            [userId]
        );

        return res.json({
            success: true,
            message: "Notifikasi berhasil dihapus",
            unreadCount: countRow[0]?.unread_count || 0,
        });
    } catch (err) {
        console.error("deleteNotification error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal menghapus notifikasi",
            error: err.message,
        });
    }
};

// =========================================================
// 6. REGISTER PUSH TOKEN
// POST /api/notifications/push-token
// =========================================================
const registerPushToken = async (req, res) => {
    try {
        const userId = req.user.id;
        const { pushToken } = req.body;

        if (!pushToken) {
            return res.status(400).json({
                success: false,
                message: "Push token wajib diisi",
            });
        }

        await db.query("UPDATE users SET push_token = ? WHERE id = ?", [pushToken, userId]);

        return res.json({
            success: true,
            message: "Push token berhasil didaftarkan",
        });
    } catch (err) {
        console.error("registerPushToken error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mendaftarkan push token",
            error: err.message,
        });
    }
};

// =========================================================
// 7. REAL-TIME SSE STREAM
// GET /api/notifications/stream?token=...
// =========================================================
const streamNotifications = async (req, res) => {
    try {
        // Authenticate via req.user, Authorization Bearer header, or query param ?token=...
        let userId = req.user?.id;
        const authHeader = req.headers.authorization;
        const token = req.query.token || (authHeader && authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null);

        if (!userId && token) {
            try {
                const decoded = jwt.verify(token, JWT_SECRET);
                userId = decoded.id;
            } catch (_) {}
        }

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized stream access",
            });
        }

        registerSSEClient(userId, res);
    } catch (err) {
        console.error("streamNotifications error:", err);
        return res.status(500).end();
    }
};

module.exports = {
    getNotifications,
    getUnreadCount,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    registerPushToken,
    streamNotifications,
};
