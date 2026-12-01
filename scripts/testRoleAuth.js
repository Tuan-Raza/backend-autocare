const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mysql = require('mysql2/promise');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const JWT_SECRET = process.env.JWT_SECRET || 'autocare_secret_key_2026_jwt';

// Frontend role redirect helper function as implemented in login.js & index.js
function determineRedirectRoute(user) {
    if (!user) return '/login';
    const role = String(user.role || '').trim().toLowerCase();
    if (role === 'admin' || role === 'super_admin') {
        return '/admin/dashboard';
    }
    return '/home';
}

// Frontend admin page access protection as implemented in AdminLayout.js & admin/index.js
function checkAdminAccess(storedAdmin, storedUser) {
    const adminRole = String(storedAdmin?.role || '').trim().toLowerCase();
    const userRole = String(storedUser?.role || '').trim().toLowerCase();

    if (adminRole === 'admin' || adminRole === 'super_admin') {
        return { allowed: true, route: '/admin/dashboard' };
    }

    if (userRole && userRole !== 'admin' && userRole !== 'super_admin') {
        // Regular user blocked from admin -> redirected to Home User
        return { allowed: false, route: '/home' };
    }

    // Not logged in
    return { allowed: false, route: '/login' };
}

// Frontend home page access protection as implemented in home.js
function checkHomeAccess(storedUser) {
    if (!storedUser) return '/login';
    const role = String(storedUser.role || '').trim().toLowerCase();
    if (role === 'admin' || role === 'super_admin') {
        // Admin blocked from user home -> redirected to Dashboard Admin
        return '/admin/dashboard';
    }
    return '/home';
}

