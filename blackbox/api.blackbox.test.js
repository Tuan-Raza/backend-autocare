import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "http";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const bcrypt = require("bcryptjs");
const app = require("../server");
const { db, testConnection } = require("../config/database");

let server;
let baseUrl;

const ts = Date.now();
const testUser = {
    nama: "Blackbox Tester",
    email: `bb_user_${ts}@example.com`,
    noHp: "081234500001",
    password: "Password123!",
    newPassword: "PasswordBaru123!",
};

const testAdminEmail = `bb_admin_${ts}@example.com`;
const testSuperAdminEmail = `bb_superadmin_${ts}@example.com`;
const adminPassword = "AdminPassword123!";

let userId = null;
let userToken = null;
let adminId = null;
let adminToken = null;
let superAdminId = null;
let superAdminToken = null;

let kendaraanId = null;
let kendaraanDeleteId = null;
let bengkelId = null;
let layananId = null;
let bookingId = null;
let bookingCancelId = null;
let paymentOrderId = null;
let createdServiceId = null;

async function request(method, path, { body, token, headers = {} } = {}) {
    const reqHeaders = { ...headers };
    if (body !== undefined && !reqHeaders["Content-Type"]) {
        reqHeaders["Content-Type"] = "application/json";
    }
    if (token) {
        reqHeaders["Authorization"] = `Bearer ${token}`;
    }

    const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: reqHeaders,
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await res.text();
    let data = null;
    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        data = text;
    }
    return { status: res.status, ok: res.ok, data };
}

