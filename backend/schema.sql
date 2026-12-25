-- Finio Backend Database Schema
-- Run this entire file once in cPanel > phpMyAdmin after creating your database.

CREATE TABLE IF NOT EXISTS `users` (
    `id`                  INT          NOT NULL AUTO_INCREMENT,
    `name`                VARCHAR(100) NOT NULL,
    `email`               VARCHAR(255) NOT NULL,
    `password_hash`       VARCHAR(255) NOT NULL,
    `is_verified`         TINYINT(1)   NOT NULL DEFAULT 0,
    `otp_hash`            VARCHAR(64)  NULL DEFAULT NULL,
    `otp_expires`         DATETIME     NULL DEFAULT NULL,
    `otp_attempts`        TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `reset_token_hash`    VARCHAR(255) NULL DEFAULT NULL,
    `reset_token_expires` DATETIME     NULL DEFAULT NULL,
    `reset_attempts`      TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `token_version`       INT          NOT NULL DEFAULT 0,
    `created_at`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Migrating an existing install? Run this once:
--   ALTER TABLE users ADD COLUMN token_version INT NOT NULL DEFAULT 0 AFTER reset_token_expires;
-- Upgrading from 3.5.0 or earlier? Run this BEFORE uploading the new PHP files, or sign-up and
-- password reset will fail:
--   ALTER TABLE users
--     ADD COLUMN otp_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER otp_expires,
--     ADD COLUMN reset_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER reset_token_expires;

CREATE TABLE IF NOT EXISTS `backups` (
    `id`          INT  NOT NULL AUTO_INCREMENT,
    `user_id`     INT  NOT NULL,
    `backup_date` DATE NOT NULL,
    `file_size`   INT  NOT NULL DEFAULT 0,
    `created_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_date` (`user_id`, `backup_date`),
    CONSTRAINT `fk_backups_user` FOREIGN KEY (`user_id`)
        REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sync between one person's devices (spec/sync.md). Upgrading from 4.0.0 or earlier? Run the two
-- statements below BEFORE uploading the new PHP files. Without the tables sync stays hidden and
-- backups work as before.
CREATE TABLE IF NOT EXISTS `sync_state` (
    `user_id`     INT          NOT NULL,
    `seq`         BIGINT       NOT NULL DEFAULT 0,
    `purged_seq`  BIGINT       NOT NULL DEFAULT 0,
    `min_schema`  INT          NOT NULL DEFAULT 1,
    `bytes_used`  BIGINT       NOT NULL DEFAULT 0,
    `key_id`      VARCHAR(64)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `wrapped_key` VARCHAR(255) NOT NULL,
    `salt`        VARCHAR(64)  NOT NULL,
    `iterations`  INT          NOT NULL,
    `version`     INT          NOT NULL DEFAULT 1,
    `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`user_id`),
    CONSTRAINT `fk_sync_state_user` FOREIGN KEY (`user_id`)
        REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sync_rows` (
    `user_id`    INT         NOT NULL,
    `row_key`    CHAR(43)    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `seq`        BIGINT      NOT NULL,
    `iv`         VARCHAR(32) NOT NULL,
    `ciphertext` MEDIUMTEXT  NOT NULL,
    `deleted`    TINYINT(1)  NOT NULL DEFAULT 0,
    `updated_at` DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`user_id`, `row_key`),
    UNIQUE KEY `uq_user_seq` (`user_id`, `seq`),
    CONSTRAINT `fk_sync_rows_state` FOREIGN KEY (`user_id`)
        REFERENCES `sync_state` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
