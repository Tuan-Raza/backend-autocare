const { db } = require("../config/database");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { JWT_SECRET } = require("../middleware/authMiddleware");
const { notifyBookingStatusChanged } = require("../utils/notificationService");

// Helper Audit Trail Logger
const logAudit = async (adminId, adminName, adminRole, action, targetType, targetId, details) => {
    try {
        await db.query(
            `INSERT INTO admin_audit_logs (admin_id, admin_name, admin_role, action, target_type, target_id, details)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                adminId,
                adminName || "Admin AutoCare",
                adminRole || "admin",
                action,
                targetType,
                String(targetId || ""),
                typeof details === "object" ? JSON.stringify(details) : String(details || ""),
            ]
        );
    } catch (err) {
        console.warn("logAudit warning (non-fatal):", err.message);
    }
};

// ==========================================
// 1. ADMIN AUTHENTICATION
// ==========================================

/**
 * POST /api/admin/login
 * Body: { email, password }
 */
const login = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email dan password wajib diisi",
            });
        }

        const emailClean = email.trim().toLowerCase();

        const [users] = await db.query(
            "SELECT id, nama, email, password, role, status, is_active, cabang_bengkel FROM users WHERE LOWER(email) = ?",
            [emailClean]
        );

        if (users.length === 0) {
            return res.status(401).json({
                success: false,
                message: "Email atau password salah",
            });
        }

        const user = users[0];

        // Check if role is admin or super_admin
        if (user.role !== "admin" && user.role !== "super_admin") {
            return res.status(403).json({
                success: false,
                message: "Akses ditolak: Akun Anda bukan administrator",
            });
        }

        // Check status
        if (user.status === "nonaktif" || user.is_active === 0) {
            return res.status(403).json({
                success: false,
                message: "Akun administrator telah dinonaktifkan",
            });
        }

        const passwordMatch = await bcrypt.compare(password, user.password);
        if (!passwordMatch) {
            return res.status(401).json({
                success: false,
                message: "Email atau password salah",
            });
        }

        // Sign JWT token
        const token = jwt.sign(
            {
                id: user.id,
                email: user.email,
                nama: user.nama,
                role: user.role,
                cabang_bengkel: user.cabang_bengkel || "AutoCare Cikarang",
            },
            JWT_SECRET,
            { expiresIn: "7d" }
        );

        // Catat jejak login di audit trail
        await logAudit(user.id, user.nama, user.role, "LOGIN", "auth", user.id, "Admin berhasil login ke panel");

        return res.json({
            success: true,
            message: "Login admin berhasil",
            token,
            admin: {
                id: user.id,
                nama: user.nama,
                email: user.email,
                role: user.role,
                cabang_bengkel: user.cabang_bengkel || "AutoCare Cikarang",
                status: user.status || "aktif",
                is_active: user.is_active !== undefined ? user.is_active : 1,
            },
        });
    } catch (err) {
        console.error("Admin login error:", err);
        return res.status(500).json({
            success: false,
            message: "Terjadi kesalahan pada server saat login admin",
            error: err.message,
        });
    }
};

/**
 * GET /api/admin/me
 * Returns current admin profile from token
 */
const getMe = async (req, res) => {
    try {
        const [users] = await db.query(
            `SELECT id, nama, nama_lengkap, email, no_hp, kontak, role, status, is_active, cabang_bengkel, created_at, updated_at
             FROM users WHERE id = ?`,
            [req.user.id]
        );

        if (users.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Akun admin tidak ditemukan",
            });
        }

        return res.json({
            success: true,
            admin: users[0],
        });
    } catch (err) {
        console.error("getMe error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal memuat profil admin",
            error: err.message,
        });
    }
};

/**
 * PUT /api/admin/profile
 * Allows currently logged-in Admin / Super Admin to update their own profile & password
 */
const updateOwnProfile = async (req, res) => {
    try {
        const adminId = req.user.id;
        const { nama, email, no_hp, cabang_bengkel, current_password, new_password } = req.body;

        const [rows] = await db.query("SELECT * FROM users WHERE id = ?", [adminId]);
        if (rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Akun admin tidak ditemukan",
            });
        }

        const currentUser = rows[0];
        const updates = [];
        const params = [];
        const auditChanges = [];

        if (nama !== undefined) {
            const cleanNama = String(nama).trim();
            if (cleanNama.length < 2) {
                return res.status(400).json({
                    success: false,
                    message: "Nama lengkap minimal 2 karakter",
                });
            }
            updates.push("nama = ?", "nama_lengkap = ?");
            params.push(cleanNama, cleanNama);
            if (cleanNama !== currentUser.nama) auditChanges.push("nama");
        }

        if (email !== undefined) {
            const emailClean = String(email).trim().toLowerCase();
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(emailClean)) {
                return res.status(400).json({
                    success: false,
                    message: "Format email tidak valid",
                });
            }
            const [duplicate] = await db.query(
                "SELECT id FROM users WHERE LOWER(email) = ? AND id != ?",
                [emailClean, adminId]
            );
            if (duplicate.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "Email sudah digunakan oleh akun lain",
                });
            }
            updates.push("email = ?");
            params.push(emailClean);
            if (emailClean !== currentUser.email) auditChanges.push("email");
        }

        if (no_hp !== undefined) {
            const cleanPhone = String(no_hp || "").trim();
            if (cleanPhone) {
                const digitsOnly = cleanPhone.replace(/[\s\-+()]/g, "");
                if (!/^\d{8,15}$/.test(digitsOnly)) {
                    return res.status(400).json({
                        success: false,
                        message: "Nomor handphone/WhatsApp harus berisi 8-15 digit angka",
                    });
                }
            }
            updates.push("no_hp = ?", "kontak = ?");
            params.push(cleanPhone, cleanPhone);
            if (cleanPhone !== (currentUser.no_hp || "")) auditChanges.push("no_hp");
        }

        if (cabang_bengkel !== undefined) {
            const cleanBranch = String(cabang_bengkel || "").trim();
            if (cleanBranch) {
                updates.push("cabang_bengkel = ?");
                params.push(cleanBranch);
                if (cleanBranch !== (currentUser.cabang_bengkel || "")) auditChanges.push("cabang_bengkel");
            }
        }

        // Password change flow (requires current_password verification)
        if (new_password !== undefined && String(new_password).trim() !== "") {
            const newPassStr = String(new_password).trim();
            if (!current_password || !String(current_password).trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Password saat ini wajib diisi untuk mengubah password",
                });
            }
            if (newPassStr.length < 6) {
                return res.status(400).json({
                    success: false,
                    message: "Password baru minimal 6 karakter",
                });
            }
            const isMatch = await bcrypt.compare(String(current_password), currentUser.password);
            if (!isMatch) {
                return res.status(400).json({
                    success: false,
                    message: "Password saat ini tidak sesuai",
                });
            }
            const hashedNew = await bcrypt.hash(newPassStr, 10);
            updates.push("password = ?");
            params.push(hashedNew);
            auditChanges.push("password");
        }

        if (updates.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Tidak ada data yang diperbarui",
            });
        }

        updates.push("updated_at = NOW()");
        params.push(adminId);
        await db.query(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`, params);

        const [updatedRows] = await db.query(
            `SELECT id, nama, nama_lengkap, email, no_hp, kontak, role, status, is_active, cabang_bengkel, created_at, updated_at
             FROM users WHERE id = ?`,
            [adminId]
        );
        const updatedAdmin = updatedRows[0];

        // Refresh JWT token so header/audit stays in sync with updated nama/email/branch
        const freshToken = jwt.sign(
            {
                id: updatedAdmin.id,
                email: updatedAdmin.email,
                nama: updatedAdmin.nama,
                role: updatedAdmin.role,
                cabang_bengkel: updatedAdmin.cabang_bengkel || "AutoCare Cikarang",
            },
            JWT_SECRET,
            { expiresIn: "7d" }
        );

        await logAudit(
            updatedAdmin.id,
            updatedAdmin.nama,
            updatedAdmin.role,
            auditChanges.includes("password") ? "CHANGE_OWN_PASSWORD" : "UPDATE_OWN_PROFILE",
            "admin",
            updatedAdmin.id,
            `Admin memperbarui profil sendiri (${auditChanges.join(", ") || "profil"})`
        );

        return res.json({
            success: true,
            message: auditChanges.includes("password") && auditChanges.length === 1
                ? "Password berhasil diperbarui"
                : "Profil admin berhasil diperbarui",
            token: freshToken,
            admin: updatedAdmin,
        });
    } catch (err) {
        console.error("updateOwnProfile error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal memperbarui profil admin",
            error: err.message,
        });
    }
};

