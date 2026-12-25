<?php
declare(strict_types=1);

namespace Finio\Controllers;

use Finio\Config;
use Finio\Database;
use Finio\RateLimiter;
use function Finio\json_ok;
use function Finio\json_error;
use function Finio\request_body;
use function Finio\jwt_create;
use function Finio\generate_token;
use function Finio\send_mail;

class AuthController
{
    /**
     * Wrong guesses allowed per emailed code. The per-IP limits in index.php do not stop someone
     * guessing from many addresses; this counts against the account itself.
     */
    private const MAX_OTP_ATTEMPTS = 5;

    /** Codes that can be emailed to one address per hour — each new code resets the guesses. */
    private const MAX_CODES_PER_HOUR = 5;

    // ── POST /auth/register ───────────────────────────────────────────────────
    public function register(array $params): void
    {
        $body  = request_body();
        $name  = trim($body['name']  ?? '');
        $email = strtolower(trim($body['email'] ?? ''));
        $pass  = $body['password'] ?? '';

        if (empty($name)) {
            json_error('Name is required.');
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            json_error('A valid email address is required.');
        }
        if (strlen($pass) < 8) {
            json_error('Password must be at least 8 characters.');
        }

        $pdo = Database::connect();

        $stmt = $pdo->prepare('SELECT id, is_verified FROM users WHERE email = ?');
        $stmt->execute([$email]);
        $existing = $stmt->fetch();

        if ($existing && $existing['is_verified']) {
            json_error('An account with this email already exists.', 409);
        }

        $otp     = $this->generateOtp();
        $otpHash = hash('sha256', $otp);
        $expires = date('Y-m-d H:i:s', time() + 900); // 15 minutes

        if ($existing && !$existing['is_verified']) {
            // Re-register: update OTP for existing unverified account
            $hash = password_hash($pass, PASSWORD_BCRYPT, ['cost' => 12]);
            $pdo->prepare(
                'UPDATE users SET name = ?, password_hash = ?, otp_hash = ?, otp_expires = ?, otp_attempts = 0 WHERE id = ?'
            )->execute([$name, $hash, $otpHash, $expires, $existing['id']]);
        } else {
            $hash = password_hash($pass, PASSWORD_BCRYPT, ['cost' => 12]);
            $pdo->prepare(
                'INSERT INTO users (name, email, password_hash, is_verified, otp_hash, otp_expires)
                 VALUES (?, ?, ?, 0, ?, ?)'
            )->execute([$name, $email, $hash, $otpHash, $expires]);
        }

        $this->sendOtpEmail($email, $name, $otp, 'verify');

        json_ok([
            'message' => 'Account created. Enter the 6-digit OTP sent to your email.',
            'email'   => $email,
        ], 201);
    }

    // ── POST /auth/verify-otp ─────────────────────────────────────────────────
    public function verifyOtp(array $params): void
    {
        $body  = request_body();
        $email = strtolower(trim($body['email'] ?? ''));
        $otp   = trim($body['otp'] ?? '');
        // The password this person signed up with. Older clients do not send it.
        $pass  = $body['password'] ?? null;

        if (empty($email) || empty($otp)) {
            json_error('Email and OTP are required.');
        }

        $pdo  = Database::connect();
        $stmt = $pdo->prepare(
            'SELECT id, name, email, password_hash, otp_hash, otp_expires, is_verified, token_version
             FROM users WHERE email = ?'
        );
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        if ($user && $user['is_verified']) {
            json_error('This account is already verified. Please log in.');
        }

        // A missing account and a wrong/expired OTP must be indistinguishable to the caller,
        // or the response leaks exactly what forgotPassword() deliberately hides.
        $otpHash    = $user['otp_hash'] ?? '';
        $otpExpires = $user['otp_expires'] ?? '1970-01-01 00:00:00';

        if (
            empty($otpHash)
            || strtotime($otpExpires) < time()
            || !$this->claimAttempt($pdo, (int)$user['id'], 'otp_attempts')
            || !hash_equals($otpHash, hash('sha256', $otp))
        ) {
            json_error('Invalid or expired OTP.', 401);
        }

        // Anyone can sign up again with an unverified email, which replaces its password and
        // sends the owner a fresh code. Entering that code must not activate a password the
        // owner never chose, so the code only counts together with the password behind it.
        if ($pass !== null && (!is_string($pass) || !password_verify($pass, $user['password_hash']))) {
            json_error('Someone signed up again with this email. Please sign up again to get a new code.', 409);
        }

        // Conditional on the hash that was just checked: a re-registration landing in between
        // must not have its password activated by this code.
        $verified = $pdo->prepare(
            'UPDATE users SET is_verified = 1, otp_hash = NULL, otp_expires = NULL, otp_attempts = 0
             WHERE id = ? AND otp_hash = ?'
        );
        $verified->execute([$user['id'], $otpHash]);
        if ($verified->rowCount() !== 1) {
            json_error('Invalid or expired OTP.', 401);
        }

        $token = jwt_create((int)$user['id'], $user['email'], $user['name'], (int)$user['token_version']);

        json_ok([
            'message' => 'Email verified successfully.',
            'token'   => $token,
            'user'    => [
                'id'    => (int)$user['id'],
                'name'  => $user['name'],
                'email' => $user['email'],
            ],
        ]);
    }

