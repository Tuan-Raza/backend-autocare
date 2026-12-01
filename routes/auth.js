const express = require("express");
const router = express.Router();
const {
    register,
    verifyEmail,
    resendVerification,
    login,
    getMe,
    forgotPassword,
    verifyResetOTP,
    resetPassword,
} = require("../controllers/authController");
const { verifyToken } = require("../middleware/authMiddleware");

router.post("/register", register);
router.post("/verify-email", verifyEmail);
router.post("/resend-verification", resendVerification);
router.post("/login", login);
router.get("/me", verifyToken, getMe);
router.post("/forgot-password", forgotPassword);
router.post("/verify-reset-otp", verifyResetOTP);
router.post("/reset-password", resetPassword);

module.exports = router;
