const jwt = require("jsonwebtoken");
const { db } = require("../config/database");

const JWT_SECRET = process.env.JWT_SECRET || "autocare_secret_key_2026_jwt";

/**
 * Middleware to verify JWT token from Authorization header (Bearer <token>)
 */
const verifyToken = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Akses ditolak. Token autentikasi tidak ditemukan.",
            });
        }

        const token = authHeader.split(" ")[1];
        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Format token tidak valid.",
            });
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        await next();
    } catch (err) {
        console.error("verifyToken error:", err.message);
        return res.status(401).json({
            success: false,
            message: "Token tidak valid atau sudah kedaluwarsa. Silakan login kembali.",
        });
    }
};

/**
 * Middleware to ensure authenticated user has 'admin' or 'super_admin' role
 */
const requireAdmin = async (req, res, next) => {
    try {
        if (!req.user || !req.user.id) {
            return res.status(401).json({
                success: false,
                message: "Akses ditolak. Token autentikasi tidak valid.",
            });
        }

        // Selalu verifikasi langsung ke database untuk memastikan akun aktif dan berstatus admin / super_admin
        const [rows] = await db.query(
            "SELECT id, nama, email, role, status, is_active, cabang_bengkel FROM users WHERE id = ? LIMIT 1",
            [req.user.id]
        );

        if (rows.length === 0 || (rows[0].role !== "admin" && rows[0].role !== "super_admin")) {
            return res.status(403).json({
                success: false,
                message: "Akses terlarang. Hanya administrator yang dapat mengakses resource ini.",
            });
        }

        if (rows[0].status === "nonaktif" || rows[0].is_active === 0) {
            return res.status(403).json({
                success: false,
                message: "Akses ditolak. Akun administrator telah dinonaktifkan.",
            });
        }

        req.user.role = rows[0].role; // 'admin' atau 'super_admin'
        req.user.nama = rows[0].nama;
        req.user.email = rows[0].email;
        req.user.cabang_bengkel = rows[0].cabang_bengkel || "AutoCare Cikarang";
        await next();
    } catch (err) {
        console.error("requireAdmin error:", err.message);
        return res.status(500).json({
            success: false,
            message: "Terjadi kesalahan verifikasi hak akses admin.",
        });
    }
};

/**
 * Middleware to ensure authenticated user has 'super_admin' role
 */
const requireSuperAdmin = async (req, res, next) => {
    try {
        if (!req.user || !req.user.id) {
            return res.status(401).json({
                success: false,
                message: "Akses ditolak. Token autentikasi tidak valid.",
            });
        }

        const [rows] = await db.query(
            "SELECT id, nama, email, role, status, is_active, cabang_bengkel FROM users WHERE id = ? LIMIT 1",
            [req.user.id]
        );

        if (rows.length === 0 || rows[0].role !== "super_admin") {
            return res.status(403).json({
                success: false,
                message: "Akses ditolak. Fitur ini hanya dapat diakses oleh Super Admin.",
            });
        }

        if (rows[0].status === "nonaktif" || rows[0].is_active === 0) {
            return res.status(403).json({
                success: false,
                message: "Akses ditolak. Akun Super Admin telah dinonaktifkan.",
            });
        }

        req.user.role = "super_admin";
        req.user.nama = rows[0].nama;
        req.user.email = rows[0].email;
        req.user.cabang_bengkel = rows[0].cabang_bengkel || "AutoCare Cikarang";
        await next();
    } catch (err) {
        console.error("requireSuperAdmin error:", err.message);
        return res.status(500).json({
            success: false,
            message: "Terjadi kesalahan verifikasi hak akses Super Admin.",
        });
    }
};

module.exports = {
    verifyToken,
    requireAdmin,
    requireSuperAdmin,
    JWT_SECRET,
};
