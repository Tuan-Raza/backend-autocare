import { describe, it, expect, vi, beforeEach } from 'vitest';
import bcrypt from 'bcryptjs';
import { db } from '../config/database';
import { sendVerificationEmail } from '../utils/mailer';
import { register } from '../controllers/authController';

// 1. Mocking Dependensi Eksternal
vi.mock('../config/database', () => ({
    db: {
        query: vi.fn(),
    },
}));

vi.mock('bcryptjs', () => ({
    default: {
        hash: vi.fn(),
    },
}));

vi.mock('../utils/mailer', () => ({
    sendVerificationEmail: vi.fn(),
    sendResetPasswordEmail: vi.fn(),
}));

describe('White Box Testing: Fungsi Register', () => {
    let req, res;

    // 2. Setup objek req dan res tiruan sebelum setiap test
    beforeEach(() => {
        req = { body: {} };
        res = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn(),
        };
        vi.clearAllMocks();
    });

    it('Cabang 1: Mengembalikan 400 jika nama, email, atau password kosong', async () => {
        req.body = { nama: '', email: 'raza@mail.com', password: 'password123' };

        await register(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: "Nama, email, dan password wajib diisi",
        });
    });

    it('Cabang 2: Mengembalikan 400 jika format email tidak valid', async () => {
        req.body = { nama: 'Raza', email: 'email-tidak-valid', password: 'password123' };

        await register(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: "Format email tidak valid",
        });
    });

    it('Cabang 3: Mengembalikan 400 jika email sudah terdaftar di database', async () => {
        req.body = { nama: 'Raza', email: 'raza@mail.com', password: 'password123' };

        // Simulasi email sudah ada di tabel users
        db.query.mockResolvedValueOnce([[{ id: 1 }]]);

        await register(req, res);

        expect(db.query).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: "Email sudah terdaftar. Silakan langsung login.",
        });
    });

    it('Cabang 4: Mengembalikan 201 dan kode OTP jika registrasi berhasil', async () => {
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

        bcrypt.hash.mockResolvedValue('hashed_password_123');
        sendVerificationEmail.mockResolvedValue({ sent: true });

        await register(req, res);

        expect(bcrypt.hash).toHaveBeenCalledWith('password123', 10);
        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: true,
                message: "Kode verifikasi telah dikirim ke email Anda",
                otp: expect.any(String),
            })
        );
    });

    it('Cabang 5: Mengembalikan 500 jika terjadi kesalahan server (Try-Catch)', async () => {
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