describe("AutoCare Backend - Black Box API Testing", () => {
    beforeAll(async () => {
        await testConnection();

        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;

        const hashedAdminPw = await bcrypt.hash(adminPassword, 10);
        const [admRes] = await db.query(
            `INSERT INTO users (nama, email, no_hp, password, nama_lengkap, kontak, role, status)
             VALUES (?, ?, ?, ?, ?, ?, 'admin', 'aktif')`,
            ["BB Admin", testAdminEmail, "081200000001", hashedAdminPw, "BB Admin", "081200000001"]
        );
        adminId = admRes.insertId;

        const [supRes] = await db.query(
            `INSERT INTO users (nama, email, no_hp, password, nama_lengkap, kontak, role, status)
             VALUES (?, ?, ?, ?, ?, ?, 'super_admin', 'aktif')`,
            ["BB Super Admin", testSuperAdminEmail, "081200000002", hashedAdminPw, "BB Super Admin", "081200000002"]
        );
        superAdminId = supRes.insertId;
    }, 20000);

    afterAll(async () => {
        try {
            if (bookingId) {
                await db.query("DELETE FROM payments WHERE booking_id = ?", [bookingId]);
                await db.query("DELETE FROM booking_detail WHERE booking_id = ?", [bookingId]);
                await db.query("DELETE FROM booking WHERE id = ?", [bookingId]);
            }
            if (bookingCancelId) {
                await db.query("DELETE FROM payments WHERE booking_id = ?", [bookingCancelId]);
                await db.query("DELETE FROM booking_detail WHERE booking_id = ?", [bookingCancelId]);
                await db.query("DELETE FROM booking WHERE id = ?", [bookingCancelId]);
            }
            if (kendaraanId) {
                await db.query("DELETE FROM kendaraan WHERE id = ?", [kendaraanId]);
            }
            if (kendaraanDeleteId) {
                await db.query("DELETE FROM kendaraan WHERE id = ?", [kendaraanDeleteId]);
            }
            if (createdServiceId) {
                await db.query("DELETE FROM layanan WHERE id = ?", [createdServiceId]);
            }
            if (userId) {
                await db.query("DELETE FROM notifications WHERE user_id = ?", [userId]);
                await db.query("DELETE FROM email_changes WHERE user_id = ?", [userId]);
                await db.query("DELETE FROM users WHERE id = ?", [userId]);
            }
            await db.query("DELETE FROM email_verifications WHERE email = ?", [testUser.email]);
            if (adminId) {
                await db.query("DELETE FROM admin_audit_logs WHERE admin_id = ?", [adminId]);
                await db.query("DELETE FROM users WHERE id = ?", [adminId]);
            }
            if (superAdminId) {
                await db.query("DELETE FROM admin_audit_logs WHERE admin_id = ?", [superAdminId]);
                await db.query("DELETE FROM users WHERE id = ?", [superAdminId]);
            }
        } catch (err) {
            console.error("Cleanup error:", err);
        }

        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }
    });

    // =========================================================
    // 1. HEALTH CHECK
    // =========================================================
    describe("1. Health Check (/)", () => {
        it("GET / harus mengembalikan status 200 dan success=true", async () => {
            const res = await request("GET", "/");
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            expect(typeof res.data.message).toBe("string");
        });
    });

    // =========================================================
    // 2. AUTHENTICATION & ACCOUNT
    // =========================================================
    describe("2. Authentication (/api/auth & /api/login)", () => {
        it("POST /api/auth/register -> 400 jika input wajib kosong", async () => {
            const res = await request("POST", "/api/auth/register", {
                body: { nama: "", email: "", password: "" },
            });
            expect(res.status).toBe(400);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/auth/register -> 400 jika format email tidak valid", async () => {
            const res = await request("POST", "/api/auth/register", {
                body: {
                    nama: testUser.nama,
                    email: "bukan-email",
                    noHp: testUser.noHp,
                    password: testUser.password,
                },
            });
            expect(res.status).toBe(400);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/auth/register -> 201 registrasi user baru dan tidak membocorkan OTP", async () => {
            const res = await request("POST", "/api/auth/register", {
                body: {
                    nama: testUser.nama,
                    email: testUser.email,
                    noHp: testUser.noHp,
                    password: testUser.password,
                },
            });
            expect(res.status).toBe(201);
            expect(res.data.success).toBe(true);
            expect(res.data.otp).toBeUndefined();
        }, 20000);

        it("POST /api/auth/verify-email -> 400 jika kode OTP salah", async () => {
            const res = await request("POST", "/api/auth/verify-email", {
                body: { email: testUser.email, kode: "000000" },
            });
            expect([400, 401]).toContain(res.status);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/auth/verify-email -> 200 verifikasi OTP valid dan aktivasi akun", async () => {
            const knownOtp = "123456";
            const hashedOtp = await bcrypt.hash(knownOtp, 10);
            await db.query(
                "UPDATE email_verifications SET kode = ?, attempts = 0 WHERE email = ?",
                [hashedOtp, testUser.email]
            );
            const res = await request("POST", "/api/auth/verify-email", {
                body: { email: testUser.email, kode: knownOtp },
            });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            expect(res.data.user?.email).toBe(testUser.email);
        });

        it("POST /api/auth/register -> 400/409 jika email sudah terdaftar", async () => {
            const res = await request("POST", "/api/auth/register", {
                body: {
                    nama: testUser.nama,
                    email: testUser.email,
                    noHp: testUser.noHp,
                    password: testUser.password,
                },
            });
            expect([400, 409]).toContain(res.status);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/auth/login -> 400 jika email/password kosong", async () => {
            const res = await request("POST", "/api/auth/login", {
                body: { email: "", password: "" },
            });
            expect(res.status).toBe(400);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/auth/login -> 401 jika password salah", async () => {
            const res = await request("POST", "/api/auth/login", {
                body: { email: testUser.email, password: "PasswordSalah!" },
            });
            expect(res.status).toBe(401);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/login (alias) -> 200 login berhasil & mengembalikan JWT token", async () => {
            const res = await request("POST", "/api/login", {
                body: { email: testUser.email, password: testUser.password },
            });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            expect(typeof res.data.token).toBe("string");
            expect(res.data.user.email).toBe(testUser.email);
            expect(res.data.user.role).toBe("user");
            userId = res.data.user.id;
            userToken = res.data.token;
        });

        it("GET /api/auth/me -> 401 tanpa Authorization header", async () => {
            const res = await request("GET", "/api/auth/me");
            expect(res.status).toBe(401);
            expect(res.data.success).toBe(false);
        });

        it("GET /api/auth/me -> 401 dengan token tidak valid", async () => {
            const res = await request("GET", "/api/auth/me", {
                token: "invalid.jwt.token",
            });
            expect(res.status).toBe(401);
            expect(res.data.success).toBe(false);
        });

        it("GET /api/auth/me -> 200 mengembalikan profil user yang sedang login", async () => {
            const res = await request("GET", "/api/auth/me", { token: userToken });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            expect(res.data.user.id).toBe(userId);
        });

        it("POST /api/auth/forgot-password -> 404 jika email tidak terdaftar", async () => {
            const res = await request("POST", "/api/auth/forgot-password", {
                body: { email: `tidak_ada_${ts}@example.com` },
            });
            expect(res.status).toBe(404);
            expect(res.data.success).toBe(false);
        });
    });

    // =========================================================
    // 3. USER PROFILE
    // =========================================================
    describe("3. User Profile (/api/user)", () => {
        it("GET /api/user/profile/99999999 -> 404 jika user tidak ditemukan", async () => {
            const res = await request("GET", "/api/user/profile/99999999");
            expect(res.status).toBe(404);
            expect(res.data.success).toBe(false);
        });

        it("GET /api/user/profile/:id -> 200 mengambil profil user", async () => {
            const res = await request("GET", `/api/user/profile/${userId}`);
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            expect(res.data.user.email).toBe(testUser.email);
        });

        it("PUT /api/user/profile/:id -> 200 memperbarui nama dan noHp", async () => {
            const res = await request("PUT", `/api/user/profile/${userId}`, {
                body: { nama: "Blackbox Tester Updated", noHp: "081234500099" },
            });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });

        it("PUT /api/user/change-password/:id -> 401/400 jika password lama salah", async () => {
            const res = await request("PUT", `/api/user/change-password/${userId}`, {
                body: {
                    passwordLama: "SalahPassword",
                    passwordBaru: testUser.newPassword,
                },
            });
            expect([400, 401]).toContain(res.status);
            expect(res.data.success).toBe(false);
        });

        it("PUT /api/user/change-password/:id -> 200 berhasil ganti password", async () => {
            const res = await request("PUT", `/api/user/change-password/${userId}`, {
                body: {
                    passwordLama: testUser.password,
                    passwordBaru: testUser.newPassword,
                },
            });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });
    });

    // =========================================================
    // 4. KENDARAAN CRUD
    // =========================================================
    describe("4. Kendaraan CRUD (/api/kendaraan)", () => {
        it("POST /api/kendaraan -> 400 jika field wajib tidak lengkap", async () => {
            const res = await request("POST", "/api/kendaraan", {
                body: { userId, merek: "Honda" },
            });
            expect(res.status).toBe(400);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/kendaraan -> 201 menambah kendaraan utama untuk booking", async () => {
            const res = await request("POST", "/api/kendaraan", {
                body: {
                    userId,
                    merek: "Toyota",
                    model: "Avanza",
                    tahun: 2022,
                    nomorPolisi: `B ${ts % 9999} BB`,
                    kilometer: 15000,
                },
            });
            expect(res.status).toBe(201);
            expect(res.data.success).toBe(true);
            expect(res.data.kendaraanId).toBeTruthy();
            kendaraanId = res.data.kendaraanId;
        });

        it("POST /api/kendaraan -> 201 menambah kendaraan kedua untuk uji hapus", async () => {
            const res = await request("POST", "/api/kendaraan", {
                body: {
                    userId,
                    merek: "Honda",
                    model: "Brio",
                    tahun: 2021,
                    nomorPolisi: `D ${ts % 9999} XX`,
                    kilometer: 10000,
                },
            });
            expect(res.status).toBe(201);
            kendaraanDeleteId = res.data.kendaraanId;
        });

        it("GET /api/kendaraan/user/:userId -> 200 mengembalikan daftar kendaraan user", async () => {
            const res = await request("GET", `/api/kendaraan/user/${userId}`);
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            expect(Array.isArray(res.data.data)).toBe(true);
            expect(res.data.data.some((k) => k.id === kendaraanId)).toBe(true);
        });

        it("PUT /api/kendaraan/:id -> 200 memperbarui data kendaraan", async () => {
            const res = await request("PUT", `/api/kendaraan/${kendaraanId}`, {
                body: {
                    merek: "Toyota",
                    model: "Avanza Veloz",
                    tahun: 2023,
                    nomorPolisi: `B ${ts % 9999} BB`,
                    kilometer: 16500,
                },
            });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });

        it("DELETE /api/kendaraan/:id -> 200 menghapus kendaraan kedua", async () => {
            const res = await request("DELETE", `/api/kendaraan/${kendaraanDeleteId}`);
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            kendaraanDeleteId = null;
        });
    });

    // =========================================================
    // 5. BOOKING & MASTER DATA
    // =========================================================
    describe("5. Booking & Master Data (/api/booking)", () => {
        const tanggalBesok = new Date(Date.now() + 86400000).toISOString().split("T")[0];
        let availableJam1 = "10:00";
        let availableJam2 = "11:00";

        it("GET /api/booking/bengkel -> 200 mengembalikan daftar bengkel aktif", async () => {
            const res = await request("GET", "/api/booking/bengkel");
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            expect(Array.isArray(res.data.data)).toBe(true);
            expect(res.data.data.length).toBeGreaterThan(0);
            bengkelId = res.data.data[0].id;
        });

        it("GET /api/booking/layanan -> 200 mengembalikan daftar layanan servis", async () => {
            const res = await request("GET", "/api/booking/layanan");
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            expect(Array.isArray(res.data.data)).toBe(true);
            expect(res.data.data.length).toBeGreaterThan(0);
            layananId = res.data.data[0].id;
        });

        it("GET /api/booking/jadwal/:bengkelId/:tanggal -> 200 mengembalikan slot jadwal", async () => {
            const res = await request("GET", `/api/booking/jadwal/${bengkelId}/${tanggalBesok}`);
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            expect(Array.isArray(res.data.data)).toBe(true);
            const openSlots = res.data.data.filter((s) => Number(s.tersedia) > 0);
            if (openSlots.length >= 2) {
                availableJam1 = String(openSlots[0].jam).slice(0, 5);
                availableJam2 = String(openSlots[1].jam).slice(0, 5);
            }
        });

        it("POST /api/booking -> 400 jika data booking belum lengkap", async () => {
            const res = await request("POST", "/api/booking", {
                body: { userId, kendaraanId },
            });
            expect(res.status).toBe(400);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/booking -> 404 jika kendaraan bukan milik user", async () => {
            const res = await request("POST", "/api/booking", {
                body: {
                    userId,
                    kendaraanId: 99999999,
                    bengkelId,
                    tanggalBooking: tanggalBesok,
                    jamBooking: "09:00",
                    layanan: [{ id: layananId, qty: 1 }],
                    keluhan: "Test invalid vehicle",
                },
            });
            expect(res.status).toBe(404);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/booking -> 201 membuat booking baru", async () => {
            const res = await request("POST", "/api/booking", {
                body: {
                    userId,
                    kendaraanId,
                    bengkelId,
                    tanggalBooking: tanggalBesok,
                    jamBooking: availableJam1,
                    layanan: [{ id: layananId, qty: 1 }],
                    keluhan: "Servis berkala blackbox test",
                },
            });
            expect(res.status).toBe(201);
            expect(res.data.success).toBe(true);
            bookingId = res.data.data?.bookingId || res.data.bookingId || res.data.data?.id;
            expect(bookingId).toBeTruthy();
        });

        it("POST /api/booking -> 201 membuat booking kedua untuk uji cancel & delete", async () => {
            const res = await request("POST", "/api/booking", {
                body: {
                    userId,
                    kendaraanId,
                    bengkelId,
                    tanggalBooking: tanggalBesok,
                    jamBooking: availableJam2,
                    layanan: [{ id: layananId, qty: 1 }],
                    keluhan: "Booking untuk dibatalkan",
                },
            });
            expect(res.status).toBe(201);
            bookingCancelId = res.data.data?.bookingId || res.data.bookingId || res.data.data?.id;
            expect(bookingCancelId).toBeTruthy();
        });

        it("GET /api/booking/user/:userId -> 200 mengembalikan riwayat booking user", async () => {
            const res = await request("GET", `/api/booking/user/${userId}`);
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            expect(res.data.data.some((b) => b.id === bookingId)).toBe(true);
        });

        it("GET /api/booking/:id -> 404 jika booking tidak ditemukan", async () => {
            const res = await request("GET", "/api/booking/99999999");
            expect(res.status).toBe(404);
            expect(res.data.success).toBe(false);
        });

        it("GET /api/booking/:id -> 200 mengembalikan detail booking", async () => {
            const res = await request("GET", `/api/booking/${bookingId}`);
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });

        it("PUT /api/booking/:id -> 200 memperbarui keluhan booking", async () => {
            const res = await request("PUT", `/api/booking/${bookingId}`, {
                body: { keluhan: "Keluhan diperbarui via blackbox test" },
            });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });

        it("PUT /api/booking/:id/cancel -> 200 membatalkan booking kedua", async () => {
            const res = await request("PUT", `/api/booking/${bookingCancelId}/cancel`);
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });

        it("DELETE /api/booking/:id -> 200 menghapus booking yang dibatalkan", async () => {
            const res = await request("DELETE", `/api/booking/${bookingCancelId}`);
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            bookingCancelId = null;
        });
    });

    // =========================================================
    // 6. PAYMENT & ADMIN VERIFICATION
    // =========================================================
    describe("6. Payment (/api/payment)", () => {
        it("GET /api/payment/booking/99999999 -> 404 jika booking tidak ada", async () => {
            const res = await request("GET", "/api/payment/booking/99999999");
            expect(res.status).toBe(404);
            expect(res.data.success).toBe(false);
        });

        it("GET /api/payment/booking/:bookingId?userId=99999999 -> 403 akses ditolak untuk bukan pemilik", async () => {
            const res = await request("GET", `/api/payment/booking/${bookingId}?userId=99999999`);
            expect(res.status).toBe(403);
            expect(res.data.success).toBe(false);
        });

        it("GET /api/payment/booking/:bookingId -> 200 mengambil detail pembayaran booking", async () => {
            const res = await request("GET", `/api/payment/booking/${bookingId}?userId=${userId}`);
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });

        it("POST /api/payment/manual -> 400 jika QRIS tanpa buktiTransfer", async () => {
            const res = await request("POST", "/api/payment/manual", {
                body: {
                    bookingId,
                    userId,
                    metodePembayaran: "qris",
                },
            });
            expect(res.status).toBe(400);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/payment/manual -> 201/200 konfirmasi pembayaran COD berhasil", async () => {
            const res = await request("POST", "/api/payment/manual", {
                body: {
                    bookingId,
                    userId,
                    metodePembayaran: "cod",
                    catatan: "Bayar di bengkel",
                },
            });
            expect([200, 201]).toContain(res.status);
            expect(res.data.success).toBe(true);
            paymentOrderId = res.data.data?.order_id || res.data.data?.orderId || res.data.orderId;
            expect(paymentOrderId).toBeTruthy();
        });

        it("GET /api/payment/:orderId/status -> 200 mengecek status pembayaran", async () => {
            const res = await request("GET", `/api/payment/${paymentOrderId}/status`);
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });

        it("POST /api/payment/:orderId/verify -> 401 tanpa token admin", async () => {
            const res = await request("POST", `/api/payment/${paymentOrderId}/verify`, {
                body: { status: "terverifikasi" },
            });
            expect(res.status).toBe(401);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/payment/:orderId/verify -> 403 jika menggunakan token customer biasa", async () => {
            const res = await request("POST", `/api/payment/${paymentOrderId}/verify`, {
                token: userToken,
                body: { status: "terverifikasi" },
            });
            expect(res.status).toBe(403);
            expect(res.data.success).toBe(false);
        });
    });

    // =========================================================
    // 7. EMAIL CHANGE
    // =========================================================
    describe("7. Email Change (/api/email-change)", () => {
        it("POST /api/email-change/request -> 400 jika payload kosong", async () => {
            const res = await request("POST", "/api/email-change/request", {
                body: {},
            });
            expect(res.status).toBe(400);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/email-change/request -> 400 jika email baru sama dengan email lama", async () => {
            const res = await request("POST", "/api/email-change/request", {
                body: {
                    userId,
                    newEmail: testUser.email,
                    password: testUser.newPassword,
                },
            });
            expect(res.status).toBe(400);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/email-change/request -> 401 jika password salah", async () => {
            const res = await request("POST", "/api/email-change/request", {
                body: {
                    userId,
                    newEmail: `new_${ts}@example.com`,
                    password: "PasswordSalah",
                },
            });
            expect(res.status).toBe(401);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/email-change/verify -> 400 jika field kosong", async () => {
            const res = await request("POST", "/api/email-change/verify", {
                body: { userId },
            });
            expect(res.status).toBe(400);
            expect(res.data.success).toBe(false);
        });
    });

    // =========================================================
    // 8. NOTIFICATIONS
    // =========================================================
    describe("8. Notifications (/api/notifications)", () => {
        it("GET /api/notifications -> 401 tanpa token", async () => {
            const res = await request("GET", "/api/notifications");
            expect(res.status).toBe(401);
            expect(res.data.success).toBe(false);
        });

        it("GET /api/notifications -> 200 mengambil daftar notifikasi user", async () => {
            const res = await request("GET", "/api/notifications", { token: userToken });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });

        it("GET /api/notifications/unread-count -> 200 mengambil jumlah notifikasi belum dibaca", async () => {
            const res = await request("GET", "/api/notifications/unread-count", { token: userToken });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });

        it("PATCH /api/notifications/read-all -> 200 menandai semua notifikasi terbaca", async () => {
            const res = await request("PATCH", "/api/notifications/read-all", { token: userToken });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });

        it("POST /api/notifications/push-token -> 400 jika token push kosong", async () => {
            const res = await request("POST", "/api/notifications/push-token", {
                token: userToken,
                body: {},
            });
            expect(res.status).toBe(400);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/notifications/push-token -> 200 menyimpan Expo push token", async () => {
            const res = await request("POST", "/api/notifications/push-token", {
                token: userToken,
                body: { pushToken: `ExponentPushToken[blackbox_${ts}]` },
            });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });
    });

    // =========================================================
    // 9. ADMIN & SUPER ADMIN RBAC
    // =========================================================
    describe("9. Admin & Super Admin RBAC (/api/admin)", () => {
        it("POST /api/admin/login -> 401 jika kredensial salah", async () => {
            const res = await request("POST", "/api/admin/login", {
                body: { email: testAdminEmail, password: "SalahPassword" },
            });
            expect(res.status).toBe(401);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/admin/login -> 403 jika user biasa mencoba login sebagai admin", async () => {
            const res = await request("POST", "/api/admin/login", {
                body: { email: testUser.email, password: testUser.newPassword },
            });
            expect(res.status).toBe(403);
            expect(res.data.success).toBe(false);
        });

        it("POST /api/admin/login -> 200 login admin berhasil", async () => {
            const res = await request("POST", "/api/admin/login", {
                body: { email: testAdminEmail, password: adminPassword },
            });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            expect(res.data.token).toBeTruthy();
            adminToken = res.data.token;
        });

        it("POST /api/admin/login -> 200 login super_admin berhasil", async () => {
            const res = await request("POST", "/api/admin/login", {
                body: { email: testSuperAdminEmail, password: adminPassword },
            });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            superAdminToken = res.data.token;
        });

        it("GET /api/admin/dashboard -> 403 jika diakses oleh customer biasa", async () => {
            const res = await request("GET", "/api/admin/dashboard", { token: userToken });
            expect(res.status).toBe(403);
            expect(res.data.success).toBe(false);
        });

        it("GET /api/admin/dashboard -> 200 mengembalikan statistik dashboard untuk admin", async () => {
            const res = await request("GET", "/api/admin/dashboard", { token: adminToken });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
            expect(res.data.data).toBeDefined();
        });

        it("GET /api/admin/users, /vehicles, /bookings, /payments, /reports -> 200 untuk admin", async () => {
            const endpoints = [
                "/api/admin/me",
                "/api/admin/users",
                "/api/admin/vehicles",
                "/api/admin/bookings",
                "/api/admin/payments",
                "/api/admin/services",
                "/api/admin/reports",
            ];
            for (const ep of endpoints) {
                const res = await request("GET", ep, { token: adminToken });
                expect(res.status).toBe(200);
                expect(res.data.success).toBe(true);
            }
        });

        it("POST /api/admin/services & DELETE /api/admin/services/:id -> 201 & 200 CRUD layanan oleh admin", async () => {
            const createRes = await request("POST", "/api/admin/services", {
                token: adminToken,
                body: {
                    nama_layanan: `Layanan Blackbox ${ts}`,
                    harga: 75000,
                    estimasi_menit: 30,
                    deskripsi: "Layanan sementara blackbox testing",
                },
            });
            expect(createRes.status).toBe(201);
            expect(createRes.data.success).toBe(true);
            createdServiceId = createRes.data.data?.id || createRes.data.serviceId || createRes.data.id;
            expect(createdServiceId).toBeTruthy();

            const delRes = await request("DELETE", `/api/admin/services/${createdServiceId}`, {
                token: adminToken,
            });
            expect(delRes.status).toBe(200);
            expect(delRes.data.success).toBe(true);
            createdServiceId = null;
        });

        it("POST /api/payment/:orderId/verify -> 200 admin memverifikasi pembayaran COD", async () => {
            const res = await request("POST", `/api/payment/${paymentOrderId}/verify`, {
                token: adminToken,
                body: { status: "terverifikasi" },
            });
            expect(res.status).toBe(200);
            expect(res.data.success).toBe(true);
        });

        it("RBAC Super Admin: admin biasa -> 403 pada /api/admin/settings, /admins, /audit-logs", async () => {
            for (const ep of ["/api/admin/settings", "/api/admin/admins", "/api/admin/audit-logs"]) {
                const res = await request("GET", ep, { token: adminToken });
                expect(res.status).toBe(403);
                expect(res.data.success).toBe(false);
            }
        });

        it("RBAC Super Admin: super_admin -> 200 pada /api/admin/settings, /admins, /audit-logs", async () => {
            for (const ep of ["/api/admin/settings", "/api/admin/admins", "/api/admin/audit-logs"]) {
                const res = await request("GET", ep, { token: superAdminToken });
                expect(res.status).toBe(200);
                expect(res.data.success).toBe(true);
            }
        });
    });
});