// ==========================================
// 2. DASHBOARD OVERVIEW & STATS
// ==========================================

/**
 * GET /api/admin/dashboard
 * Aggregated live metrics from database
 */
const getDashboard = async (req, res) => {
    try {
        // Total Pelanggan (eksklusif non-admin)
        const [userCount] = await db.query(
            "SELECT COUNT(*) AS total FROM users WHERE COALESCE(LOWER(role), 'user') NOT IN ('admin', 'super_admin')"
        );

        // Total Kendaraan
        const [vehicleCount] = await db.query(
            "SELECT COUNT(*) AS total FROM kendaraan"
        );

        // Total Bookings & Counts per status
        const [bookingStats] = await db.query(`
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN status = 'menunggu' THEN 1 ELSE 0 END) AS menunggu,
                SUM(CASE WHEN status = 'dikonfirmasi' THEN 1 ELSE 0 END) AS dikonfirmasi,
                SUM(CASE WHEN status = 'diproses' THEN 1 ELSE 0 END) AS diproses,
                SUM(CASE WHEN status = 'selesai' THEN 1 ELSE 0 END) AS selesai,
                SUM(CASE WHEN status = 'dibatalkan' THEN 1 ELSE 0 END) AS dibatalkan,
                SUM(CASE WHEN status = 'selesai' THEN total_harga ELSE 0 END) AS total_pendapatan
            FROM booking
        `);

        // Total Pendapatan Bulan Ini
        const [currentMonthRev] = await db.query(`
            SELECT COALESCE(SUM(total_harga), 0) AS total_bulan_ini
            FROM booking
            WHERE status = 'selesai'
              AND MONTH(tanggal_booking) = MONTH(CURRENT_DATE())
              AND YEAR(tanggal_booking) = YEAR(CURRENT_DATE())
        `);

        // 10 Recent Bookings with details
        const [recentBookings] = await db.query(`
            SELECT
                b.id,
                b.kode_booking,
                b.tanggal_booking,
                b.jam_booking,
                b.keluhan,
                b.total_harga,
                b.status,
                b.catatan_admin,
                b.processed_by,
                b.processed_by_name,
                b.processed_by_role,
                b.processed_at,
                b.created_at,
                u.nama AS nama_pelanggan,
                u.email AS email_pelanggan,
                u.no_hp AS kontak_pelanggan,
                k.merek,
                k.model,
                k.nomor_polisi,
                bgk.nama_bengkel
            FROM booking b
            LEFT JOIN users u ON b.user_id = u.id
            LEFT JOIN kendaraan k ON b.kendaraan_id = k.id
            LEFT JOIN bengkel bgk ON b.bengkel_id = bgk.id
            ORDER BY b.id DESC
            LIMIT 10
        `);

        // Monthly Revenue & Booking volume (last 6 months)
        const [monthlyStats] = await db.query(`
            SELECT
                DATE_FORMAT(tanggal_booking, '%Y-%m') AS bulan,
                COUNT(*) AS total_booking,
                SUM(CASE WHEN status = 'selesai' THEN total_harga ELSE 0 END) AS pendapatan
            FROM booking
            WHERE tanggal_booking >= DATE_SUB(CURRENT_DATE(), INTERVAL 6 MONTH)
            GROUP BY DATE_FORMAT(tanggal_booking, '%Y-%m')
            ORDER BY bulan ASC
        `);

        // Top 5 Popular Services
        const [topServices] = await db.query(`
            SELECT
                l.id,
                l.nama_layanan,
                l.harga,
                COUNT(bd.id) AS jumlah_dipesan,
                SUM(COALESCE(bd.subtotal, l.harga)) AS total_nominal
            FROM booking_detail bd
            JOIN layanan l ON bd.layanan_id = l.id
            GROUP BY l.id, l.nama_layanan, l.harga
            ORDER BY jumlah_dipesan DESC
            LIMIT 5
        `);

        const stats = bookingStats[0] || {};

        return res.json({
            success: true,
            data: {
                totalUsers: userCount[0]?.total || 0,
                totalVehicles: vehicleCount[0]?.total || 0,
                totalBookings: stats.total || 0,
                bookingStatus: {
                    menunggu: stats.menunggu || 0,
                    dikonfirmasi: stats.dikonfirmasi || 0,
                    diproses: stats.diproses || 0,
                    selesai: stats.selesai || 0,
                    dibatalkan: stats.dibatalkan || 0,
                },
                totalRevenue: Number(stats.total_pendapatan || 0),
                revenueThisMonth: Number(currentMonthRev[0]?.total_bulan_ini || 0),
                recentBookings,
                monthlyStats,
                topServices,
            },
        });
    } catch (err) {
        console.error("Dashboard error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal memuat statistik dashboard",
            error: err.message,
        });
    }
};

// ==========================================
// 3. USER MANAGEMENT
// ==========================================

/**
 * POST /api/admin/users
 * Body: { nama, email, password, no_hp, role, status }
 */
