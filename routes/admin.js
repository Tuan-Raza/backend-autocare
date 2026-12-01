const express = require("express");
const router = express.Router();
const { verifyToken, requireAdmin, requireSuperAdmin } = require("../middleware/authMiddleware");
const adminController = require("../controllers/adminController");

// ==========================================
// PUBLIC ADMIN ROUTE
// ==========================================
router.post("/login", adminController.login);

// ==========================================
// PROTECTED OPERATIONAL ROUTES (Admin & Super Admin)
// ==========================================
router.use(verifyToken, requireAdmin);

// Profile (Admin & Super Admin - Own Account)
router.get("/me", adminController.getMe);
router.put("/profile", adminController.updateOwnProfile);

// Workshop Identity (Read-only for Invoices & Reports - Admin & Super Admin)
router.get("/workshop-profile", adminController.getSettings);

// Dashboard
router.get("/dashboard", adminController.getDashboard);

// Users (Pelanggan)
router.get("/users", adminController.getUsers);
router.post("/users", adminController.createUser);
router.get("/users/:id", adminController.getUserDetail);
router.put("/users/:id", adminController.updateUser);
router.delete("/users/:id", adminController.deleteUser);

// Vehicles
router.get("/vehicles", adminController.getVehicles);
router.put("/vehicles/:id", adminController.updateVehicle);
router.delete("/vehicles/:id", adminController.deleteVehicle);

// Bookings
router.get("/bookings", adminController.getBookings);
router.put("/bookings/:id/status", adminController.updateBookingStatus);
router.delete("/bookings/:id", adminController.deleteBooking);

// Service History & Invoice
router.get("/service-history", adminController.getServiceHistory);
router.get("/invoice/:bookingId", adminController.getInvoiceDetail);

// Payments
router.get("/payments", adminController.getPayments);
router.put("/payments/:id/verify", adminController.verifyPayment);

// Services (Layanan) CRUD
router.get("/services", adminController.getServices);
router.post("/services", adminController.createService);
router.put("/services/:id", adminController.updateService);
router.delete("/services/:id", adminController.deleteService);

// Reports
router.get("/reports", adminController.getReports);

// ==========================================
// PROTECTED SUPER ADMIN ROUTES (Khusus Super Admin)
// ==========================================

// Settings
router.get("/settings", requireSuperAdmin, adminController.getSettings);
router.put("/settings", requireSuperAdmin, adminController.updateSettings);

// Admin Account Management (Multi-Admin)
router.get("/admins", requireSuperAdmin, adminController.getAdmins);
router.post("/admins", requireSuperAdmin, adminController.createAdmin);
router.put("/admins/:id", requireSuperAdmin, adminController.updateAdmin);
router.patch("/admins/:id/status", requireSuperAdmin, adminController.toggleAdminStatus);
router.delete("/admins/:id", requireSuperAdmin, adminController.deleteAdmin);

// Audit Trail Logs
router.get("/audit-logs", requireSuperAdmin, adminController.getAuditLogs);

module.exports = router;