    // ── POST /auth/resend-otp ─────────────────────────────────────────────────
    public function resendOtp(array $params): void
    {
        $body  = request_body();
        $email = strtolower(trim($body['email'] ?? ''));

        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            json_error('A valid email address is required.');
        }
        $this->limitCodes($email);

        $pdo  = Database::connect();
        $stmt = $pdo->prepare('SELECT id, name, is_verified FROM users WHERE email = ?');
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        if ($user && $user['is_verified']) {
            json_error('This account is already verified. Please log in.');
        }

        // Only send when an unverified account actually exists, but respond the same way
        // either way — a 404 here would leak exactly what forgotPassword() hides.
        if ($user) {
            $otp     = $this->generateOtp();
            $otpHash = hash('sha256', $otp);
            $expires = date('Y-m-d H:i:s', time() + 900);

            $pdo->prepare(
                'UPDATE users SET otp_hash = ?, otp_expires = ?, otp_attempts = 0 WHERE id = ?'
            )->execute([$otpHash, $expires, $user['id']]);

            $this->sendOtpEmail($email, $user['name'], $otp, 'verify');
        }

        json_ok(['message' => 'If an account with that email exists, a new OTP has been sent.']);
    }

    // ── POST /auth/login ──────────────────────────────────────────────────────
    public function login(array $params): void
    {
        $body  = request_body();
        $email = strtolower(trim($body['email'] ?? ''));
        $pass  = $body['password'] ?? '';

        if (empty($email) || empty($pass)) {
            json_error('Email and password are required.');
        }

        $pdo  = Database::connect();
        $stmt = $pdo->prepare('SELECT * FROM users WHERE email = ?');
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        $dummyHash = '$2y$12$invalidsaltXXXXXXXXXXXuInvalidHashPaddingXXXXXXXXXXXX';
        $hash      = $user ? $user['password_hash'] : $dummyHash;

        if (!password_verify($pass, $hash) || !$user) {
            json_error('Invalid email or password.', 401);
        }
        if (!$user['is_verified']) {
            json_error('Please verify your email before logging in. Check your inbox for the OTP.', 403);
        }

        $token = jwt_create((int)$user['id'], $user['email'], $user['name'], (int)$user['token_version']);

        json_ok([
            'token' => $token,
            'user'  => [
                'id'    => (int)$user['id'],
                'name'  => $user['name'],
                'email' => $user['email'],
            ],
        ]);
    }

    // ── POST /auth/refresh ────────────────────────────────────────────────────
    /**
     * A new token for a session that is still good, so one in use never runs out. AuthMiddleware has
     * already refused an expired or revoked token.
     */
    public function refresh(array $params): void
    {
        $stmt = Database::connect()->prepare('SELECT id, name, email, token_version FROM users WHERE id = ?');
        $stmt->execute([$params['auth_user_id']]);
        $user = $stmt->fetch();

        // Asked again: a password change or deletion that landed since the middleware looked must not
        // hand the old session a token that works.
        if (!$user || (int)$user['token_version'] !== $params['auth_token_version']) {
            json_error('Session expired. Please log in again.', 401);
        }

        $token = jwt_create((int)$user['id'], $user['email'], $user['name'], (int)$user['token_version']);

        json_ok([
            'token' => $token,
            'user'  => [
                'id'    => (int)$user['id'],
                'name'  => $user['name'],
                'email' => $user['email'],
            ],
        ]);
    }

    // ── POST /auth/forgot-password ────────────────────────────────────────────
    public function forgotPassword(array $params): void
    {
        $body  = request_body();
        $email = strtolower(trim($body['email'] ?? ''));

        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            json_error('A valid email address is required.');
        }
        $this->limitCodes($email);

        $pdo  = Database::connect();
        $stmt = $pdo->prepare('SELECT id, name FROM users WHERE email = ? AND is_verified = 1');
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        if ($user) {
            $otp     = $this->generateOtp();
            $otpHash = hash('sha256', $otp);
            $expires = date('Y-m-d H:i:s', time() + 900); // 15 minutes

            $pdo->prepare(
                'UPDATE users SET reset_token_hash = ?, reset_token_expires = ?, reset_attempts = 0 WHERE id = ?'
            )->execute([$otpHash, $expires, $user['id']]);

            $this->sendOtpEmail($email, $user['name'], $otp, 'reset');
        }

        // Always return success to prevent email enumeration
        json_ok(['message' => 'If an account with that email exists, a 6-digit OTP has been sent.']);
    }

    // ── POST /auth/reset-password ─────────────────────────────────────────────
    public function resetPassword(array $params): void
    {
        $body    = request_body();
        $email   = strtolower(trim($body['email']    ?? ''));
        $otp     = trim($body['otp']      ?? '');
        $newPass = $body['password'] ?? '';

        if (empty($email) || empty($otp)) {
            json_error('Email and OTP are required.');
        }
        if (strlen($newPass) < 8) {
            json_error('Password must be at least 8 characters.');
        }

        $otpHash = hash('sha256', $otp);
        $pdo     = Database::connect();

        $stmt = $pdo->prepare(
            'SELECT id, reset_token_hash, reset_token_expires FROM users
             WHERE email = ?'
        );
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        if (!$user || empty($user['reset_token_hash'])) {
            json_error('Invalid or expired OTP.', 404);
        }
        if (strtotime($user['reset_token_expires']) < time()) {
            json_error('OTP has expired. Please request a new one.', 410);
        }
        if (!$this->claimAttempt($pdo, (int)$user['id'], 'reset_attempts')) {
            json_error('Too many wrong attempts. Please request a new OTP.', 410);
        }
        if (!hash_equals($user['reset_token_hash'], $otpHash)) {
            json_error('Invalid OTP.', 401);
        }

        $newHash = password_hash($newPass, PASSWORD_BCRYPT, ['cost' => 12]);

        // Bump token_version so any token issued before this reset stops passing AuthMiddleware
        // — a password reset is exactly the moment an old session might be a stolen one.
        $pdo->prepare(
            'UPDATE users
             SET password_hash = ?, reset_token_hash = NULL, reset_token_expires = NULL,
                 reset_attempts = 0, token_version = token_version + 1
             WHERE id = ?'
        )->execute([$newHash, $user['id']]);

        json_ok(['message' => 'Password has been reset. You can now log in.']);
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    /**
     * Uses up one guess before the code is compared, and returns false once none are left. The
     * check and the increment are one statement, so parallel requests cannot share a guess.
     * $column is always one of this class's own literals, never request input.
     */
    private function claimAttempt(\PDO $pdo, int $userId, string $column): bool
    {
        $stmt = $pdo->prepare(
            "UPDATE users SET {$column} = {$column} + 1 WHERE id = ? AND {$column} < " . self::MAX_OTP_ATTEMPTS
        );
        $stmt->execute([$userId]);
        return $stmt->rowCount() === 1;
    }

    /** Runs before the account lookup, so a 429 says nothing about whether the account exists. */
    private function limitCodes(string $email): void
    {
        RateLimiter::enforce('auth_codes_per_email', 'email:' . $email, self::MAX_CODES_PER_HOUR, 3600);
    }

    private function generateOtp(): string
    {
        return str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
    }

    private function sendOtpEmail(string $email, string $name, string $otp, string $type): void
    {
        if ($type === 'reset') {
            $subject = 'Reset your Finio password';
            $heading = 'Password Reset OTP';
            $body    = 'Enter this OTP in the app to reset your Finio password.';
            $note    = 'This OTP expires in <strong>15 minutes</strong>. If you didn\'t request a reset, ignore this email.';
        } else {
            $subject = 'Verify your Finio account';
            $heading = 'Email Verification OTP';
            $body    = 'Enter this OTP in the app to verify your Finio account.';
            $note    = 'This OTP expires in <strong>15 minutes</strong>.';
        }

        $html = <<<HTML
        <div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:32px 24px">
          <h2 style="margin:0 0 8px;color:#111">{$heading}</h2>
          <p style="color:#555;margin:0 0 32px">{$body}</p>
          <div style="background:#f4f4f5;border-radius:12px;padding:24px;text-align:center;margin-bottom:32px">
            <span style="font-size:42px;font-weight:700;letter-spacing:12px;color:#6366f1;font-family:monospace">
              {$otp}
            </span>
          </div>
          <p style="color:#888;font-size:13px;margin:0">{$note}</p>
          <hr style="border:none;border-top:1px solid #eee;margin:24px 0">
          <p style="color:#aaa;font-size:12px;margin:0">Finio Personal Finance</p>
        </div>
        HTML;

        send_mail($email, $name, $subject, $html);
    }
}