const createUser = async (req, res) => {
    try {
        const { nama, email, password, no_hp, status = "aktif" } = req.body;
        // Endpoint Data Pelanggan selalu membuat akun dengan role 'user' (Pelanggan)
        const targetRole = "user";

        if (!nama || !nama.trim()) {
            return res.status(400).json({ success: false, message: "Nama lengkap wajib diisi" });
        }
        if (!email || !email.trim()) {
            return res.status(400).json({ success: false, message: "Email wajib diisi" });
        }
        if (!password || password.length < 6) {
            return res.status(400).json({ success: false, message: "Password minimal 6 karakter" });
        }

        const emailClean = email.trim().toLowerCase();
        const cleanPhone = no_hp ? no_hp.trim() : null;
        const cleanStatus = status === "nonaktif" ? "nonaktif" : "aktif";
        const isActiveVal = cleanStatus === "aktif" ? 1 : 0;

        // Check if email already registered
        const [existing] = await db.query("SELECT id FROM users WHERE LOWER(email) = ?", [emailClean]);
        if (existing.length > 0) {
            return res.status(409).json({ success: false, message: "Email sudah terdaftar" });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const [result] = await db.query(
            `INSERT INTO users (nama, nama_lengkap, email, password, no_hp, kontak, role, status, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
            [nama.trim(), nama.trim(), emailClean, hashedPassword, cleanPhone, cleanPhone, targetRole, cleanStatus, isActiveVal]
        );

        return res.status(201).json({
            success: true,
            message: "Pengguna baru berhasil ditambahkan",
            data: {
                id: result.insertId,
                nama: nama.trim(),
                email: emailClean,
                no_hp: cleanPhone,
                role: targetRole,
                status: cleanStatus,
            },
        });
    } catch (err) {
        console.error("createUser error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal menambahkan pengguna baru",
            error: err.message,
        });
    }
};

/**
 * GET /api/admin/users
 * Strictly returns customer accounts (excludes admin & super_admin)
 * Query params: q (search string), status, page, limit
 */
const getUsers = async (req, res) => {
    try {
        const { q, status, page = 1, limit = 50 } = req.query;
        const offset = (Number(page) - 1) * Number(limit);

        let query = `
            SELECT
                u.id,
                u.nama,
                u.nama_lengkap,
                u.email,
                u.no_hp,
                u.kontak,
                COALESCE(u.role, 'user') AS role,
                COALESCE(u.status, 'aktif') AS status,
                u.foto,
                u.created_at,
                (SELECT COUNT(*) FROM kendaraan k WHERE k.user_id = u.id) AS total_kendaraan,
                (SELECT COUNT(*) FROM booking b WHERE b.user_id = u.id) AS total_booking
            FROM users u
            WHERE COALESCE(LOWER(u.role), 'user') NOT IN ('admin', 'super_admin')
        `;
        const params = [];

        if (q && q.trim()) {
            query += ` AND (u.nama LIKE ? OR u.email LIKE ? OR u.no_hp LIKE ?)`;
            const searchPattern = `%${q.trim()}%`;
            params.push(searchPattern, searchPattern, searchPattern);
        }

        if (status) {
            query += ` AND u.status = ?`;
            params.push(status);
        }

        query += ` ORDER BY u.id DESC LIMIT ? OFFSET ?`;
        params.push(Number(limit), Number(offset));

        const [users] = await db.query(query, params);

        // Get total count for pagination (excluding admin & super_admin)
        let countQuery = `
            SELECT COUNT(*) AS total
            FROM users u
            WHERE COALESCE(LOWER(u.role), 'user') NOT IN ('admin', 'super_admin')
        `;
        const countParams = [];
        if (q && q.trim()) {
            countQuery += ` AND (u.nama LIKE ? OR u.email LIKE ? OR u.no_hp LIKE ?)`;
            const searchPattern = `%${q.trim()}%`;
            countParams.push(searchPattern, searchPattern, searchPattern);
        }
        if (status) {
            countQuery += ` AND u.status = ?`;
            countParams.push(status);
        }
        const [totalRows] = await db.query(countQuery, countParams);

        return res.json({
            success: true,
            data: users,
            pagination: {
                total: totalRows[0]?.total || 0,
                page: Number(page),
                limit: Number(limit),
                totalPages: Math.ceil((totalRows[0]?.total || 0) / Number(limit)),
            },
        });
    } catch (err) {
        console.error("getUsers error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mengambil daftar pengguna",
            error: err.message,
        });
    }
};

/**
 * GET /api/admin/users/:id
 * Get full profile with vehicles and bookings
 */
const getUserDetail = async (req, res) => {
    try {
        const { id } = req.params;

        const [users] = await db.query(
            `SELECT id, nama, nama_lengkap, email, no_hp, kontak, COALESCE(role, 'user') AS role, COALESCE(status, 'aktif') AS status, foto, created_at, updated_at
             FROM users WHERE id = ?`,
            [id]
        );

        if (users.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Pengguna tidak ditemukan",
            });
        }

        const user = users[0];

        // Fetch their vehicles
        const [vehicles] = await db.query(
            `SELECT * FROM kendaraan WHERE user_id = ? ORDER BY id DESC`,
            [id]
        );

        // Fetch their bookings
        const [bookings] = await db.query(
            `SELECT b.*, bgk.nama_bengkel
             FROM booking b
             LEFT JOIN bengkel bgk ON b.bengkel_id = bgk.id
             WHERE b.user_id = ?
             ORDER BY b.id DESC`,
            [id]
        );

        return res.json({
            success: true,
            data: {
                ...user,
                kendaraan: vehicles,
                booking: bookings,
            },
        });
    } catch (err) {
        console.error("getUserDetail error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal memuat detail pengguna",
            error: err.message,
        });
    }
};

/**
 * PUT /api/admin/users/:id
 * Update user details
 */
const updateUser = async (req, res) => {
    try {
        const { id } = req.params;
        const { nama, email, no_hp, status } = req.body;

        const [existing] = await db.query(
            "SELECT * FROM users WHERE id = ? AND COALESCE(LOWER(role), 'user') NOT IN ('admin', 'super_admin')",
            [id]
        );
        if (existing.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Pelanggan tidak ditemukan",
            });
        }

        const updates = [];
        const params = [];

        if (nama !== undefined) {
            updates.push("nama = ?", "nama_lengkap = ?");
            params.push(nama.trim(), nama.trim());
        }
        if (email !== undefined) {
            const emailClean = email.trim().toLowerCase();
            const [dup] = await db.query(
                "SELECT id FROM users WHERE LOWER(email) = ? AND id != ?",
                [emailClean, id]
            );
            if (dup.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "Email sudah digunakan oleh akun lain",
                });
            }
            updates.push("email = ?");
            params.push(emailClean);
        }
        if (no_hp !== undefined) {
            updates.push("no_hp = ?", "kontak = ?");
            params.push(no_hp.trim(), no_hp.trim());
        }
        if (status !== undefined) {
            const cleanStatus = status === "nonaktif" ? "nonaktif" : "aktif";
            updates.push("status = ?", "is_active = ?");
            params.push(cleanStatus, cleanStatus === "aktif" ? 1 : 0);
        }

        if (updates.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Tidak ada data yang diperbarui",
            });
        }

        updates.push("updated_at = NOW()");
        params.push(id);
        await db.query(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`, params);

        return res.json({
            success: true,
            message: "Data pengguna berhasil diperbarui",
        });
    } catch (err) {
        console.error("updateUser error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal memperbarui pengguna",
            error: err.message,
        });
    }
};

/**
 * DELETE /api/admin/users/:id
 * Toggle status or delete user
 */
const deleteUser = async (req, res) => {
    try {
        const { id } = req.params;
        // Don't allow admin to delete themselves
        if (Number(id) === Number(req.user.id)) {
            return res.status(400).json({
                success: false,
                message: "Anda tidak dapat menghapus akun Anda sendiri.",
            });
        }

        // Check if user has active bookings
        const [activeBookings] = await db.query(
            "SELECT id FROM booking WHERE user_id = ? AND status IN ('menunggu', 'dikonfirmasi', 'diproses')",
            [id]
        );

        if (activeBookings.length > 0) {
            // Just deactivate the user instead of deleting
            await db.query("UPDATE users SET status = 'nonaktif' WHERE id = ?", [id]);
            return res.json({
                success: true,
                message: "Pengguna memiliki booking aktif sehingga statusnya diubah menjadi nonaktif.",
            });
        }

        // Toggle or delete
        await db.query("UPDATE users SET status = 'nonaktif' WHERE id = ?", [id]);
        return res.json({
            success: true,
            message: "Pengguna berhasil dinonaktifkan.",
        });
    } catch (err) {
        console.error("deleteUser error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal menghapus pengguna",
            error: err.message,
        });
    }
};

// ==========================================
// 4. VEHICLE MANAGEMENT
// ==========================================

/**
 * GET /api/admin/vehicles
 * Query params: q (merek, model, nomor_polisi, nama pemilik)
 */
const getVehicles = async (req, res) => {
    try {
        const { q, merek } = req.query;

        let query = `
            SELECT
                k.id,
                k.user_id,
                k.merek,
                k.model,
                k.tahun,
                k.nomor_polisi,
                k.kilometer,
                k.created_at,
                k.updated_at,
                u.nama AS nama_pemilik,
                u.email AS email_pemilik,
                u.no_hp AS kontak_pemilik,
                (SELECT COUNT(*) FROM booking b WHERE b.kendaraan_id = k.id) AS total_servis
            FROM kendaraan k
            LEFT JOIN users u ON k.user_id = u.id
            WHERE 1=1
        `;
        const params = [];

        if (q && q.trim()) {
            query += ` AND (k.merek LIKE ? OR k.model LIKE ? OR k.nomor_polisi LIKE ? OR u.nama LIKE ?)`;
            const search = `%${q.trim()}%`;
            params.push(search, search, search, search);
        }

        if (merek && merek.trim()) {
            query += ` AND LOWER(k.merek) = ?`;
            params.push(merek.trim().toLowerCase());
        }

        query += ` ORDER BY k.id DESC`;

        const [vehicles] = await db.query(query, params);

        return res.json({
            success: true,
            data: vehicles,
        });
    } catch (err) {
        console.error("getVehicles error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mengambil data kendaraan",
            error: err.message,
        });
    }
};

