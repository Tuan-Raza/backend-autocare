import { describe, it, expect, vi, beforeEach } from "vitest";

const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { db } = require("../config/database");
const notificationService = require("../utils/notificationService");
const { requireSuperAdmin, JWT_SECRET } = require("../middleware/authMiddleware");
const notificationController = require("../controllers/notificationController");
const paymentController = require("../controllers/paymentController");
const kendaraanController = require("../controllers/kendaraanController");
const userController = require("../controllers/userController");
const emailChangeController = require("../controllers/emailChangeController");

describe("White Box Testing: Middleware & Controller Lainnya", () => {
    let req;
    let res;
    let next;

    beforeEach(() => {
        vi.clearAllMocks();
        db.query = vi.fn();
        bcrypt.compare = vi.fn();
        notificationService.registerSSEClient = vi.fn();

        req = {
            body: {},
            query: {},
            params: {},
            headers: {},
            user: undefined,
        };

        let closeHandlers = [];
        res = {
            statusCode: 200,
            jsonBody: null,
            status: vi.fn(function (code) {
                this.statusCode = code;
                return this;
            }),
            json: vi.fn(function (data) {
                this.jsonBody = data;
                return this;
            }),
            writeHead: vi.fn(),
            write: vi.fn(),
            on: vi.fn((ev, cb) => {
                if (ev === "close") closeHandlers.push(cb);
            }),
            triggerClose: () => closeHandlers.forEach((cb) => cb()),
            end: vi.fn(),
        };

        next = vi.fn();
    });

    describe("1. Auth Middleware: requireSuperAdmin", () => {
        it("menolak 401 jika req.user tidak ada", async () => {
            await requireSuperAdmin(req, res, next);
            expect(res.statusCode).toBe(401);
            expect(next).not.toHaveBeenCalled();
        });

        it("menolak 403 jika role bukan super_admin", async () => {
            req.user = { id: 2 };
            db.query.mockResolvedValueOnce([[{ id: 2, role: "admin", status: "aktif", is_active: 1 }]]);
            await requireSuperAdmin(req, res, next);
            expect(res.statusCode).toBe(403);
            expect(next).not.toHaveBeenCalled();
        });

        it("menolak 403 jika akun super_admin nonaktif", async () => {
            req.user = { id: 1 };
            db.query.mockResolvedValueOnce([[{ id: 1, role: "super_admin", status: "nonaktif", is_active: 0 }]]);
            await requireSuperAdmin(req, res, next);
            expect(res.statusCode).toBe(403);
            expect(next).not.toHaveBeenCalled();
        });

        it("meloloskan next() jika akun super_admin aktif", async () => {
            req.user = { id: 1 };
            db.query.mockResolvedValueOnce([[
                { id: 1, nama: "Owner", email: "owner@autocare.id", role: "super_admin", status: "aktif", is_active: 1, cabang_bengkel: "Pusat" },
            ]]);
            await requireSuperAdmin(req, res, next);
            expect(next).toHaveBeenCalled();
            expect(req.user.role).toBe("super_admin");
        });
    });

    describe("2. Notification Controller", () => {
        it("streamNotifications menerima token dari query ?token= menggunakan JWT_SECRET", async () => {
            req.query.token = jwt.sign({ id: 7, role: "user" }, JWT_SECRET);
            await notificationController.streamNotifications(req, res);
            expect(res.writeHead).toHaveBeenCalledWith(200, expect.objectContaining({ "Content-Type": "text/event-stream" }));
            expect(res.write).toHaveBeenCalled();
            res.triggerClose();
        });

        it("streamNotifications menerima token dari header Authorization Bearer", async () => {
            const token = jwt.sign({ id: 9, role: "user" }, JWT_SECRET);
            req.headers.authorization = `Bearer ${token}`;
            await notificationController.streamNotifications(req, res);
            expect(res.writeHead).toHaveBeenCalledWith(200, expect.objectContaining({ "Content-Type": "text/event-stream" }));
            expect(res.write).toHaveBeenCalled();
            res.triggerClose();
        });

        it("streamNotifications menolak 401 jika token tidak valid atau kosong", async () => {
            req.query.token = "invalid.token.value";
            await notificationController.streamNotifications(req, res);
            expect(res.statusCode).toBe(401);
            expect(res.writeHead).not.toHaveBeenCalled();
        });

        it("getNotifications mengembalikan daftar notifikasi & unreadCount", async () => {
            req.user = { id: 5 };
            db.query
                .mockResolvedValueOnce([[{ id: 1, title: "Booking", is_read: 0 }]])
                .mockResolvedValueOnce([[{ unread_count: 1 }]]);
            await notificationController.getNotifications(req, res);
            expect(res.jsonBody.success).toBe(true);
            expect(res.jsonBody.unreadCount).toBe(1);
        });

        it("markAllAsRead menandai semua notifikasi terbaca", async () => {
            req.user = { id: 5 };
            db.query.mockResolvedValueOnce([{ affectedRows: 3 }]);
            await notificationController.markAllAsRead(req, res);
            expect(res.jsonBody.success).toBe(true);
            expect(res.jsonBody.unreadCount).toBe(0);
        });
    });

    describe("3. Payment Controller", () => {
        it("getPaymentByBookingId mengembalikan 404 jika booking tidak ditemukan", async () => {
            req.params.bookingId = "999";
            db.query.mockResolvedValueOnce([[]]);
            await paymentController.getPaymentByBookingId(req, res);
            expect(res.statusCode).toBe(404);
        });

        it("getPaymentByBookingId menolak 403 jika userId bukan pemilik dan bukan admin/super_admin", async () => {
            req.params.bookingId = "10";
            req.query.userId = "99";
            req.user = { id: 99, role: "user" };
            db.query.mockResolvedValueOnce([[{ id: 10, user_id: 1 }]]);
            await paymentController.getPaymentByBookingId(req, res);
            expect(res.statusCode).toBe(403);
        });

        it("getPaymentByBookingId mengizinkan super_admin mengakses detail pembayaran", async () => {
            req.params.bookingId = "10";
            req.query.userId = "99";
            req.user = { id: 99, role: "super_admin" };
            db.query
                .mockResolvedValueOnce([[{ id: 10, user_id: 1 }]])
                .mockResolvedValueOnce([[{ id: 1, nama_layanan: "Tune Up" }]])
                .mockResolvedValueOnce([[{ id: 5, order_id: "AC-PAY-10-1", status_verifikasi: "terverifikasi" }]]);
            await paymentController.getPaymentByBookingId(req, res);
            expect(res.statusCode).toBe(200);
            expect(res.jsonBody.success).toBe(true);
        });

        it("submitManualPayment menolak 400 jika field wajib kosong", async () => {
            req.body = { bookingId: 1 };
            await paymentController.submitManualPayment(req, res);
            expect(res.statusCode).toBe(400);
        });

        it("verifyManualPayment menolak 400 jika status tidak valid", async () => {
            req.params.orderId = "AC-PAY-10-1";
            req.body = { status: "ngasal" };
            await paymentController.verifyManualPayment(req, res);
            expect(res.statusCode).toBe(400);
        });

        it("verifyManualPayment menyetujui pembayaran dan mengonfirmasi booking", async () => {
            req.params.orderId = "AC-PAY-10-1";
            req.body = { status: "terverifikasi", alasan: "Sesuai" };
            req.user = { id: 1 };
            db.query
                .mockResolvedValueOnce([[{ id: 5, booking_id: 10, catatan: null }]])
                .mockResolvedValueOnce([{ affectedRows: 1 }])
                .mockResolvedValueOnce([{ affectedRows: 1 }]);
            await paymentController.verifyManualPayment(req, res);
            expect(res.jsonBody.success).toBe(true);
            expect(res.jsonBody.data.statusVerifikasi).toBe("terverifikasi");
        });
    });

    describe("4. Kendaraan, User & EmailChange Controllers", () => {
        it("tambahKendaraan menolak 400 jika field wajib tidak lengkap", async () => {
            req.body = { userId: 1, merek: "Honda" };
            await kendaraanController.tambahKendaraan(req, res);
            expect(res.statusCode).toBe(400);
        });

        it("tambahKendaraan mengembalikan 201 saat berhasil", async () => {
            req.body = { userId: 1, merek: "Honda", model: "Brio", tahun: 2022, nomorPolisi: "B 1234 CD", kilometer: 5000 };
            db.query.mockResolvedValueOnce([{ insertId: 42 }]);
            await kendaraanController.tambahKendaraan(req, res);
            expect(res.statusCode).toBe(201);
            expect(res.jsonBody.kendaraanId).toBe(42);
        });

        it("getUserProfile mengembalikan 404 jika user tidak ditemukan", async () => {
            req.params.id = "404";
            db.query.mockResolvedValueOnce([[]]);
            await userController.getUserProfile(req, res);
            expect(res.statusCode).toBe(404);
        });

        it("changePassword menolak 400 jika password baru kurang dari 8 karakter", async () => {
            req.params.id = "1";
            req.body = { passwordLama: "12345678", passwordBaru: "123" };
            await userController.changePassword(req, res);
            expect(res.statusCode).toBe(400);
        });

        it("requestEmailChange menolak 400 jika format email tidak valid", async () => {
            req.body = { userId: 1, newEmail: "bukan-email", password: "secret" };
            await emailChangeController.requestEmailChange(req, res);
            expect(res.statusCode).toBe(400);
        });
    });
});
