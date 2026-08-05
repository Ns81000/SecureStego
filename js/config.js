/**
 * config.js - Application Configuration
 * Determines runtime environment and feature flags
 */

'use strict';

/**
 * Determines if the app is running in production
 * @returns {boolean} True if production environment
 */
export function isProduction() {
    // Consider production if:
    // 1. Not running on localhost
    // 2. Not running on 127.0.0.1
    // 3. Not a file:// protocol (local file)
    const hostname = window.location.hostname;
    const isLocal = hostname === 'localhost' || 
                    hostname === '127.0.0.1' || 
                    hostname === '[::1]' ||
                    window.location.protocol === 'file:';
    
    return !isLocal;
}

/**
 * Debug mode flag - only enabled in non-production
 * @returns {boolean} True if debug mode is enabled
 */
export function isDebugMode() {
    return !isProduction();
}

// Export constants for easy access
export const IS_PRODUCTION = isProduction();
export const DEBUG_MODE = isDebugMode();