/**
 * PUT /api/admin/vehicles/:id
 * Body: { merek, model, tahun, nomor_polisi, kilometer }
 */
const updateVehicle = async (req, res) => {
    try {
        const { id } = req.params;
        const { merek, model, tahun, nomor_polisi, kilometer } = req.body;

        const [existing] = await db.query("SELECT * FROM kendaraan WHERE id = ?", [id]);
        if (existing.length === 0) {
            return res.status(404).json({ success: false, message: "Kendaraan tidak ditemukan" });
        }

        if (!nomor_polisi || !nomor_polisi.trim()) {
            return res.status(400).json({ success: false, message: "Nomor polisi wajib diisi" });
        }

        await db.query(
            `UPDATE kendaraan
             SET merek = COALESCE(?, merek),
                 model = COALESCE(?, model),
                 tahun = COALESCE(?, tahun),
                 nomor_polisi = COALESCE(?, nomor_polisi),
                 kilometer = COALESCE(?, kilometer),
                 updated_at = NOW()
             WHERE id = ?`,
            [merek, model, tahun, nomor_polisi.trim().toUpperCase(), kilometer, id]
        );

        return res.json({
            success: true,
            message: "Data kendaraan berhasil diperbarui",
        });
    } catch (err) {
        console.error("updateVehicle error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal memperbarui kendaraan",
            error: err.message,
        });
    }
};

/**
 * DELETE /api/admin/vehicles/:id
 */
const deleteVehicle = async (req, res) => {
    try {
        const { id } = req.params;

        const [existing] = await db.query("SELECT * FROM kendaraan WHERE id = ?", [id]);
        if (existing.length === 0) {
            return res.status(404).json({ success: false, message: "Kendaraan tidak ditemukan" });
        }

        // Check if vehicle has bookings
        const [bookings] = await db.query("SELECT COUNT(*) AS total FROM booking WHERE kendaraan_id = ?", [id]);
        if (bookings[0]?.total > 0) {
            return res.status(400).json({
                success: false,
                message: "Kendaraan tidak dapat dihapus karena memiliki riwayat booking/servis terkait.",
            });
        }

        await db.query("DELETE FROM kendaraan WHERE id = ?", [id]);
        return res.json({
            success: true,
            message: "Kendaraan berhasil dihapus",
        });
    } catch (err) {
        console.error("deleteVehicle error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal menghapus kendaraan",
            error: err.message,
        });
    }
};

// ==========================================
// 5. BOOKING MANAGEMENT
// ==========================================

/**
 * GET /api/admin/bookings
 * Query params: status, startDate, endDate, q
 */
const getBookings = async (req, res) => {
    try {
        const { status, startDate, endDate, q } = req.query;

        let query = `
            SELECT
                b.id,
                b.kode_booking,
                b.user_id,
                b.kendaraan_id,
                b.bengkel_id,
                b.tanggal_booking,
                b.jam_booking,
                b.keluhan,
                b.total_harga,
                b.status,
                b.catatan_admin,
                b.processed_by,
                b.processed_by_name,
                b.processed_by_role,
                b.processed_at,
                b.created_at,
                b.updated_at,
                u.nama AS nama_pelanggan,
                u.email AS email_pelanggan,
                u.no_hp AS no_hp_pelanggan,
                k.merek,
                k.model,
                k.tahun,
                k.nomor_polisi,
                bgk.nama_bengkel,
                bgk.alamat AS alamat_bengkel,
                p.transaction_status AS status_pembayaran,
                p.metode_pembayaran,
                p.status_verifikasi
            FROM booking b
            LEFT JOIN users u ON b.user_id = u.id
            LEFT JOIN kendaraan k ON b.kendaraan_id = k.id
            LEFT JOIN bengkel bgk ON b.bengkel_id = bgk.id
            LEFT JOIN payments p ON b.id = p.booking_id
            WHERE 1=1
        `;
        const params = [];

        if (status && status !== "semua") {
            query += ` AND b.status = ?`;
            params.push(status);
        }

        if (startDate) {
            query += ` AND b.tanggal_booking >= ?`;
            params.push(startDate);
        }

        if (endDate) {
            query += ` AND b.tanggal_booking <= ?`;
            params.push(endDate);
        }

        if (q && q.trim()) {
            query += ` AND (b.kode_booking LIKE ? OR u.nama LIKE ? OR k.nomor_polisi LIKE ?)`;
            const search = `%${q.trim()}%`;
            params.push(search, search, search);
        }

        query += ` ORDER BY b.id DESC`;

        const [bookings] = await db.query(query, params);

        // Fetch detail layanan for each booking
        const bookingIds = bookings.map((b) => b.id);
        let detailsMap = {};

        if (bookingIds.length > 0) {
            const [details] = await db.query(
                `SELECT bd.booking_id, bd.layanan_id, bd.harga, bd.qty, bd.subtotal, l.nama_layanan
                 FROM booking_detail bd
                 LEFT JOIN layanan l ON bd.layanan_id = l.id
                 WHERE bd.booking_id IN (${bookingIds.map(() => "?").join(",")})`,
                bookingIds
            );

            details.forEach((d) => {
                if (!detailsMap[d.booking_id]) {
                    detailsMap[d.booking_id] = [];
                }
                detailsMap[d.booking_id].push(d);
            });
        }

        const enriched = bookings.map((b) => ({
            ...b,
            layanan_list: detailsMap[b.id] || [],
        }));

        return res.json({
            success: true,
            data: enriched,
        });
    } catch (err) {
        console.error("getBookings error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mengambil daftar booking",
            error: err.message,
        });
    }
};

/**
 * PUT /api/admin/bookings/:id/status
 * Body: { status, catatan_admin }
 * Transitions allowed:
 * menunggu -> dikonfirmasi
 * dikonfirmasi -> diproses
 * diproses -> selesai
 * any -> dibatalkan (with reason)
 */
const updateBookingStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { status, catatan_admin } = req.body;

        const allowedStatuses = ["menunggu", "dikonfirmasi", "diproses", "selesai", "dibatalkan"];
        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Status tidak valid. Pilihan: " + allowedStatuses.join(", "),
            });
        }

        const [rows] = await db.query("SELECT * FROM booking WHERE id = ?", [id]);
        if (rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Booking tidak ditemukan",
            });
        }

        const currentBooking = rows[0];

        // Validasi pembatalan harus ada alasan jika status dibatalkan
        let note = catatan_admin !== undefined ? catatan_admin : currentBooking.catatan_admin;

        const adminId = req.user?.id || null;
        const adminName = req.user?.nama || "Admin AutoCare";
        const adminRole = req.user?.role || "admin";

        await db.query(
            "UPDATE booking SET status = ?, catatan_admin = ?, processed_by = ?, processed_by_name = ?, processed_by_role = ?, processed_at = NOW(), updated_at = NOW() WHERE id = ?",
            [status, note, adminId, adminName, adminRole, id]
        );

        // Catat jejak audit status booking
        await logAudit(
            adminId,
            adminName,
            adminRole,
            "UPDATE_BOOKING_STATUS",
            "booking",
            id,
            `Mengubah status booking #${currentBooking.kode_booking} menjadi ${status}${note ? ' (Catatan: ' + note + ')' : ''}`
        );

        // Jika selesai, jika ada payment manual, update status settlement
        if (status === "selesai") {
            await db.query(
                "UPDATE payments SET transaction_status = 'settlement', status_verifikasi = 'terverifikasi', settlement_time = NOW() WHERE booking_id = ? AND transaction_status != 'settlement'",
                [id]
            );
        }

        // Otomatis buat dan kirim notifikasi jika status benar-benar berubah (hindari duplikasi)
        if (currentBooking.status !== status) {
            notifyBookingStatusChanged(id, status, note).catch((e) =>
                console.error("Error triggering booking notification:", e.message)
            );
        }

        return res.json({
            success: true,
            message: `Status booking #${currentBooking.kode_booking} berhasil diubah menjadi ${status}`,
            data: {
                id,
                kode_booking: currentBooking.kode_booking,
                status,
                catatan_admin: note,
            },
        });
    } catch (err) {
        console.error("updateBookingStatus error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mengubah status booking",
            error: err.message,
        });
    }
};