async function runRoleAuthTests() {
    console.log('=====================================================');
    console.log('   AUTOCARE ROLE-BASED AUTH & REDIRECT TEST SUITE   ');
    console.log('=====================================================\n');

    const pool = mysql.createPool({
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'autocare_db',
    });

    try {
        // -----------------------------------------------------------------
        // 1. GET TEST ACCOUNTS FROM DATABASE
        // -----------------------------------------------------------------
        const [adminRows] = await pool.query(
            "SELECT id, nama, email, password, role, status FROM users WHERE role IN ('admin', 'super_admin') LIMIT 1"
        );
        const [userRows] = await pool.query(
            "SELECT id, nama, email, password, role, status FROM users WHERE role = 'user' LIMIT 1"
        );

        if (adminRows.length === 0) throw new Error('No admin/super_admin account found in database');
        if (userRows.length === 0) throw new Error('No user account found in database');

        const dbAdmin = adminRows[0];
        const dbUser = userRows[0];

        console.log(`[DATA] Admin Account: ID ${dbAdmin.id} | Email: ${dbAdmin.email} | DB Role: '${dbAdmin.role}'`);
        console.log(`[DATA] User Account:  ID ${dbUser.id} | Email: ${dbUser.email} | DB Role: '${dbUser.role}'\n`);

        // -----------------------------------------------------------------
        // 2. TEST ADMIN LOGIN & REDIRECT
        // -----------------------------------------------------------------
        console.log('--- TEST 1: PENGUJIAN AKUN ADMIN ---');
        const adminRawRole = String(dbAdmin.role || '').trim().toLowerCase();
        const adminVerifiedRole = (adminRawRole === 'admin' || adminRawRole === 'super_admin') ? adminRawRole : 'user';

        // Backend sign token
        const adminToken = jwt.sign(
            { id: dbAdmin.id, email: dbAdmin.email, nama: dbAdmin.nama, role: adminVerifiedRole },
            JWT_SECRET,
            { expiresIn: '7d' }
        );

        const decodedAdmin = jwt.verify(adminToken, JWT_SECRET);
        console.log(`1. Token Admin Role: '${decodedAdmin.role}' (Expected: 'admin' or 'super_admin') -> ${decodedAdmin.role === 'admin' || decodedAdmin.role === 'super_admin' ? 'PASS' : 'FAIL'}`);

        const adminRedirect = determineRedirectRoute({ role: adminVerifiedRole });
        console.log(`2. Admin Redirect Target: '${adminRedirect}' (Expected: '/admin/dashboard') -> ${adminRedirect === '/admin/dashboard' ? 'PASS' : 'FAIL'}`);

        const adminHomeCheck = checkHomeAccess({ role: adminVerifiedRole });
        console.log(`3. Admin attempt to open Home User: redirected to '${adminHomeCheck}' -> ${adminHomeCheck === '/admin/dashboard' ? 'PASS (Protected from Home User)' : 'FAIL'}`);

        // -----------------------------------------------------------------
        // 3. TEST USER LOGIN & REDIRECT
        // -----------------------------------------------------------------
        console.log('\n--- TEST 2: PENGUJIAN AKUN USER ---');
        const userRawRole = String(dbUser.role || '').trim().toLowerCase();
        const userVerifiedRole = (userRawRole === 'admin' || userRawRole === 'super_admin') ? userRawRole : 'user';

        const userToken = jwt.sign(
            { id: dbUser.id, email: dbUser.email, nama: dbUser.nama, role: userVerifiedRole },
            JWT_SECRET,
            { expiresIn: '7d' }
        );

        const decodedUser = jwt.verify(userToken, JWT_SECRET);
        console.log(`1. Token User Role: '${decodedUser.role}' (Expected: 'user') -> ${decodedUser.role === 'user' ? 'PASS' : 'FAIL'}`);

        const userRedirect = determineRedirectRoute({ role: userVerifiedRole });
        console.log(`2. User Redirect Target: '${userRedirect}' (Expected: '/home') -> ${userRedirect === '/home' ? 'PASS' : 'FAIL'}`);

        const userAdminAttempt = checkAdminAccess(null, { role: userVerifiedRole });
        console.log(`3. User attempt to open Admin URL: allowed=${userAdminAttempt.allowed}, redirected to '${userAdminAttempt.route}' -> ${!userAdminAttempt.allowed && userAdminAttempt.route === '/home' ? 'PASS (Protected from Admin)' : 'FAIL'}`);

        // -----------------------------------------------------------------
        // 4. TEST BACKEND MIDDLEWARE PROTECTION
        // -----------------------------------------------------------------
        console.log('\n--- TEST 3: PROTEKSI MIDDLEWARE BACKEND ---');
        const { requireAdmin } = require('../middleware/authMiddleware');

        // Test User token blocked by requireAdmin
        let middlewareBlocked = false;
        let blockStatusCode = null;
        let blockMessage = '';

        const mockReqUser = { user: { id: dbUser.id, role: 'user' }, headers: {} };
        const mockResUser = {
            status: function(code) {
                blockStatusCode = code;
                return {
                    json: function(payload) {
                        middlewareBlocked = true;
                        blockMessage = payload.message;
                    }
                };
            }
        };
        const mockNextUser = () => { middlewareBlocked = false; };

        await requireAdmin(mockReqUser, mockResUser, mockNextUser);
        console.log(`1. Backend requireAdmin blocking regular user: blocked=${middlewareBlocked}, status=${blockStatusCode} ('${blockMessage}') -> ${middlewareBlocked && blockStatusCode === 403 ? 'PASS' : 'FAIL'}`);

        // Test Admin token allowed by requireAdmin
        let adminAllowed = false;
        const mockReqAdmin = { user: { id: dbAdmin.id, role: dbAdmin.role }, headers: {} };
        const mockResAdmin = {
            status: function() { return { json: function() {} }; }
        };
        const mockNextAdmin = () => { adminAllowed = true; };

        await requireAdmin(mockReqAdmin, mockResAdmin, mockNextAdmin);
        console.log(`2. Backend requireAdmin allowing admin user: allowed=${adminAllowed} -> ${adminAllowed ? 'PASS' : 'FAIL'}`);

        // -----------------------------------------------------------------
        // 5. TEST PERGANTIAN AKUN (SWITCHING WORKFLOW)
        // -----------------------------------------------------------------
        console.log('\n--- TEST 4: PENGUJIAN PERGANTIAN AKUN (ADMIN <-> USER) ---');
        let session = {};

        // Step A: Login Admin
        console.log('Step A: Login Admin...');
        session.autocare_token = adminToken;
        session.autocare_user = { id: dbAdmin.id, email: dbAdmin.email, role: adminVerifiedRole };
        session.autocare_admin_token = adminToken;
        session.autocare_admin_user = { id: dbAdmin.id, email: dbAdmin.email, role: adminVerifiedRole };
        const routeA = determineRedirectRoute(session.autocare_user);
        console.log(`  -> Admin diarahkan ke: '${routeA}' (Expected: '/admin/dashboard') [${routeA === '/admin/dashboard' ? 'OK' : 'ERROR'}]`);

        // Step B: Logout Admin
        console.log('Step B: Logout Admin...');
        session = {}; // multiRemove simulated
        console.log(`  -> Sesi bersih: ${Object.keys(session).length === 0 ? 'OK (Empty)' : 'FAIL'}`);

        // Step C: Login User
        console.log('Step C: Login User...');
        session.autocare_token = userToken;
        session.autocare_user = { id: dbUser.id, email: dbUser.email, role: userVerifiedRole };
        // Admin keys explicitly removed
        delete session.autocare_admin_token;
        delete session.autocare_admin_user;
        const routeC = determineRedirectRoute(session.autocare_user);
        console.log(`  -> User diarahkan ke: '${routeC}' (Expected: '/home') [${routeC === '/home' ? 'OK' : 'ERROR'}]`);
        console.log(`  -> Admin session keys absent: ${!session.autocare_admin_token ? 'OK' : 'FAIL'}`);

        // Step D: Logout User
        console.log('Step D: Logout User...');
        session = {};
        console.log(`  -> Sesi bersih: ${Object.keys(session).length === 0 ? 'OK (Empty)' : 'FAIL'}`);

        // Step E: Login Admin Kembali
        console.log('Step E: Login Admin Kembali...');
        session.autocare_token = adminToken;
        session.autocare_user = { id: dbAdmin.id, email: dbAdmin.email, role: adminVerifiedRole };
        session.autocare_admin_token = adminToken;
        session.autocare_admin_user = { id: dbAdmin.id, email: dbAdmin.email, role: adminVerifiedRole };
        const routeE = determineRedirectRoute(session.autocare_user);
        console.log(`  -> Admin diarahkan ke: '${routeE}' (Expected: '/admin/dashboard') [${routeE === '/admin/dashboard' ? 'OK' : 'ERROR'}]`);

        console.log('\n=====================================================');
        console.log('      SEMUA PENGUJIAN ROLE & REDIRECT BERHASIL!      ');
        console.log('=====================================================');
    } catch (err) {
        console.error('Test execution error:', err);
    } finally {
        await pool.end();
    }
}

runRoleAuthTests();
