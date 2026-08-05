/**
 * logger.js - Debug Logging Wrapper
 * Provides debug-gated logging that is silent in production
 */

'use strict';

import { DEBUG_MODE } from './config.js';

/**
 * Debug log - only logs in debug mode
 * @param {...any} args - Arguments to log
 */
export function debugLog(...args) {
    if (DEBUG_MODE) {
        console.log(...args);
    }
}

/**
 * Debug error - only logs in debug mode
 * @param {...any} args - Arguments to log
 */
export function debugError(...args) {
    if (DEBUG_MODE) {
        console.error(...args);
    }
}

/**
 * Debug warn - only logs in debug mode
 * @param {...any} args - Arguments to log
 */
export function debugWarn(...args) {
    if (DEBUG_MODE) {
        console.warn(...args);
    }
}

/**
 * Production-safe error logging
 * Logs errors without exposing sensitive information
 * @param {string} context - Context where error occurred (e.g., 'encryption', 'decryption')
 * @param {Error} error - Error object
 */
export function logError(context, error) {
    if (DEBUG_MODE) {
        console.error(`[${context}]`, error);
    }
    // In production, errors are caught and shown to user via UI
    // No console logging to avoid exposing internal details
}
