/**
 * crypto.js - Cryptographic operations using Web Crypto API
 * Handles AES-256-GCM encryption/decryption with PBKDF2 key derivation
 */

'use strict';

import { debugError, debugWarn } from './logger.js';

// Constants
const PBKDF2_ITERATIONS = 600000;
const SALT_LENGTH = 16; // bytes
const IV_LENGTH = 12; // bytes for GCM mode
const KEY_LENGTH = 256; // bits

/**
 * Generates cryptographically secure random bytes
 * @param {number} length - Number of bytes to generate
 * @returns {Uint8Array} Random bytes
 */
export function generateRandomBytes(length) {
    const array = new Uint8Array(length);
    crypto.getRandomValues(array);
    return array;
}

/**
 * Derives an encryption key from a passphrase and salt using PBKDF2
 * @param {string} passphrase - User passphrase
 * @param {Uint8Array} salt - Random salt
 * @returns {Promise<CryptoKey>} Derived encryption key
 */
export async function deriveKeyFromPIN(passphrase, salt) {
    try {
        // Convert passphrase to ArrayBuffer
        const encoder = new TextEncoder();
        const passphraseBuffer = encoder.encode(passphrase);

        // Import passphrase as base key
        const baseKey = await crypto.subtle.importKey(
            'raw',
            passphraseBuffer,
            { name: 'PBKDF2' },
            false,
            ['deriveBits', 'deriveKey']
        );

        // Derive encryption key using PBKDF2
        const derivedKey = await crypto.subtle.deriveKey(
            {
                name: 'PBKDF2',
                salt: salt,
                iterations: PBKDF2_ITERATIONS,
                hash: 'SHA-256'
            },
            baseKey,
            { name: 'AES-GCM', length: KEY_LENGTH },
            true, // extractable (no longer needed but kept for API compatibility)
            ['encrypt', 'decrypt']
        );

        return derivedKey;
    } catch (error) {
        debugError('Key derivation error:', error);
        throw new Error('Failed to derive encryption key from passphrase');
    }
}

/**
 * Exports a CryptoKey to raw bytes
 * @param {CryptoKey} key - Key to export
 * @returns {Promise<Uint8Array>} Raw key bytes
 */
export async function exportKey(key) {
    try {
        const exported = await crypto.subtle.exportKey('raw', key);
        return new Uint8Array(exported);
    } catch (error) {
        debugError('Key export error:', error);
        throw new Error('Failed to export key');
    }
}

/**
 * Imports raw key bytes as a CryptoKey
 * @param {Uint8Array} keyBytes - Raw key bytes
 * @returns {Promise<CryptoKey>} Imported key
 */
export async function importKey(keyBytes) {
    try {
        const key = await crypto.subtle.importKey(
            'raw',
            keyBytes,
            { name: 'AES-GCM', length: KEY_LENGTH },
            false,
            ['encrypt', 'decrypt']
        );
        return key;
    } catch (error) {
        debugError('Key import error:', error);
        throw new Error('Failed to import key');
    }
}

/**
 * Encrypts data using AES-256-GCM
 * @param {ArrayBuffer} data - Data to encrypt
 * @param {CryptoKey} key - Encryption key
 * @param {Uint8Array} iv - Initialization vector
 * @returns {Promise<ArrayBuffer>} Encrypted data
 */
export async function encryptData(data, key, iv) {
    try {
        const encrypted = await crypto.subtle.encrypt(
            {
                name: 'AES-GCM',
                iv: iv,
                tagLength: 128 // 16 bytes authentication tag
            },
            key,
            data
        );
        return encrypted;
    } catch (error) {
        debugError('Encryption error:', error);
        throw new Error('Failed to encrypt data');
    }
}

/**
 * Decrypts data using AES-256-GCM
 * @param {ArrayBuffer} encryptedData - Data to decrypt
 * @param {CryptoKey} key - Decryption key
 * @param {Uint8Array} iv - Initialization vector
 * @returns {Promise<ArrayBuffer>} Decrypted data
 */
export async function decryptData(encryptedData, key, iv) {
    try {
        const decrypted = await crypto.subtle.decrypt(
            {
                name: 'AES-GCM',
                iv: iv,
                tagLength: 128
            },
            key,
            encryptedData
        );
        return decrypted;
    } catch (error) {
        debugError('Decryption error:', error);
        throw new Error('Decryption failed - incorrect passphrase or corrupted data');
    }
}

