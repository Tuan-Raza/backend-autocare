import { describe, it, expect, vi, beforeEach } from 'vitest';

const { db } = require('./config/database');
const bcrypt = require('bcryptjs');
const mailer = require('./utils/mailer');
const { register } = require('./controllers/authController');

describe('White Box Testing: Fungsi Register', () => {
    let req, res;

    // Setup objek req, res, dan mock dependensi sebelum setiap test
    beforeEach(() => {
        vi.clearAllMocks();

        db.query = vi.fn();
        bcrypt.hash = vi.fn();
        mailer.sendVerificationEmail = vi.fn();

        req = { body: {} };
        res = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn().mockReturnThis(),
        };
    });

    it('Cabang 1: Mengembalikan 400 jika nama, email, atau password kosong', async () => {
        req.body = { nama: '', email: 'raza@mail.com', password: 'password123' };

        await register(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: "Nama, email, dan password wajib diisi",
        });
        expect(db.query).not.toHaveBeenCalled();
    });

    it('Cabang 2: Mengembalikan 400 jika format email tidak valid', async () => {
        req.body = { nama: 'Raza', email: 'email-tidak-valid', password: 'password123' };

        await register(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: "Format email tidak valid",
        });
        expect(db.query).not.toHaveBeenCalled();
    });

    it('Cabang 3: Mengembalikan 400 jika email sudah terdaftar di database', async () => {
        req.body = { nama: 'Raza', email: 'raza@mail.com', password: 'password123' };

        // Simulasi email sudah ada di tabel users
        db.query.mockResolvedValueOnce([[{ id: 1 }]]);

        await register(req, res);

        expect(db.query).toHaveBeenCalledWith(
            "SELECT id FROM users WHERE LOWER(email) = ?",
            ["raza@mail.com"]
        );
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: "Email sudah terdaftar. Silakan langsung login.",
        });
    });

    it('Cabang 4: Mengembalikan 201 jika registrasi dan pengiriman email verifikasi berhasil', async () => {
        req.body = {
            nama: 'Raza',
            email: 'raza@mail.com',
            noHp: '08123456789',
            password: 'password123',
        };

        db.query
            .mockResolvedValueOnce([[]])   // Cek email belum terdaftar
            .mockResolvedValueOnce([{}])   // Hapus OTP lama
            .mockResolvedValueOnce([{}]);  // Insert data ke email_verifications

        bcrypt.hash
            .mockResolvedValueOnce('hashed_password_123') // Hash password
            .mockResolvedValueOnce('hashed_otp_123');     // Hash OTP

        mailer.sendVerificationEmail.mockResolvedValueOnce({ sent: true });

        await register(req, res);

        expect(bcrypt.hash).toHaveBeenNthCalledWith(1, 'password123', 10);
        expect(bcrypt.hash).toHaveBeenNthCalledWith(2, expect.stringMatching(/^\d{6}$/), 10);
        expect(mailer.sendVerificationEmail).toHaveBeenCalledWith(
            'raza@mail.com',
            expect.stringMatching(/^\d{6}$/),
            'Raza'
        );
        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            message: "Kode verifikasi telah dikirim ke email Anda. Silakan periksa kotak masuk atau spam email Anda.",
        });
    });

    it('Cabang 5: Mengembalikan 500 dan menghapus OTP jika pengiriman email gagal', async () => {
        req.body = {
            nama: 'Raza',
            email: 'raza@mail.com',
            noHp: '08123456789',
            password: 'password123',
        };

        db.query
            .mockResolvedValueOnce([[]])   // Cek email belum terdaftar
            .mockResolvedValueOnce([{}])   // Hapus OTP lama
            .mockResolvedValueOnce([{}])   // Insert data ke email_verifications
            .mockResolvedValueOnce([{}]);  // Hapus data verifikasi karena email gagal terkirim

        bcrypt.hash
            .mockResolvedValueOnce('hashed_password_123')
            .mockResolvedValueOnce('hashed_otp_123');

        mailer.sendVerificationEmail.mockResolvedValueOnce({ sent: false });

        await register(req, res);

        expect(db.query).toHaveBeenCalledTimes(4);
        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: "Gagal mengirim email verifikasi. Pastikan alamat email aktif atau coba beberapa saat lagi.",
        });
    });

    it('Cabang 6: Mengembalikan 500 jika terjadi kesalahan server (Try-Catch)', async () => {
        req.body = { nama: 'Raza', email: 'raza@mail.com', password: 'password123' };

        // Simulasi error koneksi database
        db.query.mockRejectedValueOnce(new Error('Database Connection Failed'));

        await register(req, res);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: "Gagal melakukan registrasi",
            error: "Database Connection Failed",
        });
    });
});