/**
 * DELETE /api/admin/bookings/:id
 */
const deleteBooking = async (req, res) => {
    try {
        const { id } = req.params;

        const [existing] = await db.query("SELECT * FROM booking WHERE id = ?", [id]);
        if (existing.length === 0) {
            return res.status(404).json({ success: false, message: "Booking tidak ditemukan" });
        }

        // Delete associated details & payments first
        await db.query("DELETE FROM booking_detail WHERE booking_id = ?", [id]);
        await db.query("DELETE FROM payments WHERE booking_id = ?", [id]);
        await db.query("DELETE FROM booking WHERE id = ?", [id]);

        return res.json({
            success: true,
            message: "Data booking berhasil dihapus",
        });
    } catch (err) {
        console.error("deleteBooking error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal menghapus booking",
            error: err.message,
        });
    }
};

// ==========================================
// 6. SERVICE HISTORY
// ==========================================

/**
 * GET /api/admin/service-history
 * Returns completed bookings with service details, cost, dates
 */
const getServiceHistory = async (req, res) => {
    try {
        const { startDate, endDate, q, date } = req.query;

        let query = `
            SELECT
                b.id,
                b.kode_booking,
                b.tanggal_booking,
                b.jam_booking,
                b.keluhan,
                b.total_harga,
                b.status,
                b.catatan_admin,
                b.processed_by,
                b.processed_by_name,
                b.processed_by_role,
                b.processed_at,
                b.created_at,
                u.nama AS nama_pelanggan,
                u.email AS email_pelanggan,
                u.no_hp AS no_hp_pelanggan,
                k.merek,
                k.model,
                k.nomor_polisi,
                bgk.nama_bengkel,
                p.transaction_status AS status_pembayaran,
                p.metode_pembayaran
            FROM booking b
            LEFT JOIN users u ON b.user_id = u.id
            LEFT JOIN kendaraan k ON b.kendaraan_id = k.id
            LEFT JOIN bengkel bgk ON b.bengkel_id = bgk.id
            LEFT JOIN payments p ON b.id = p.booking_id
            WHERE b.status = 'selesai'
        `;
        const params = [];

        if (date && date.trim()) {
            query += ` AND DATE(b.tanggal_booking) = ?`;
            params.push(date.trim());
        } else {
            if (startDate) {
                query += ` AND DATE(b.tanggal_booking) >= ?`;
                params.push(startDate);
            }

            if (endDate) {
                query += ` AND DATE(b.tanggal_booking) <= ?`;
                params.push(endDate);
            }
        }

        if (q && q.trim()) {
            query += ` AND (b.kode_booking LIKE ? OR u.nama LIKE ? OR k.nomor_polisi LIKE ?)`;
            const search = `%${q.trim()}%`;
            params.push(search, search, search);
        }

        query += ` ORDER BY b.tanggal_booking DESC, b.id DESC`;

        const [history] = await db.query(query, params);

        return res.json({
            success: true,
            data: history,
        });
    } catch (err) {
        console.error("getServiceHistory error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mengambil riwayat servis",
            error: err.message,
        });
    }
};

/**
 * GET /api/admin/invoice/:bookingId
 * Returns complete invoice payload (workshop identity, booking, customer, vehicle, itemized services, payment)
 */
const getInvoiceDetail = async (req, res) => {
    try {
        const { bookingId } = req.params;

        const [bookings] = await db.query(
            `SELECT
                b.id,
                b.kode_booking,
                b.tanggal_booking,
                b.jam_booking,
                b.keluhan,
                b.total_harga,
                b.status,
                b.catatan_admin,
                b.processed_by,
                b.processed_by_name,
                b.processed_by_role,
                b.processed_at,
                b.created_at,
                u.nama AS nama_pelanggan,
                u.email AS email_pelanggan,
                u.no_hp AS no_hp_pelanggan,
                k.merek,
                k.model,
                k.tahun,
                k.nomor_polisi,
                k.kilometer,
                bgk.nama_bengkel,
                bgk.alamat AS alamat_bengkel,
                bgk.no_hp AS telepon_bengkel
            FROM booking b
            LEFT JOIN users u ON b.user_id = u.id
            LEFT JOIN kendaraan k ON b.kendaraan_id = k.id
            LEFT JOIN bengkel bgk ON b.bengkel_id = bgk.id
            WHERE b.id = ?
            LIMIT 1`,
            [bookingId]
        );

        if (bookings.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Data booking/faktur tidak ditemukan",
            });
        }

        const [items] = await db.query(
            `SELECT
                bd.id,
                bd.layanan_id,
                COALESCE(l.nama_layanan, 'Layanan Servis') AS nama_layanan,
                l.deskripsi,
                bd.harga,
                COALESCE(bd.qty, 1) AS qty,
                COALESCE(bd.subtotal, bd.harga * COALESCE(bd.qty, 1)) AS subtotal
            FROM booking_detail bd
            LEFT JOIN layanan l ON bd.layanan_id = l.id
            WHERE bd.booking_id = ?
            ORDER BY bd.id ASC`,
            [bookingId]
        );

        const [payments] = await db.query(
            `SELECT
                p.id,
                p.order_id,
                p.gross_amount,
                p.transaction_status,
                p.payment_type,
                p.metode_pembayaran,
                p.status_verifikasi,
                p.transaction_time,
                p.settlement_time,
                p.verified_at,
                admin_u.nama AS verified_by_nama
            FROM payments p
            LEFT JOIN users admin_u ON p.verified_by = admin_u.id
            WHERE p.booking_id = ?
            ORDER BY p.id DESC
            LIMIT 1`,
            [bookingId]
        );

        const [settingsRows] = await db.query("SELECT * FROM admin_settings ORDER BY id ASC LIMIT 1");
        const workshop = settingsRows.length > 0 ? settingsRows[0] : {
            nama_autocare: "AutoCare Service Center",
            alamat_autocare: "Jl. Raya Otomotif No. 123",
            nama_admin: "Administrator AutoCare",
            kontak_admin: "-",
        };

        return res.json({
            success: true,
            data: {
                workshop,
                booking: bookings[0],
                items,
                payment: payments[0] || null,
            },
        });
    } catch (err) {
        console.error("getInvoiceDetail error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal memuat detail faktur servis",
            error: err.message,
        });
    }
};

// ==========================================
// 7. PAYMENTS MANAGEMENT
// ==========================================

/**
 * GET /api/admin/payments
 * Query params: status, q
 */
