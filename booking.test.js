import { describe, it, expect, vi, beforeEach } from 'vitest';

const notificationService = require('./utils/notificationService');
notificationService.notifyBookingStatusChanged = vi.fn().mockResolvedValue(true);

const { db } = require('./config/database');
const { createBooking } = require('./controllers/bookingController');

describe('White Box Testing: Fungsi Booking Servis', () => {
    let req;
    let res;
    let connection;

    beforeEach(() => {
        connection = {
            beginTransaction: vi.fn().mockResolvedValue(undefined),
            query: vi.fn(),
            commit: vi.fn().mockResolvedValue(undefined),
            rollback: vi.fn().mockResolvedValue(undefined),
            release: vi.fn(),
        };
        db.getConnection = vi.fn().mockResolvedValue(connection);

        req = { body: {} };
        res = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn().mockReturnThis(),
        };
    });

    it('Cabang 1: Mengembalikan 400 jika data input booking tidak lengkap', async () => {
        req.body = {
            user_id: 'c4a760a8-ff35-11f0-9759-00155d000701',
            kendaraan_id: 1,
            bengkel_id: 1,
            tanggal_booking: '2026-12-05',
            jam_booking: '10:00:00',
            layanan: [],
        };

        await createBooking(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: false,
            })
        );
        expect(db.getConnection).not.toHaveBeenCalled();
    });

    it.each([
        ['user_id', ''],
        ['kendaraan_id', null],
        ['bengkel_id', 0],
        ['tanggal_booking', ''],
        ['jam_booking', ''],
        ['layanan', null],
    ])('Cabang validasi: 400 jika field %s tidak valid', async (field, value) => {
        req.body = {
            user_id: 1,
            kendaraan_id: 1,
            bengkel_id: 1,
            tanggal_booking: '2026-12-05',
            jam_booking: '10:00:00',
            layanan: [{ id: 1 }],
            [field]: value,
        };

        await createBooking(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(db.getConnection).not.toHaveBeenCalled();
    });

    it('Cabang 2a: Mengembalikan 404 jika user tidak ditemukan', async () => {
        req.body = {
            user_id: 1,
            kendaraan_id: 1,
            bengkel_id: 1,
            tanggal_booking: '2026-12-05',
            jam_booking: '10:00:00',
            layanan: [{ id: 1 }],
        };
        connection.query.mockResolvedValueOnce([[]]);

        await createBooking(req, res);

        expect(res.status).toHaveBeenCalledWith(404);
        expect(connection.rollback).toHaveBeenCalledOnce();
    });

    it('Cabang 2: Mengembalikan 404 jika kendaraan tidak ditemukan di database', async () => {
        req.body = {
            user_id: 1,
            kendaraan_id: 999,
            bengkel_id: 1,
            tanggal_booking: '2026-12-05',
            jam_booking: '10:00:00',
            layanan: [{ id: 1 }],
        };

        connection.query
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[]]);

        await createBooking(req, res);

        expect(res.status).toHaveBeenCalledWith(404);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: false,
            })
        );
        expect(connection.rollback).toHaveBeenCalledOnce();
    });

    it('Cabang 2b: Mengembalikan 404 jika bengkel tidak ditemukan atau tidak aktif', async () => {
        req.body = {
            user_id: 1,
            kendaraan_id: 1,
            bengkel_id: 1,
            tanggal_booking: '2026-12-05',
            jam_booking: '10:00:00',
            layanan: [{ id: 1 }],
        };
        connection.query
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[]]);

        await createBooking(req, res);

        expect(res.status).toHaveBeenCalledWith(404);
        expect(connection.rollback).toHaveBeenCalledOnce();
    });

    it('Cabang 3: Mengembalikan 400 jika jadwal servis pada slot tersebut sudah penuh/bentrok', async () => {
        req.body = {
            user_id: 1,
            kendaraan_id: 1,
            bengkel_id: 1,
            jadwal_id: 12,
            tanggal_booking: '2026-12-05',
            jam_booking: '10:00:00',
            layanan: [{ id: 1 }],
        };

        connection.query
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[
                {
                    id: 12,
                    bengkel_id: 1,
                    tanggal: '2026-12-05',
                    jam: '10:00:00',
                    tersedia: 0,
                    status: 'penuh',
                },
            ]]);

        await createBooking(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: false,
            })
        );
        expect(connection.rollback).toHaveBeenCalledOnce();
    });

    it('Cabang 4: Mengembalikan 201 jika pemesanan booking servis berhasil disimpan', async () => {
        req.body = {
            user_id: 1,
            kendaraan_id: 1,
            bengkel_id: 1,
            jadwal_id: 12,
            tanggal_booking: '2026-12-05',
            jam_booking: '10:00:00',
            layanan: [{ id: 3, qty: 2 }],
        };

        connection.query
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[
                {
                    id: 12,
                    bengkel_id: 1,
                    tanggal: '2026-12-05',
                    jam: '10:00:00',
                    tersedia: 2,
                    status: 'tersedia',
                },
            ]])
            .mockResolvedValueOnce([[{ id: 3, nama_layanan: 'Servis', harga: 50000 }]])
            .mockResolvedValueOnce([{ insertId: 15 }])
            .mockResolvedValueOnce([{}])
            .mockResolvedValueOnce([{}]);

        await createBooking(req, res);

        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: true,
            })
        );
        expect(connection.commit).toHaveBeenCalledOnce();
        expect(connection.release).toHaveBeenCalledOnce();
    });

    it('Cabang 4a: Membuat slot jadwal otomatis jika slot belum tersedia', async () => {
        req.body = {
            user_id: 1,
            kendaraan_id: 1,
            bengkel_id: 1,
            tanggal_booking: '2026-12-05T00:00:00.000Z',
            jam_booking: '10:00',
            layanan: [{ id: 3 }],
        };

        connection.query
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[]])
            .mockResolvedValueOnce([{ insertId: 12 }])
            .mockResolvedValueOnce([[{ id: 3, nama_layanan: 'Servis', harga: 50000 }]])
            .mockResolvedValueOnce([{ insertId: 16 }])
            .mockResolvedValueOnce([{}])
            .mockResolvedValueOnce([{}]);

        await createBooking(req, res);

        expect(connection.query).toHaveBeenNthCalledWith(
            5,
            expect.stringContaining('INSERT INTO jadwal'),
            [1, '2026-12-05', '10:00:00']
        );
        expect(res.status).toHaveBeenCalledWith(201);
        expect(connection.commit).toHaveBeenCalledOnce();
    });

    it('Cabang 4b: Mengembalikan 400 jika detail layanan tidak valid', async () => {
        req.body = {
            user_id: 1,
            kendaraan_id: 1,
            bengkel_id: 1,
            jadwal_id: 12,
            tanggal_booking: '2026-12-05',
            jam_booking: '10:00:00',
            layanan: [{ id: 'bukan-id', qty: 1 }],
        };
        connection.query
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[
                {
                    id: 12,
                    tanggal: '2026-12-05',
                    jam: '10:00:00',
                    tersedia: 2,
                },
            ]]);

        await createBooking(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(connection.rollback).toHaveBeenCalledOnce();
    });

    it('Cabang 4c: Mengembalikan 404 jika layanan tidak ditemukan atau tidak aktif', async () => {
        req.body = {
            user_id: 1,
            kendaraan_id: 1,
            bengkel_id: 1,
            jadwal_id: 12,
            tanggal_booking: '2026-12-05',
            jam_booking: '10:00:00',
            layanan: [{ id: 3 }],
        };
        connection.query
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[{ id: 1 }]])
            .mockResolvedValueOnce([[
                {
                    id: 12,
                    tanggal: '2026-12-05',
                    jam: '10:00:00',
                    tersedia: 2,
                },
            ]])
            .mockResolvedValueOnce([[]]);

        await createBooking(req, res);

        expect(res.status).toHaveBeenCalledWith(404);
        expect(connection.rollback).toHaveBeenCalledOnce();
    });

    it('Cabang 5: Mengembalikan 500 jika terjadi kesalahan server atau database (Try-Catch)', async () => {
        req.body = {
            user_id: 1,
            kendaraan_id: 1,
            bengkel_id: 1,
            tanggal_booking: '2026-12-05',
            jam_booking: '10:00:00',
            layanan: [{ id: 1 }],
        };

        connection.query.mockRejectedValueOnce(
            new Error('Database Connection Timeout')
        );

        await createBooking(req, res);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: false,
            })
        );
        expect(connection.rollback).toHaveBeenCalledOnce();
        expect(connection.release).toHaveBeenCalledOnce();
    });

    it('Cabang 5a: Mengembalikan 500 jika gagal mendapatkan koneksi database', async () => {
        db.getConnection.mockRejectedValueOnce(
            new Error('Database Connection Failed')
        );
        req.body = {
            user_id: 1,
            kendaraan_id: 1,
            bengkel_id: 1,
            tanggal_booking: '2026-12-05',
            jam_booking: '10:00:00',
            layanan: [{ id: 1 }],
        };

        await createBooking(req, res);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(connection.rollback).not.toHaveBeenCalled();
        expect(connection.release).not.toHaveBeenCalled();
    });
});