/**
 * Encrypts a file with progress callback
 * @param {File} file - File to encrypt
 * @param {string} passphrase - User passphrase
 * @param {Function} progressCallback - Called with progress percentage
 * @returns {Promise<{encrypted: Blob, salt: Uint8Array, iv: Uint8Array, key: CryptoKey}>}
 */
export async function encryptFile(file, passphrase, progressCallback = null) {
    try {
        // Generate salt and IV
        const salt = generateRandomBytes(SALT_LENGTH);
        const iv = generateRandomBytes(IV_LENGTH);

        // Derive key from passphrase
        progressCallback?.(5);
        const key = await deriveKeyFromPIN(passphrase, salt);
        progressCallback?.(10);

        // Read file data
        const fileData = await file.arrayBuffer();
        progressCallback?.(30);

        // Encrypt data (GCM provides authentication via built-in tag)
        const encryptedData = await encryptData(fileData, key, iv);
        progressCallback?.(90);

        // Create blob
        const encryptedBlob = new Blob([encryptedData], { type: 'application/octet-stream' });
        progressCallback?.(100);

        return {
            encrypted: encryptedBlob,
            salt: salt,
            iv: iv,
            key: key
        };
    } catch (error) {
        debugError('File encryption error:', error);
        throw new Error('Failed to encrypt file: ' + error.message);
    }
}

/**
 * Decrypts a file with progress callback
 * @param {Blob} encryptedBlob - Encrypted file
 * @param {string} passphrase - User passphrase
 * @param {Uint8Array} salt - Salt used for encryption
 * @param {Uint8Array} iv - IV used for encryption
 * @param {Function} progressCallback - Called with progress percentage
 * @returns {Promise<Blob>} Decrypted file
 */
export async function decryptFile(encryptedBlob, passphrase, salt, iv, progressCallback = null) {
    try {
        // Derive key from passphrase
        progressCallback?.(5);
        const key = await deriveKeyFromPIN(passphrase, salt);
        progressCallback?.(15);

        // Read encrypted data
        const encryptedData = await encryptedBlob.arrayBuffer();
        progressCallback?.(30);

        // Decrypt data (GCM's authentication tag is verified automatically)
        // If tampering occurred or passphrase is wrong, this will throw
        const decryptedData = await decryptData(encryptedData, key, iv);
        progressCallback?.(90);

        // Create blob
        const decryptedBlob = new Blob([decryptedData]);
        progressCallback?.(100);

        return decryptedBlob;
    } catch (error) {
        debugError('File decryption error:', error);
        throw new Error('Failed to decrypt file: ' + error.message);
    }
}

/**
 * Clears sensitive data from memory (best effort)
 * @param {Uint8Array|ArrayBuffer} data - Data to clear
 */
export function clearSensitiveData(data) {
    try {
        if (data instanceof Uint8Array) {
            data.fill(0);
        } else if (data instanceof ArrayBuffer) {
            new Uint8Array(data).fill(0);
        }
    } catch (error) {
        // Best effort - some environments may not allow this
        debugWarn('Could not clear sensitive data:', error);
    }
}

/**
 * Checks if Web Crypto API is available and properly configured
 * @returns {boolean} True if crypto is available
 */
export function isCryptoAvailable() {
    return typeof crypto !== 'undefined' &&
           typeof crypto.subtle !== 'undefined' &&
           typeof crypto.getRandomValues === 'function' &&
           window.isSecureContext === true;
}

/**
 * Gets a human-readable error message for crypto errors
 * @param {Error} error - The error object
 * @returns {string} User-friendly generic error message
 */
export function getCryptoErrorMessage(error) {
    const message = error.message.toLowerCase();
    
    if (message.includes('secure context')) {
        return 'This app requires HTTPS. Please access via https:// or localhost';
    }
    if (message.includes('not supported')) {
        return 'Your browser does not support the required encryption features';
    }
    
    // Generic error for all decryption/integrity failures
    // Do not distinguish between wrong passphrase, tampered data, or missing components
    if (message.includes('decrypt') || message.includes('hmac') || message.includes('failed') || message.includes('invalid') || message.includes('corrupt')) {
        return 'Decryption failed. This could be due to an incorrect passphrase, corrupted file, or wrong key image.';
    }
    
    return 'An encryption error occurred. Please try again.';
}