const getPayments = async (req, res) => {
    try {
        const { status, q } = req.query;

        let query = `
            SELECT
                p.id,
                p.booking_id,
                p.order_id,
                p.gross_amount,
                p.transaction_status,
                p.payment_type,
                p.metode_pembayaran,
                p.status_verifikasi,
                p.bukti_transfer,
                p.catatan,
                p.catatan_penolakan,
                p.verified_by,
                p.verified_at,
                p.transaction_time,
                p.settlement_time,
                p.created_at,
                b.kode_booking,
                b.status AS status_booking,
                u.nama AS nama_pelanggan,
                u.email AS email_pelanggan,
                u.no_hp AS no_hp_pelanggan,
                admin_u.nama AS verified_by_nama,
                admin_u.role AS verified_by_role
            FROM payments p
            LEFT JOIN booking b ON p.booking_id = b.id
            LEFT JOIN users u ON b.user_id = u.id
            LEFT JOIN users admin_u ON p.verified_by = admin_u.id
            WHERE 1=1
        `;
        const params = [];

        if (status && status !== "semua") {
            const statusLower = status.toLowerCase();
            if (statusLower === "menunggu_verifikasi") {
                query += ` AND p.status_verifikasi = 'menunggu_verifikasi'`;
            } else if (statusLower === "belum_dibayar") {
                query += ` AND (p.status_verifikasi = 'belum_dibayar' OR p.status_verifikasi = 'menunggu_pembayaran')`;
            } else if (statusLower === "terverifikasi" || statusLower === "lunas") {
                query += ` AND (p.status_verifikasi IN ('terverifikasi', 'diterima') OR p.transaction_status = 'settlement')`;
            } else if (statusLower === "ditolak") {
                query += ` AND (p.status_verifikasi = 'ditolak' OR p.transaction_status IN ('deny', 'cancel'))`;
            } else {
                query += ` AND (p.transaction_status = ? OR p.status_verifikasi = ?)`;
                params.push(status, status);
            }
        }

        if (q && q.trim()) {
            query += ` AND (p.order_id LIKE ? OR b.kode_booking LIKE ? OR u.nama LIKE ? OR u.no_hp LIKE ? OR u.email LIKE ?)`;
            const search = `%${q.trim()}%`;
            params.push(search, search, search, search, search);
        }

        query += ` ORDER BY p.id DESC`;

        const [payments] = await db.query(query, params);

        return res.json({
            success: true,
            data: payments,
        });
    } catch (err) {
        console.error("getPayments error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mengambil daftar pembayaran",
            error: err.message,
        });
    }
};

/**
 * PUT /api/admin/payments/:id/verify
 * Body: { status_verifikasi: 'terverifikasi' | 'ditolak', catatan }
 */
const verifyPayment = async (req, res) => {
    try {
        const { id } = req.params;
        const { status_verifikasi, catatan } = req.body;

        if (!["terverifikasi", "ditolak"].includes(status_verifikasi)) {
            return res.status(400).json({
                success: false,
                message: "Status verifikasi harus 'terverifikasi' atau 'ditolak'",
            });
        }

        const [payments] = await db.query("SELECT * FROM payments WHERE id = ?", [id]);
        if (payments.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Data pembayaran tidak ditemukan",
            });
        }

        const payment = payments[0];
        const isApprove = status_verifikasi === "terverifikasi";
        const newTxStatus = isApprove ? "settlement" : "deny";
        const catatanPenolakan = isApprove ? null : (catatan || "Bukti pembayaran ditolak oleh admin");
        const adminId = req.user?.id || null;
        const adminName = req.user?.nama || "Admin AutoCare";
        const adminRole = req.user?.role || "admin";

        await db.query(
            `UPDATE payments
             SET status_verifikasi = ?,
                 transaction_status = ?,
                 catatan = COALESCE(?, catatan),
                 catatan_penolakan = ?,
                 verified_by = ?,
                 verified_by_role = ?,
                 verified_at = NOW(),
                 settlement_time = ${isApprove ? "NOW()" : "NULL"},
                 updated_at = NOW()
             WHERE id = ?`,
            [status_verifikasi, newTxStatus, catatan || null, catatanPenolakan, adminId, adminRole, id]
        );

        // Catat jejak audit verifikasi pembayaran
        await logAudit(
            adminId,
            adminName,
            adminRole,
            "VERIFY_PAYMENT",
            "payment",
            id,
            `Memverifikasi pembayaran Order ID #${payment.order_id || id} (${status_verifikasi})`
        );

        // Jika diverifikasi, konfirmasi booking secara otomatis jika statusnya 'menunggu'
        if (isApprove && payment.booking_id) {
            await db.query(
                "UPDATE booking SET status = 'dikonfirmasi', processed_by = ?, processed_by_name = ?, processed_by_role = ?, processed_at = NOW() WHERE id = ? AND status = 'menunggu'",
                [adminId, adminName, adminRole, payment.booking_id]
            );
        }

        return res.json({
            success: true,
            message: `Pembayaran berhasil ${isApprove ? "diverifikasi (Disetujui)" : "ditolak"}`,
        });
    } catch (err) {
        console.error("verifyPayment error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal memverifikasi pembayaran",
            error: err.message,
        });
    }
};

// ==========================================
// 8. SERVICES (LAYANAN) CRUD
// ==========================================

/**
 * GET /api/admin/services
 */
const getServices = async (req, res) => {
    try {
        const [services] = await db.query(
            `SELECT
                l.*,
                (SELECT COUNT(*) FROM booking_detail bd WHERE bd.layanan_id = l.id) AS total_dipakai
             FROM layanan l
             ORDER BY l.id ASC`
        );

        return res.json({
            success: true,
            data: services,
        });
    } catch (err) {
        console.error("getServices error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mengambil daftar layanan",
            error: err.message,
        });
    }
};

/**
 * POST /api/admin/services
 * Body: { nama_layanan, deskripsi, harga, estimasi_menit, foto, status }
 */
