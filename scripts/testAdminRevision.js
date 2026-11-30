const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const http = require("http");
const jwt = require("jsonwebtoken");
const { db } = require("../config/database");
const { JWT_SECRET } = require("../middleware/authMiddleware");

// Helper for local HTTP requests
function request(method, path, body = null, headers = {}) {
    return new Promise((resolve, reject) => {
        const payload = body ? JSON.stringify(body) : null;
        const options = {
            hostname: "localhost",
            port: process.env.PORT || 5000,
            path,
            method,
            headers: {
                "Content-Type": "application/json",
                ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
                ...headers,
            },
        };

        const req = http.request(options, (res) => {
            let data = "";
            res.on("data", (chunk) => (data += chunk));
            res.on("end", () => {
                let parsed = null;
                try {
                    parsed = JSON.parse(data);
                } catch {
                    parsed = data;
                }
                resolve({ statusCode: res.statusCode, body: parsed });
            });
        });

        req.on("error", reject);
        if (payload) req.write(payload);
        req.end();
    });
}

async function runAdminTestSuite() {
    console.log("==========================================================");
    console.log("       AUTOCARE ADMIN PANEL REVISION TEST SUITE           ");
    console.log("==========================================================");

    try {
        // [1] Setup Admin and User token
        console.log("\n[1] Mempersiapkan admin token & authorization...");
        let [admins] = await db.query("SELECT id, nama, email, role FROM users WHERE role = 'admin' LIMIT 1");
        if (admins.length === 0) {
            throw new Error("Akun admin tidak ditemukan di database");
        }
        const adminUser = admins[0];
        const adminToken = jwt.sign(
            { id: adminUser.id, email: adminUser.email, nama: adminUser.nama, role: "admin" },
            JWT_SECRET,
            { expiresIn: "1h" }
        );
        const adminAuthHeaders = { Authorization: `Bearer ${adminToken}` };

        // Test GET /api/admin/me
        const meRes = await request("GET", "/api/admin/me", null, adminAuthHeaders);
        if (meRes.statusCode !== 200 || !meRes.body.success) {
            throw new Error("Gagal verifikasi admin token di /api/admin/me");
        }
        console.log(`✓ Admin terverifikasi: ${adminUser.nama} (${adminUser.email})`);

        // [2] Test Protected Route without token / non-admin
        console.log("\n[2] Pengujian proteksi middleware keamanan...");
        const unauthRes = await request("GET", "/api/admin/dashboard");
        if (unauthRes.statusCode !== 401) {
            throw new Error("Endpoint admin harus mengembalikan 401 Unauthorized tanpa token");
        }
        const userToken = jwt.sign(
            { id: 999, email: "user@test.com", nama: "Regular User", role: "user" },
            JWT_SECRET,
            { expiresIn: "1h" }
        );
        const forbiddenRes = await request("GET", "/api/admin/dashboard", null, {
            Authorization: `Bearer ${userToken}`,
        });
        if (forbiddenRes.statusCode !== 403) {
            throw new Error("Endpoint admin harus mengembalikan 403 Forbidden untuk role user biasa");
        }
        console.log("✓ Proteksi autentikasi & otorisasi role admin 100% aman (401 & 403)!");

        // [3] Test CRUD Layanan (Services)
        console.log("\n[3] Pengujian CRUD Modul Layanan Servis...");
        const timestamp = Date.now();
        const createSvcRes = await request(
            "POST",
            "/api/admin/services",
            {
                nama_layanan: `Paket Servis Test ${timestamp}`,
                deskripsi: "Servis uji coba otomatis",
                harga: 125000,
                estimasi_menit: 45,
                status: "aktif",
            },
            adminAuthHeaders
        );
        if (createSvcRes.statusCode !== 201 || !createSvcRes.body.success) {
            throw new Error("Gagal Create Layanan: " + JSON.stringify(createSvcRes.body));
        }
        const createdSvcId = createSvcRes.body.data.id;
        console.log(`✓ Create Layanan berhasil: ID #${createdSvcId}`);

        const updateSvcRes = await request(
            "PUT",
            `/api/admin/services/${createdSvcId}`,
            {
                nama_layanan: `Paket Servis Test Updated ${timestamp}`,
                harga: 150000,
                status: "aktif",
            },
            adminAuthHeaders
        );
        if (updateSvcRes.statusCode !== 200 || !updateSvcRes.body.success) {
            throw new Error("Gagal Update Layanan: " + JSON.stringify(updateSvcRes.body));
        }
        console.log("✓ Update Layanan berhasil");

        const deleteSvcRes = await request(
            "DELETE",
            `/api/admin/services/${createdSvcId}`,
            null,
            adminAuthHeaders
        );
        if (deleteSvcRes.statusCode !== 200 || !deleteSvcRes.body.success) {
            throw new Error("Gagal Delete Layanan: " + JSON.stringify(deleteSvcRes.body));
        }
        console.log("✓ Delete Layanan berhasil");

        // [4] Test CRUD Pengguna (Users)
        console.log("\n[4] Pengujian CRUD Modul Data Pelanggan...");
        const testEmail = `cust.test.${timestamp}@autocare.com`;
        const createUserRes = await request(
            "POST",
            "/api/admin/users",
            {
                nama: `Pelanggan Test ${timestamp}`,
                email: testEmail,
                password: "password123",
                no_hp: "081299988877",
                role: "user",
                status: "aktif",
            },
            adminAuthHeaders
        );
        if (createUserRes.statusCode !== 201 || !createUserRes.body.success) {
            throw new Error("Gagal Create User: " + JSON.stringify(createUserRes.body));
        }
        const createdUserId = createUserRes.body.data.id;
        console.log(`✓ Create Pengguna berhasil: ID #${createdUserId} (${testEmail})`);

        const updateUserRes = await request(
            "PUT",
            `/api/admin/users/${createdUserId}`,
            {
                nama: `Pelanggan Test ${timestamp} Edited`,
                no_hp: "081299988899",
                status: "aktif",
            },
            adminAuthHeaders
        );
        if (updateUserRes.statusCode !== 200 || !updateUserRes.body.success) {
            throw new Error("Gagal Update User: " + JSON.stringify(updateUserRes.body));
        }
        console.log("✓ Update Pengguna berhasil");

        const deleteUserRes = await request(
            "DELETE",
            `/api/admin/users/${createdUserId}`,
            null,
            adminAuthHeaders
        );
        if (deleteUserRes.statusCode !== 200 || !deleteUserRes.body.success) {
            throw new Error("Gagal Delete User: " + JSON.stringify(deleteUserRes.body));
        }
        console.log("✓ Deaktivasi/Delete Pengguna berhasil");

        // [5] Test CRUD Kendaraan (Vehicles)
        console.log("\n[5] Pengujian CRUD Modul Data Kendaraan...");
        const testPlate = `B ${Math.floor(1000 + Math.random() * 9000)} TST`;
        const [insVeh] = await db.query(
            "INSERT INTO kendaraan (user_id, merek, model, tahun, nomor_polisi, kilometer, created_at, updated_at) VALUES (?, 'Honda', 'Civic', 2021, ?, 15000, NOW(), NOW())",
            [adminUser.id, testPlate]
        );
        const createdVehId = insVeh.insertId;
        console.log(`✓ Kendaraan test dibuat di DB: ID #${createdVehId} (${testPlate})`);

        const updateVehRes = await request(
            "PUT",
            `/api/admin/vehicles/${createdVehId}`,
            {
                merek: "Honda",
                model: "Civic Turbo",
                tahun: 2022,
                nomor_polisi: testPlate,
                kilometer: 20000,
            },
            adminAuthHeaders
        );
        if (updateVehRes.statusCode !== 200 || !updateVehRes.body.success) {
            throw new Error("Gagal Update Kendaraan: " + JSON.stringify(updateVehRes.body));
        }
        console.log("✓ Update Kendaraan berhasil");

        const deleteVehRes = await request(
            "DELETE",
            `/api/admin/vehicles/${createdVehId}`,
            null,
            adminAuthHeaders
        );
        if (deleteVehRes.statusCode !== 200 || !deleteVehRes.body.success) {
            throw new Error("Gagal Delete Kendaraan: " + JSON.stringify(deleteVehRes.body));
        }
        console.log("✓ Delete Kendaraan berhasil");

        // [6] Test CRUD Booking (Bookings)
        console.log("\n[6] Pengujian CRUD Modul Booking Servis...");
        const [bengkels] = await db.query("SELECT id FROM bengkel LIMIT 1");
        const bengkelId = bengkels[0]?.id || 1;
        const testBookingCode = `AC-TST-${timestamp.toString().slice(-6)}`;
        const [insBooking] = await db.query(
            `INSERT INTO booking (kode_booking, user_id, kendaraan_id, bengkel_id, tanggal_booking, jam_booking, keluhan, total_harga, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, '2028-01-01', '10:00:00', 'Servis Test AutoCare', 150000, 'menunggu', NOW(), NOW())`,
            [testBookingCode, adminUser.id, 1, bengkelId]
        );
        const createdBookingId = insBooking.insertId;
        console.log(`✓ Booking test dibuat: ID #${createdBookingId} (#${testBookingCode})`);

        const updateStatusRes = await request(
            "PUT",
            `/api/admin/bookings/${createdBookingId}/status`,
            { status: "dikonfirmasi", catatan_admin: "Booking diverifikasi oleh Admin" },
            adminAuthHeaders
        );
        if (updateStatusRes.statusCode !== 200 || !updateStatusRes.body.success) {
            throw new Error("Gagal Update Status Booking: " + JSON.stringify(updateStatusRes.body));
        }
        console.log("✓ Update Status Booking menjadi 'dikonfirmasi' berhasil");

        const deleteBookingRes = await request(
            "DELETE",
            `/api/admin/bookings/${createdBookingId}`,
            null,
            adminAuthHeaders
        );
        if (deleteBookingRes.statusCode !== 200 || !deleteBookingRes.body.success) {
            throw new Error("Gagal Delete Booking: " + JSON.stringify(deleteBookingRes.body));
        }
        console.log("✓ Delete Booking berhasil");

        // [7] Clean up test user
        await db.query("DELETE FROM users WHERE id = ?", [createdUserId]);

        console.log("\n==========================================================");
        console.log("🎉 SELURUH PENGUJIAN ADMIN CRUD & KEAMANAN SUKSES 100%!");
        console.log("==========================================================");
        process.exit(0);
    } catch (err) {
        console.error("\n❌ TEST SUITE GAGAL:", err);
        process.exit(1);
    }
}

runAdminTestSuite();