const createService = async (req, res) => {
    try {
        const { nama_layanan, deskripsi, harga, estimasi_menit, foto, status } = req.body;

        if (!nama_layanan || !harga) {
            return res.status(400).json({
                success: false,
                message: "Nama layanan dan harga wajib diisi",
            });
        }

        const [result] = await db.query(
            `INSERT INTO layanan (nama_layanan, deskripsi, harga, estimasi_menit, foto, status)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
                nama_layanan.trim(),
                deskripsi || "",
                Number(harga),
                Number(estimasi_menit) || 60,
                foto || "",
                status || "aktif",
            ]
        );

        return res.status(201).json({
            success: true,
            message: "Layanan baru berhasil ditambahkan",
            data: {
                id: result.insertId,
                nama_layanan,
                harga: Number(harga),
                status: status || "aktif",
            },
        });
    } catch (err) {
        console.error("createService error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal membuat layanan",
            error: err.message,
        });
    }
};

/**
 * PUT /api/admin/services/:id
 */
const updateService = async (req, res) => {
    try {
        const { id } = req.params;
        const { nama_layanan, deskripsi, harga, estimasi_menit, foto, status } = req.body;

        const [existing] = await db.query("SELECT * FROM layanan WHERE id = ?", [id]);
        if (existing.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Layanan tidak ditemukan",
            });
        }

        await db.query(
            `UPDATE layanan
             SET nama_layanan = COALESCE(?, nama_layanan),
                 deskripsi = COALESCE(?, deskripsi),
                 harga = COALESCE(?, harga),
                 estimasi_menit = COALESCE(?, estimasi_menit),
                 foto = COALESCE(?, foto),
                 status = COALESCE(?, status)
             WHERE id = ?`,
            [
                nama_layanan !== undefined ? nama_layanan.trim() : null,
                deskripsi !== undefined ? deskripsi : null,
                harga !== undefined ? Number(harga) : null,
                estimasi_menit !== undefined ? Number(estimasi_menit) : null,
                foto !== undefined ? foto : null,
                status !== undefined ? status : null,
                id,
            ]
        );

        return res.json({
            success: true,
            message: "Layanan berhasil diperbarui",
        });
    } catch (err) {
        console.error("updateService error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal memperbarui layanan",
            error: err.message,
        });
    }
};

/**
 * DELETE /api/admin/services/:id
 * Toggle status or remove
 */
const deleteService = async (req, res) => {
    try {
        const { id } = req.params;

        // Check if referenced in booking_detail
        const [refs] = await db.query(
            "SELECT COUNT(*) AS total FROM booking_detail WHERE layanan_id = ?",
            [id]
        );

        if (refs[0]?.total > 0) {
            // Soft delete by setting status nonaktif
            await db.query("UPDATE layanan SET status = 'nonaktif' WHERE id = ?", [id]);
            return res.json({
                success: true,
                message: "Layanan pernah digunakan pada booking servis, status diubah menjadi 'nonaktif'.",
            });
        }

        await db.query("DELETE FROM layanan WHERE id = ?", [id]);
        return res.json({
            success: true,
            message: "Layanan berhasil dihapus",
        });
    } catch (err) {
        console.error("deleteService error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal menghapus layanan",
            error: err.message,
        });
    }
};

// ==========================================
// 9. REPORTS & ANALYTICS
// ==========================================

/**
 * GET /api/admin/reports
 * Aggregated analytics for revenue, bookings, status breakdown
 */
const getReports = async (req, res) => {
    try {
        const { year = new Date().getFullYear() } = req.query;

        // Revenue per month in chosen year
        const [monthly] = await db.query(
            `SELECT
                MONTH(tanggal_booking) AS bulan,
                COUNT(*) AS total_booking,
                SUM(CASE WHEN status = 'selesai' THEN 1 ELSE 0 END) AS booking_selesai,
                SUM(CASE WHEN status = 'dibatalkan' THEN 1 ELSE 0 END) AS booking_batal,
                COALESCE(SUM(CASE WHEN status = 'selesai' THEN total_harga ELSE 0 END), 0) AS total_pendapatan
             FROM booking
             WHERE YEAR(tanggal_booking) = ?
             GROUP BY MONTH(tanggal_booking)
             ORDER BY bulan ASC`,
            [Number(year)]
        );

        // Overall stats
        const [overall] = await db.query(`
            SELECT
                COUNT(*) AS grand_total_booking,
                SUM(CASE WHEN status = 'selesai' THEN 1 ELSE 0 END) AS grand_total_selesai,
                SUM(CASE WHEN status = 'dibatalkan' THEN 1 ELSE 0 END) AS grand_total_batal,
                COALESCE(SUM(CASE WHEN status = 'selesai' THEN total_harga ELSE 0 END), 0) AS grand_total_pendapatan,
                COALESCE(AVG(CASE WHEN status = 'selesai' THEN total_harga ELSE NULL END), 0) AS rata_rata_booking
            FROM booking
        `);

        // Service performance breakdown
        const [servicesSummary] = await db.query(`
            SELECT
                l.id,
                l.nama_layanan,
                COUNT(bd.id) AS total_order,
                COALESCE(SUM(bd.subtotal), 0) AS total_omset
            FROM layanan l
            LEFT JOIN booking_detail bd ON l.id = bd.layanan_id
            GROUP BY l.id, l.nama_layanan
            ORDER BY total_omset DESC
        `);

        return res.json({
            success: true,
            data: {
                year: Number(year),
                monthly,
                overall: overall[0] || {},
                servicesSummary,
            },
        });
    } catch (err) {
        console.error("getReports error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal membuat laporan analitik",
            error: err.message,
        });
    }
};

// ==========================================
// 10. SETTINGS
// ==========================================

/**
 * GET /api/admin/settings
 */
const getSettings = async (req, res) => {
    try {
        const [rows] = await db.query("SELECT * FROM admin_settings ORDER BY id ASC LIMIT 1");
        const settings = rows.length > 0 ? rows[0] : {};

        return res.json({
            success: true,
            data: settings,
        });
    } catch (err) {
        console.error("getSettings error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mengambil pengaturan admin",
            error: err.message,
        });
    }
};

/**
 * PUT /api/admin/settings
 * Body: { nama_admin, kontak_admin, nama_autocare, alamat_autocare }
 */
const updateSettings = async (req, res) => {
    try {
        const { nama_admin, kontak_admin, nama_autocare, alamat_autocare } = req.body;

        const [rows] = await db.query("SELECT id FROM admin_settings LIMIT 1");

        if (rows.length === 0) {
            await db.query(
                `INSERT INTO admin_settings (nama_admin, kontak_admin, nama_autocare, alamat_autocare)
                 VALUES (?, ?, ?, ?)`,
                [nama_admin || "", kontak_admin || "", nama_autocare || "", alamat_autocare || ""]
            );
        } else {
            await db.query(
                `UPDATE admin_settings
                 SET nama_admin = COALESCE(?, nama_admin),
                     kontak_admin = COALESCE(?, kontak_admin),
                     nama_autocare = COALESCE(?, nama_autocare),
                     alamat_autocare = COALESCE(?, alamat_autocare),
                     updated_at = NOW()
                 WHERE id = ?`,
                [nama_admin, kontak_admin, nama_autocare, alamat_autocare, rows[0].id]
            );
        }

        return res.json({
            success: true,
            message: "Pengaturan berhasil disimpan",
        });
    } catch (err) {
        console.error("updateSettings error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal menyimpan pengaturan",
            error: err.message,
        });
    }
};

// ==========================================
// 10. SUPER ADMIN - ADMIN MANAGEMENT & AUDIT LOGS
// ==========================================

/**
 * GET /api/admin/admins
 * List all admin & super_admin accounts
 */
const getAdmins = async (req, res) => {
    try {
        const [admins] = await db.query(
            `SELECT id, nama, email, no_hp, role, status, is_active, cabang_bengkel, created_at, updated_at
             FROM users
             WHERE role IN ('admin', 'super_admin')
             ORDER BY CASE WHEN role = 'super_admin' THEN 0 ELSE 1 END, id ASC`
        );
        return res.json({
            success: true,
            data: admins,
        });
    } catch (err) {
        console.error("getAdmins error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mengambil daftar akun admin",
            error: err.message,
        });
    }
};

/**
 * POST /api/admin/admins
 * Create new admin / super_admin account
 */
const createAdmin = async (req, res) => {
    try {
        const { nama, email, password, no_hp, role, cabang_bengkel, status } = req.body;
        if (!nama || !nama.trim() || !email || !email.trim() || !password || !password.trim()) {
            return res.status(400).json({
                success: false,
                message: "Nama lengkap, email, dan password wajib diisi",
            });
        }
        const emailClean = email.trim().toLowerCase();
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(emailClean)) {
            return res.status(400).json({
                success: false,
                message: "Format email tidak valid",
            });
        }
        if (password.trim().length < 6) {
            return res.status(400).json({
                success: false,
                message: "Password minimal 6 karakter",
            });
        }
        const cleanPhone = (no_hp || "").trim();
        if (cleanPhone) {
            const digitsOnly = cleanPhone.replace(/[\s\-+()]/g, "");
            if (!/^\d{8,15}$/.test(digitsOnly)) {
                return res.status(400).json({
                    success: false,
                    message: "Nomor handphone / WhatsApp harus berisi 8-15 digit angka",
                });
            }
        }
        const [existing] = await db.query("SELECT id FROM users WHERE LOWER(email) = ?", [emailClean]);
        if (existing.length > 0) {
            return res.status(400).json({
                success: false,
                message: "Email sudah digunakan oleh akun lain",
            });
        }
        const targetRole = role === "super_admin" ? "super_admin" : "admin";
        const hashedPassword = await bcrypt.hash(password.trim(), 10);
        const branch = (cabang_bengkel || "AutoCare Cikarang").trim();
        const initialStatus = status === "nonaktif" ? "nonaktif" : "aktif";
        const initialIsActive = initialStatus === "aktif" ? 1 : 0;

        const [result] = await db.query(
            `INSERT INTO users (nama, nama_lengkap, email, no_hp, kontak, password, role, status, is_active, cabang_bengkel, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
            [nama.trim(), nama.trim(), emailClean, cleanPhone, cleanPhone, hashedPassword, targetRole, initialStatus, initialIsActive, branch]
        );

        await logAudit(
            req.user.id,
            req.user.nama,
            req.user.role,
            "CREATE_ADMIN",
            "admin",
            result.insertId,
            `Membuat akun admin baru: ${nama.trim()} (${targetRole})`
        );

        return res.status(201).json({
            success: true,
            message: `Akun admin ${nama.trim()} (${targetRole === "super_admin" ? "Super Admin" : "Admin"}) berhasil dibuat`,
            data: {
                id: result.insertId,
                nama: nama.trim(),
                email: emailClean,
                no_hp: cleanPhone,
                role: targetRole,
                cabang_bengkel: branch,
                status: initialStatus,
                is_active: initialIsActive,
            },
        });
    } catch (err) {
        console.error("createAdmin error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal membuat akun admin baru",
            error: err.message,
        });
    }
};

/**
 * PUT /api/admin/admins/:id
 * Update admin data, role, or password
 */
const updateAdmin = async (req, res) => {
    try {
        const { id } = req.params;
        const { nama, email, no_hp, role, cabang_bengkel, password, status, is_active } = req.body;

        const [existing] = await db.query("SELECT * FROM users WHERE id = ?", [id]);
        if (existing.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Akun admin tidak ditemukan",
            });
        }

        const targetAdmin = existing[0];

        // CEGAH Super Admin menonaktifkan akun sendiri atau mengubah role sendiri menjadi admin biasa
        if (Number(id) === Number(req.user.id)) {
            if (role && role !== "super_admin") {
                return res.status(400).json({
                    success: false,
                    message: "Anda tidak dapat menurunkan peran (role) akun Anda sendiri dari Super Admin",
                });
            }
            if (status === "nonaktif" || is_active === 0 || is_active === false) {
                return res.status(400).json({
                    success: false,
                    message: "Anda tidak dapat menonaktifkan akun Super Admin Anda sendiri",
                });
            }
        }

        const updates = [];
        const params = [];

        if (nama !== undefined && nama.trim()) {
            updates.push("nama = ?", "nama_lengkap = ?");
            params.push(nama.trim(), nama.trim());
        }
        if (no_hp !== undefined) {
            const cleanPhone = (no_hp || "").trim();
            updates.push("no_hp = ?", "kontak = ?");
            params.push(cleanPhone, cleanPhone);
        }
        if (email !== undefined && email.trim()) {
            const emailClean = email.trim().toLowerCase();
            const [duplicate] = await db.query(
                "SELECT id FROM users WHERE LOWER(email) = ? AND id != ?",
                [emailClean, id]
            );
            if (duplicate.length > 0) {
                return res.status(400).json({
                    success: false,
                    message: "Email sudah digunakan oleh akun lain",
                });
            }
            updates.push("email = ?");
            params.push(emailClean);
        }
        if (role !== undefined) {
            const targetRole = role === "super_admin" ? "super_admin" : "admin";
            updates.push("role = ?");
            params.push(targetRole);
        }
        if (cabang_bengkel !== undefined) {
            updates.push("cabang_bengkel = ?");
            params.push(cabang_bengkel.trim());
        }
        if (status !== undefined) {
            updates.push("status = ?");
            params.push(status);
        }
        if (is_active !== undefined) {
            updates.push("is_active = ?");
            params.push(is_active ? 1 : 0);
        }
        if (password && password.trim()) {
            const hashedPassword = await bcrypt.hash(password.trim(), 10);
            updates.push("password = ?");
            params.push(hashedPassword);
        }

        if (updates.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Tidak ada data yang diperbarui",
            });
        }

        updates.push("updated_at = NOW()");
        params.push(id);
        await db.query(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`, params);

        await logAudit(
            req.user.id,
            req.user.nama,
            req.user.role,
            "UPDATE_ADMIN",
            "admin",
            id,
            `Memperbarui profil akun admin: ${targetAdmin.nama}`
        );

        return res.json({
            success: true,
            message: "Data admin berhasil diperbarui",
        });
    } catch (err) {
        console.error("updateAdmin error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal memperbarui data admin",
            error: err.message,
        });
    }
};

/**
 * PATCH /api/admin/admins/:id/status
 * Toggle active / nonactive status
 */
const toggleAdminStatus = async (req, res) => {
    try {
        const { id } = req.params;
        if (Number(id) === Number(req.user.id)) {
            return res.status(400).json({
                success: false,
                message: "Anda tidak dapat menonaktifkan akun Anda sendiri",
            });
        }

        const [existing] = await db.query(
            "SELECT id, nama, role, status, is_active FROM users WHERE id = ?",
            [id]
        );
        if (existing.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Akun admin tidak ditemukan",
            });
        }

        const current = existing[0];
        const newStatus = current.status === "aktif" ? "nonaktif" : "aktif";
        const newIsActive = newStatus === "aktif" ? 1 : 0;

        await db.query(
            "UPDATE users SET status = ?, is_active = ?, updated_at = NOW() WHERE id = ?",
            [newStatus, newIsActive, id]
        );

        await logAudit(
            req.user.id,
            req.user.nama,
            req.user.role,
            "TOGGLE_ADMIN_STATUS",
            "admin",
            id,
            `Mengubah status admin ${current.nama} menjadi ${newStatus}`
        );

        return res.json({
            success: true,
            message: `Status akun admin ${current.nama} berhasil diubah menjadi ${newStatus}`,
            status: newStatus,
            is_active: newIsActive,
        });
    } catch (err) {
        console.error("toggleAdminStatus error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mengubah status admin",
            error: err.message,
        });
    }
};

/**
 * DELETE /api/admin/admins/:id
 * Deactivate / delete admin
 */
const deleteAdmin = async (req, res) => {
    try {
        const { id } = req.params;
        if (Number(id) === Number(req.user.id)) {
            return res.status(400).json({
                success: false,
                message: "Anda tidak dapat menghapus akun Super Admin Anda sendiri",
            });
        }

        const [existing] = await db.query(
            "SELECT id, nama, email, role FROM users WHERE id = ? AND role IN ('admin', 'super_admin')",
            [id]
        );
        if (existing.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Akun admin tidak ditemukan",
            });
        }

        // Hapus akun admin dari database secara permanen
        await db.query("DELETE FROM users WHERE id = ? AND role IN ('admin', 'super_admin')", [id]);

        await logAudit(
            req.user.id,
            req.user.nama,
            req.user.role,
            "DELETE_ADMIN",
            "admin",
            id,
            `Menghapus akun admin secara permanen: ${existing[0].nama} (${existing[0].email})`
        );

        return res.json({
            success: true,
            message: `Akun admin ${existing[0].nama} berhasil dihapus secara permanen`,
        });
    } catch (err) {
        console.error("deleteAdmin error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal menghapus admin",
            error: err.message,
        });
    }
};

/**
 * GET /api/admin/audit-logs
 * Fetch recent audit trail logs
 */
const getAuditLogs = async (req, res) => {
    try {
        const limit = Math.min(Number(req.query.limit) || 50, 200);
        const [logs] = await db.query(
            `SELECT id, admin_id, admin_name, admin_role, action, target_type, target_id, details, created_at
             FROM admin_audit_logs
             ORDER BY id DESC
             LIMIT ?`,
            [limit]
        );
        return res.json({
            success: true,
            data: logs,
        });
    } catch (err) {
        console.error("getAuditLogs error:", err);
        return res.status(500).json({
            success: false,
            message: "Gagal mengambil jejak audit",
            error: err.message,
        });
    }
};

module.exports = {
    login,
    getMe,
    updateOwnProfile,
    getDashboard,
    getUsers,
    getUserDetail,
    createUser,
    updateUser,
    deleteUser,
    getVehicles,
    updateVehicle,
    deleteVehicle,
    getBookings,
    updateBookingStatus,
    deleteBooking,
    getServiceHistory,
    getInvoiceDetail,
    getPayments,
    verifyPayment,
    getServices,
    createService,
    updateService,
    deleteService,
    getReports,
    getSettings,
    updateSettings,
    getAdmins,
    createAdmin,
    updateAdmin,
    toggleAdminStatus,
    deleteAdmin,
    getAuditLogs,
};
